#!/usr/bin/env python3
"""Read public preview signals only. Exit 0 means the automated checks matched."""

import json
import os
import re
from datetime import datetime, timezone
from html.parser import HTMLParser
from http.client import HTTPException, HTTPSConnection

HOST = "testing.greenleafpacific.com"
ORIGIN = "https://" + HOST
CONFIG = "/api/payments/config"
RETURNS = ("/payment/approved", "/payment/declined", "/payment/cancelled")
LIMIT = 1024 * 1024

# Wording checks detect regressions in the initial HTML. Review changes with Sales.
POLICIES = {
    "/terms": {
        "currency": ("fiji dollars", "fjd"),
        "total_calculation": ("price per selling unit", "discounts", "delivery", "vat"),
        "order_confirmation": ("accept the quotation by phone", "assigned sales manager confirms the delivery date", "authorises dispatch"),
    },
    "/shipping": {
        "charges_and_timing": ("delivery charge", "lead time"),
        "unavailable_goods": ("within two days", "refund"),
        "destination": ("within fiji only", "do not accept requests for delivery outside fiji", "collect in fiji"),
    },
    "/returns": {
        "cancellation": ("cancellation is possible", "confirmation"),
        "returns": ("restocking fee", "faulty goods"),
        "refunds": ("refund method", "partial refunds", "original payment method", "seven calendar days"),
        "voluntary_only": ("14 calendar days of delivery or collection", "only to a voluntary return", "before you ordered"),
        "legal_rights": ("sale and clearance items", "do not limit those rights", "necessary return costs"),
    },
    "/privacy": {
        "collection_and_use": ("information we collect", "how information is used"),
        "storage_and_retention": ("store account", "session cookie", "records are kept"),
    },
    "/payment-security": {
        "payment_terms": ("confirmed quotation or invoice", "applicable vat", "cash customers pay immediately", "approved trade account terms", "by phone, email, chat"),
        "planned_redirect": ("separate windcave page", "https", "3-d secure"),
        "card_handling": ("windcave will handle the card details", "payment reference"),
    },
}
MANUAL = [
    "Confirm legal name, company number separate from TIN, phone and fax or exemption.",
    "Review rendered mobile and desktop pages. Agree card and 3DS artwork, placement and publication date.",
    "Confirm the offer, HTTPS domain change, PCI scope and merchant ASV evidence with Westpac.",
    "Verify Windcave activation, UAT, 3DS and ERP reconciliation before seeking final approval.",
]


class Page(HTMLParser):
    """Collect only the policy section, excluding scripts and explicitly hidden elements."""

    VOID = set("area base br col embed hr img input link meta param source track wbr".split())

    def __init__(self):
        super().__init__()
        self.stack = []
        self.canonical = []
        self.robots = []
        self.links = set()
        self.words = []
        self.root = self.module = False

    def handle_starttag(self, tag, attrs):
        a = {k: v or "" for k, v in attrs}
        _, hidden, policy = self.stack[-1] if self.stack else ("", False, False)
        hidden = hidden or tag in ("script", "style", "template", "noscript", "svg") or (
            "hidden" in a or a.get("aria-hidden", "").lower() == "true"
        )
        policy = policy or (tag == "section" and "policy-page" in a.get("class", "").split())
        if tag == "script" and not (self.stack and self.stack[-1][1]) and a.get("type") == "module" and a.get("src"):
            self.module = True
        if tag not in self.VOID:
            self.stack.append((tag, hidden, policy))
        if hidden:
            return
        if a.get("id") == "root":
            self.root = True
        if tag == "link" and "canonical" in a.get("rel", "").lower().split():
            self.canonical.append(a.get("href"))
        if tag == "meta" and a.get("name", "").lower() == "robots":
            self.robots.append(a.get("content", ""))
        if policy and tag == "a":
            self.links.add(a.get("href", ""))

    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i][0] == tag:
                del self.stack[i:]
                break

    def handle_data(self, data):
        if self.stack and self.stack[-1][1:] == (False, True):
            self.words.append(data.lower())


