import type { AccountInvoiceDetail } from "../types";

export type Gateway = "uat" | "production";
export type PaymentResult = {
  status: "paid" | "declined" | "cancelled" | "pending" | "review";
  payable: string;
  amount: number;
};

const requestIdPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{7,63}$/;
function requestOptions(signal: AbortSignal): RequestInit {
  return {
    cache: "no-store", redirect: "error", referrerPolicy: "no-referrer",
    signal: typeof AbortSignal.any === "function" ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : signal
  };
}

// Keep only a lookup key in this history entry. A reload may recheck the same
// attempt. Neither this key nor the provider's return URL conveys an outcome.
export function capturePaymentReturn() {
  const ids = new URLSearchParams(location.search).getAll("requestId");
  const previous = history.state?.paymentRequestId;
  const id = location.search ? (ids.length === 1 ? ids[0] : null) : previous;
  const paymentRequestId = typeof id === "string" && requestIdPattern.test(id) ? id : "";
  history.replaceState({ paymentRequestId }, "", location.pathname);
}

export function invoiceAmount(invoice: AccountInvoiceDetail) {
  const amount = invoice.outstandingAmount;
  if (!["unpaid", "overdue", "outstanding", "partly paid", "partially paid"].includes(invoice.status.trim().toLowerCase()) ||
      invoice.currency !== "FJD" || invoice.outstandingCurrency !== "FJD" ||
      typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0 ||
      amount >= 1e12 || Number(amount.toFixed(2)) !== amount) return null;
  return amount;
}

export async function availableGateway(signal: AbortSignal): Promise<Gateway | null> {
  const response = await fetch("/api/payments/config", requestOptions(signal));
  if (!response.ok) return null;
  const config = await response.json();
  if (config.enabled !== true || config.configured !== true || config.provider !== "windcave" ||
      config.integration !== "hosted_payment_page" || config.currency !== "FJD") return null;
  return config.environment === "uat" || config.environment === "production" ? config.environment : null;
}

function checkScope(response: Response, scope: string) {
  if (response.status === 401 || (response.ok && (!scope || response.headers.get("X-Account-Scope") !== scope))) {
    throw new Error("account_changed");
  }
}

export async function startPayment(name: string, amount: number, gateway: Gateway, scope: string, signal: AbortSignal) {
  const requestId = crypto.randomUUID();
  const response = await fetch("/api/payments/session", {
    ...requestOptions(signal),
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      doctype: "Sales Invoice", name, requestId,
      expectedAmount: amount.toFixed(2), expectedCurrency: "FJD"
    })
  });
  checkScope(response, scope);
  const result = await response.json();
  if (!response.ok || result.ok !== true || typeof result.hppUrl !== "string") {
    throw new Error(typeof result.error === "string" ? result.error : "unavailable");
  }
  if (result.status !== "pending" || result.payable !== name || result.currency !== "FJD" ||
      result.amount !== amount.toFixed(2) || typeof result.requestId !== "string" ||
      !requestIdPattern.test(result.requestId) || (result.reused !== true && result.requestId !== requestId) ||
      typeof result.expires !== "string" || !(Date.parse(result.expires) > Date.now())) {
    throw new Error("unavailable");
  }
  const url = new URL(result.hppUrl);
  const origin = gateway === "uat" ? "https://uat.windcave.com" : "https://sec.windcave.com";
  if (url.protocol !== "https:" || url.origin !== origin || url.username || url.password) throw new Error("invalid_destination");
  return url.href;
}

export async function paymentStatus(requestId: string, scope: string, signal: AbortSignal, reconcile: boolean): Promise<PaymentResult> {
  if (!requestIdPattern.test(requestId)) throw new Error("unavailable");
  const query = new URLSearchParams({ requestId });
  const response = reconcile
    ? await fetch("/api/payments/reconcile", {
        ...requestOptions(signal), method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId })
      })
    : await fetch(`/api/payments/status?${query}`, requestOptions(signal));
  checkScope(response, scope);
  if (!response.ok) throw new Error("unavailable");
  const result = await response.json();
  if (result.ok !== true || !["paid", "declined", "cancelled", "pending", "review"].includes(result.status) ||
      typeof result.payable !== "string" || !result.payable.trim() || result.currency !== "FJD" ||
      typeof result.amount !== "string" || !/^\d{1,12}\.\d{2}$/.test(result.amount) ||
      Number(result.amount) <= 0) throw new Error("unavailable");
  return { status: result.status, payable: result.payable, amount: Number(result.amount) };
}
