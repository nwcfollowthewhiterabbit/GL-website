import io
import json
import unittest
from email.message import Message
from unittest.mock import patch

from scripts import check_westpac_preview as preview


CONFIG = "/api/payments/config"
POLICIES = {
    "/terms": ("Fiji dollars (FJD). Price per selling unit, discounts, delivery, VAT. "
               "Sending a quotation does not reserve stock or place an order. Example Ltd, ABC123, TIN. Accept the quotation by phone. "
               "Assigned sales manager confirms the delivery date. Order team authorises dispatch."),
    "/shipping": "Delivery charge, lead time, within two days, refund. Within Fiji only. We do not accept requests for delivery outside Fiji. Collect in Fiji.",
    "/returns": ("Cancellation is possible. Confirmation, restocking fee, faulty goods, refund method, partial refunds. "
                 "Original payment method, seven calendar days. 14 calendar days of delivery or collection. "
                 "Only to a voluntary return, before you ordered. Sale and clearance items. "
                 "Do not limit those rights. Necessary return costs."),
    "/privacy": "Information we collect. How information is used. Store account, session cookie. Records are kept.",
    "/payment-security": ("Request a <b>quote</b> online. No online payment is taken. Separate Windcave page, "
                          "HTTPS and 3-D Secure. Windcave will handle the card details. Payment reference. "
                          "Confirmed quotation or invoice. Applicable VAT. Cash customers pay immediately. Approved trade account terms. By phone, email, chat."),
}
CONFIG_BODY = {
    "enabled": False, "status": "awaiting_uat_credentials", "erp": {"writeEnabled": False},
    "provider": "windcave", "integration": "hosted_payment_page", "currency": "FJD",
    "unexpected": "private-marker", "gatewayConfigured": True, "erpConfigured": "private-marker",
}


class Response(io.BytesIO):
    def __init__(self, text, mime="text/html", status=200):
        super().__init__(text.encode())
        self.status = status
        self.headers = Message()
        self.headers["Content-Type"] = mime + "; charset=utf-8"
        self.headers["X-Robots-Tag"] = "noindex, nofollow"
        self.headers["Cache-Control"] = "private, no-store"
        self.headers["Referrer-Policy"] = "no-referrer"
        self.headers["Set-Cookie"] = "private-marker"


def policy(path, body):
    links = "".join(f'<a href="{p}">Link</a>' for p in POLICIES)
    return (f'<link rel="canonical" href="{preview.ORIGIN}{path}">'
            f'<section class="policy-page">{links}<section>{body}</section></section>')