def unique_object(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("duplicate JSON field")
    return result


def get(path, facts):
    # Direct TLS, no session, redirect handling, arbitrary paths or response logging.
    conn = HTTPSConnection(HOST, timeout=15)
    try:
        conn.request("GET", path, headers={"User-Agent": "GreenLeafPreviewCheck/1"})
        with conn.getresponse() as response:
            facts["http_status"] = response.status
            if response.status != 200:
                raise ValueError("status")
            expected = "application/json" if path == CONFIG else "text/html"
            if response.headers.get_content_type() != expected:
                raise ValueError("content type")
            data = response.read(LIMIT + 1)
            if len(data) > LIMIT:
                raise ValueError("oversized")
            body = data.decode("utf-8")
            if path == CONFIG:
                config = json.loads(body, object_pairs_hook=unique_object)
                if not isinstance(config, dict):
                    raise ValueError("configuration")
                return config
            page = Page()
            page.feed(body)
            page.close()
            directives = page.robots + response.headers.get_all("X-Robots-Tag", [])
            facts["noindex"] = any(
                ":" not in d and "noindex" in re.split(r"[,\s]+", d.lower()) for d in directives
            )
            if path in RETURNS:
                facts["no_store"] = any(
                    token.strip().lower() == "no-store" for line in response.headers.get_all("Cache-Control", []) for token in line.split(",")
                )
                facts["private_referrer"] = response.headers.get("Referrer-Policy", "").lower() == "no-referrer"
            if path == "/" or path in RETURNS:
                facts["app_shell"] = page.root and page.module
            else:
                facts["canonical"] = page.canonical == [ORIGIN + path]
                facts["policy_links"] = all(p in page.links or ORIGIN + p in page.links for p in POLICIES)
            return " ".join(" ".join(page.words).split())
    finally:
        conn.close()


def contains_value(text, expected):
    value = " ".join((expected or "").lower().split())
    return bool(re.search(r"(?<!\w)" + re.escape(value) + r"(?!\w)", text)) if value else None


def check(*, merchant_name=None, company_number=None):
    availability, pages, config = {}, {}, {}
    for path in ("/", *POLICIES, *RETURNS, CONFIG):
        facts = availability[path] = {}
        try:
            value = get(path, facts)
            if path == CONFIG:
                config = value
            else:
                pages[path] = value
            facts["response_valid"] = True
        except (OSError, HTTPException, ValueError, RecursionError) as exc:
            facts["response_valid"] = False
            facts["error"] = "transport" if isinstance(exc, (OSError, HTTPException)) else "response"

    content = {
        path: {key: all(s in pages.get(path, "") for s in phrases)
               for key, phrases in checks.items()}
        for path, checks in POLICIES.items()
    }
    terms = pages.get("/terms", "")
    payment = pages.get("/payment-security", "")
    erp = config.get("erp")
    quote_only = {
        "request_without_order": "does not reserve stock or place an order" in terms,
        "request_a_quote": "request a quote online" in payment,
        "no_payment_notice": "no online payment is taken" in payment,
        "payments_disabled": config.get("enabled") is False,
        "awaiting_uat_credentials": config.get("status") == "awaiting_uat_credentials",
        "erp_payment_writes_disabled": isinstance(erp, dict) and erp.get("writeEnabled") is False,
    }
    planned_gateway = {
        "windcave": config.get("provider") == "windcave",
        "hosted_page": config.get("integration") == "hosted_payment_page",
        "fjd": config.get("currency") == "FJD",
    }
    # Configured credentials can coexist with disabled payments. Only expose typed flags.
    def flag(obj, key):
        value = obj.get(key) if isinstance(obj, dict) else None
        return value if isinstance(value, bool) else None

    identity = {
        "offer_name_present": contains_value(terms, merchant_name),
        "company_number_present": contains_value(terms, company_number),
        "tin_label_present": bool(re.search(r"\btin\b", terms)),
    }
    passed = (
        all(value is True for value in identity.values())
        and all(all(availability[path].get(key) for key in ("app_shell", "no_store", "private_referrer")) for path in RETURNS)
        and all(row["response_valid"] for row in availability.values())
        and availability["/"]["app_shell"]
        and all(availability[p]["noindex"] for p in pages)
        and all(availability[p]["canonical"] and availability[p]["policy_links"] for p in POLICIES)
        and all(all(row.values()) for row in content.values())
        and all(quote_only.values()) and all(planned_gateway.values())
    )
    return {
        "checked_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "origin": ORIGIN,
        "scope": "Public GET only. Initial HTML and advertised configuration. No rendering, submission or payment.",
        "automated_checks_passed": passed,
        "availability": availability,
        "policy_wording": content,
        "quote_only_signals": quote_only,
        "planned_gateway": planned_gateway,
        "configuration_observations": {
            "gateway_configured": flag(config, "gatewayConfigured"),
            "erp_configured": flag(config, "erpConfigured"),
            "erp_accounts_mapped": flag(erp, "accountMappingConfigured"),
        },
        "terms_text_observations": identity if "/terms" in pages else None,
        "manual_review_required": MANUAL,
        "bank_approval": "not_assessed",
    }


if __name__ == "__main__":
    report = check(merchant_name=os.getenv("GL_REVIEW_MERCHANT_NAME", "Green Leaf Pte Limited"),
                   company_number=os.getenv("GL_REVIEW_COMPANY_NUMBER", "RCBS2014L3416"))
    print(json.dumps(report, indent=2, sort_keys=True))
    raise SystemExit(0 if report["automated_checks_passed"] else 1)
