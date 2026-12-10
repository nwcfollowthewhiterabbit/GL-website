import { useEffect, useRef, useState } from "react";
import { ArrowRight, ExternalLink, RefreshCcw, ShieldCheck } from "lucide-react";
import type { AccountInvoiceDetail } from "../types";
import { money } from "../lib/documentMoney.js";
import { availableGateway, invoiceAmount, paymentStatus, startPayment, type Gateway, type PaymentResult } from "../lib/payment";

type SessionProps = { scope: string; expireSession: () => void };

function attemptMessage(error: unknown) {
  const code = error instanceof Error ? error.message : "";
  if (["payable_document_not_found", "payment_amount_changed", "payment_flow_not_ready"].includes(code)) {
    return "Payment is unavailable for this invoice. Reopen the invoice to check its current balance or contact Green Leaf.";
  }
  return "We could not open the payment page. If you already tried to pay, contact Green Leaf to confirm the result before trying again.";
}

export function InvoicePayment({ invoice, scope, expireSession }: SessionProps & { invoice: AccountInvoiceDetail }) {
  const amount = invoiceAmount(invoice);
  const [gateway, setGateway] = useState<Gateway | null>(null);
  const [message, setMessage] = useState("");
  const [opening, setOpening] = useState(false);
  const attempt = useRef<AbortController | null>(null);

  useEffect(() => {
    if (amount === null || !scope) return;
    const controller = new AbortController();
    availableGateway(controller.signal).then(setGateway).catch(() => setGateway(null));
    return () => {
      controller.abort();
      attempt.current?.abort();
    };
  }, [amount, scope]);

  if (!gateway || amount === null || !scope) return null;

  async function openPayment(activeGateway: Gateway, balance: number) {
    if (attempt.current) return;
    const controller = new AbortController();
    attempt.current = controller;
    setOpening(true);
    try {
      const url = await startPayment(invoice.name, balance, activeGateway, scope, controller.signal);
      if (!controller.signal.aborted) window.location.assign(url);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof Error && error.message === "account_changed") {
        expireSession();
        return;
      }
      setOpening(false);
      setMessage(attemptMessage(error));
    }
  }

  return (
    <section className="invoice-payment" aria-label="Pay invoice">
      <strong>Outstanding balance · {money(amount, "FJD")}</strong>
      {gateway === "uat" && <strong>Test mode. Use only approved test details.</strong>}
      <p>Review the amount and enter card details on Windcave’s secure payment page. If you have already tried to pay, check the result before paying again.</p>
      <p><a href="/terms" target="_blank" rel="noopener noreferrer">Terms</a> · <a href="/returns" target="_blank" rel="noopener noreferrer">Returns and refunds</a> · <a href="/privacy" target="_blank" rel="noopener noreferrer">Privacy</a></p>
      {message ? <p role="alert">{message}</p> : (
        <button className="primary-button" type="button" disabled={opening} onClick={() => void openPayment(gateway, amount)}>
          {opening ? "Opening Windcave…" : "Continue to Windcave"}
          <ExternalLink size={16} aria-hidden="true" />
        </button>
      )}
    </section>
  );
}

const resultCopy = {
  checking: ["Checking your payment", "Please wait while we check your invoice."],
  missing: ["Payment status unavailable", "We cannot confirm a payment from this link. Check your invoices or contact Green Leaf before making another payment."],
  login: ["Sign in to check your payment", "Use the account you paid from. After signing in, return to this page or check your invoices. Please confirm the result before paying again."],
  pending: ["Waiting for confirmation", "Your payment is still being checked. Please do not pay again. Check the status here in a few minutes."],
  review: ["Payment needs review", "Please do not pay again. Contact Green Leaf with your invoice number so we can confirm the result."],
  paid: ["Payment recorded", "Green Leaf has recorded this payment against your invoice. You can check the latest balance in your account."],
  declined: ["Payment declined", "This payment was declined. Check the outstanding balance in your account before trying again. If your bank shows a charge, contact Green Leaf first."],
  cancelled: ["Payment cancelled", "This payment was cancelled. Check the outstanding balance in your account before trying again. If your bank shows a charge, contact Green Leaf first."]
};

export function PaymentReturn({ scope, sessionReady, expireSession, salesEmail }: SessionProps & {
  sessionReady: boolean;
  salesEmail: string;
}) {
  const id = typeof history !== "undefined" ? history.state?.paymentRequestId : "";
  const [result, setResult] = useState<PaymentResult | "checking" | "missing">("checking");
  const [refresh, setRefresh] = useState(0);
  // The account hook recreates callbacks when unrelated storefront data changes.
  const expire = useRef(expireSession);
  expire.current = expireSession;

  useEffect(() => {
    if (!id || !scope) return;
    const controller = new AbortController();
    setResult("checking");
    paymentStatus(id, scope, controller.signal, refresh > 0).then((value) => {
      if (!controller.signal.aborted) setResult(value);
    }).catch((error) => {
      if (controller.signal.aborted) return;
      if (error instanceof Error && error.message === "account_changed") expire.current();
      setResult("missing");
    });
    return () => controller.abort();
  }, [id, scope, refresh]);

  const state = !id ? "missing" : !sessionReady ? "checking" : !scope ? "login"
    : typeof result === "string" ? result : result.status;
  const [title, copy] = resultCopy[state];
  const canRefresh = Boolean(id && scope && ["pending", "review", "missing"].includes(state));

  return (
    <section className="shell section payment-return" aria-labelledby="payment-title">
      <span className="eyebrow"><ShieldCheck size={17} aria-hidden="true" /> Invoice payment</span>
      <div aria-live="polite" aria-atomic="true">
        <h1 id="payment-title">{title}</h1>
        {scope && sessionReady && typeof result !== "string" && (
          <dl>
            <div><dt>Invoice</dt><dd>{result.payable}</dd></div>
            <div><dt>Amount</dt><dd>{money(result.amount, "FJD")}</dd></div>
          </dl>
        )}
        <p>{copy}</p>
      </div>
      <div className="payment-return__actions">
        {canRefresh && <button type="button" className="primary-button" onClick={() => setRefresh((value) => value + 1)}>
          <RefreshCcw size={17} aria-hidden="true" /> Check status
        </button>}
        <a className={canRefresh ? "secondary-button" : "primary-button"} href="/account?tab=invoices">
          {scope ? "View my invoices" : "Go to my account"} <ArrowRight size={17} aria-hidden="true" />
        </a>
      </div>
      <p className="payment-return__help">Need help? Email <a href={`mailto:${salesEmail}`}>{salesEmail}</a> with your invoice number. Never send card details.</p>
    </section>
  );
}