class PreviewTests(unittest.TestCase):
    def test_optional_merchant_values(self):
        text = "example ltd, abc123"
        self.assertIsNone(preview.contains_value(text, None))
        self.assertTrue(preview.contains_value(text, " Example  LTD "))
        self.assertTrue(preview.contains_value(text, "ABC123"))
        self.assertFalse(preview.contains_value(text, "ABC12"))

    def run_check(self, replacements=None):
        responses = {
            "/": Response('<div id="root"></div><script type="module" src="/app.js"></script>'),
            **{p: Response(policy(p, body)) for p, body in POLICIES.items()},
            **{p: Response('<div id="root"></div><script type="module" src="/app.js"></script>') for p in preview.RETURNS},
            CONFIG: Response(json.dumps(CONFIG_BODY), "application/json"),
            **(replacements or {}),
        }
        calls = []

        class Connection:
            def __init__(self, host, timeout):
                self.host = host

            def request(self, method, path, headers):
                calls.append((self.host, method, path, set(headers)))
                self.path = path

            def getresponse(self):
                value = responses[self.path]
                if isinstance(value, Exception):
                    raise value
                return value

            def close(self):
                pass

        with patch.object(preview, "HTTPSConnection", Connection):
            report = preview.check(merchant_name="Example Ltd", company_number="ABC123")
        self.assertCountEqual(calls, [
            ("testing.greenleafpacific.com", "GET", p, {"User-Agent"})
            for p in ["/", *POLICIES, "/payment/approved", "/payment/declined", "/payment/cancelled", CONFIG]
        ])
        self.assertNotIn("private-marker", json.dumps(report))
        self.assertEqual(report["bank_approval"], "not_assessed")
        self.assertTrue(report["manual_review_required"])
        return report

    def test_public_signals_do_not_settle_merchant_identity_or_approval(self):
        report = self.run_check()
        self.assertTrue(report["automated_checks_passed"])
        self.assertIs(report["configuration_observations"]["gateway_configured"], True)
        self.assertIsNone(report["configuration_observations"]["erp_configured"])
        self.assertTrue(report["terms_text_observations"]["offer_name_present"])
        self.assertTrue(report["terms_text_observations"]["tin_label_present"])

    def test_requires_seller_details_and_private_return_pages(self):
        missing = policy("/terms", POLICIES["/terms"].replace("ABC123", "ABC1234"))
        self.assertFalse(self.run_check({"/terms": Response(missing)})["automated_checks_passed"])
        for header in ("Cache-Control", "Referrer-Policy"):
            page = Response('<div id="root"></div><script type="module" src="/app.js"></script>')
            del page.headers[header]
            self.assertFalse(self.run_check({"/payment/approved": page})["automated_checks_passed"])
        self.assertFalse(self.run_check({"/payment/cancelled": Response("missing", status=404)})["automated_checks_passed"])

    def test_redirect_error_and_invalid_responses_fail_without_following_or_echoing(self):
        redirect = Response("private-marker", status=302)
        redirect.headers["Location"] = "https://example.invalid/private-marker"
        for bad in [redirect, Response("private-marker", status=403), TimeoutError("private-marker"),
                    Response("x" * (preview.LIMIT + 1)), Response("private-marker", "text/plain")]:
            with self.subTest(response=type(bad).__name__):
                report = self.run_check({"/terms": bad})
                self.assertFalse(report["automated_checks_passed"])
                self.assertFalse(report["availability"]["/terms"]["response_valid"])
                self.assertTrue(report["quote_only_signals"]["payments_disabled"])

    def test_html_shell_hidden_words_and_unrelated_footer_do_not_prove_policy_content(self):
        text = POLICIES["/privacy"]
        for html in ["<div id=root></div>", policy("/privacy", "") + text,
                     policy("/privacy", f"<script>{text}</script><template>{text}</template>"
                            f"<p hidden>{text}</p><style>{text}</style><!--{text}-->")]:
            report = self.run_check({"/privacy": Response(html)})
            self.assertFalse(report["automated_checks_passed"])
            self.assertFalse(report["policy_wording"]["/privacy"]["collection_and_use"])

    def test_canonical_navigation_and_indexing_checked_independently(self):
        page = policy("/terms", POLICIES["/terms"])
        for key, html in [
            ("canonical", page.replace(preview.ORIGIN, "https://example.invalid")),
            ("policy_links", page.replace('href="/shipping"', 'href="/other"')),
            ("noindex", page),
        ]:
            with self.subTest(key=key):
                response = Response(html)
                if key == "noindex":
                    del response.headers["X-Robots-Tag"]
                report = self.run_check({"/terms": response})
                self.assertFalse(report["automated_checks_passed"])
                self.assertFalse(report["availability"]["/terms"][key])
                self.assertTrue(report["policy_wording"]["/terms"]["currency"])

    def test_customer_protections_and_payment_terms_must_be_visible(self):
        for path, phrase, key in [
            ("/returns", "Only to a voluntary return", "voluntary_only"),
            ("/returns", "Sale and clearance items", "legal_rights"),
            ("/returns", "Original payment method", "refunds"),
            ("/payment-security", "Cash customers pay immediately", "payment_terms"),
            ("/shipping", "Within Fiji only", "destination"),
            ("/terms", "Accept the quotation by phone", "order_confirmation"),
        ]:
            with self.subTest(phrase=phrase):
                body = POLICIES[path].replace(phrase, "")
                self.assertNotEqual(body, POLICIES[path])
                report = self.run_check({path: Response(policy(path, body))})
                self.assertFalse(report["automated_checks_passed"])
                self.assertFalse(report["policy_wording"][path][key])

    def test_payment_notice_required_even_if_api_disabled(self):
        path = "/payment-security"
        body = POLICIES[path].replace("No online payment is taken", "Pay now")
        report = self.run_check({path: Response(policy(path, body))})
        self.assertFalse(report["automated_checks_passed"])
        self.assertFalse(report["quote_only_signals"]["no_payment_notice"])

    def test_invalid_or_enabled_configuration_fails_closed(self):
        for change in [{"enabled": True}, {"enabled": 0}, {"enabled": "false"}, {"enabled": None},
                       {"erp": {"writeEnabled": True}}, {"erp": {}}, {"erp": None},
                       {"status": "configuration_incomplete"}, {"currency": "USD"}]:
            with self.subTest(change=change):
                body = json.dumps({**CONFIG_BODY, **change})
                report = self.run_check({CONFIG: Response(body, "application/json")})
                self.assertFalse(report["automated_checks_passed"])
        for body in ["[]", "private-marker", json.dumps(CONFIG_BODY).replace(
                '"enabled": false', '"enabled": true, "enabled": false')]:
            report = self.run_check({CONFIG: Response(body, "application/json")})
            self.assertFalse(report["automated_checks_passed"])
            self.assertFalse(report["availability"][CONFIG]["response_valid"])
