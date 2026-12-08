const currencies = typeof Intl.supportedValuesOf === "function"
  ? new Set(Intl.supportedValuesOf("currency"))
  : null;

/** @param {number | null | undefined} value @param {string | null | undefined} currency */
export function money(value, currency) {
  // Older API responses lack currency. Never infer it from the storefront.
  if (!Number.isFinite(value) || !currency || !/^[A-Z]{3}$/.test(currency) ||
      (currencies && !currencies.has(currency))) return "Amount unavailable";
  const { minimumFractionDigits, maximumFractionDigits } =
    new Intl.NumberFormat("en-US", { style: "currency", currency }).resolvedOptions();
  const formatted = value.toLocaleString("en-US", { minimumFractionDigits, maximumFractionDigits });
  return `${formatted} ${currency}`;
}

/** @param {string} status @param {number | null | undefined} amount @param {string | null | undefined} currency */
export function invoiceStatus(status, amount, currency) {
  const normalized = status.trim().toLowerCase();
  if (normalized === "draft") return { label: "Preparing", detail: "The invoice is being prepared." };
  const label = normalized.includes("overdue") ? "Overdue"
    : normalized === "unpaid" || normalized === "outstanding" ? "Payment due"
    : status || "Issued";
  const balance = invoiceBalance(amount, currency);
  return { label, detail: balance };
}

/** @param {number | null | undefined} amount @param {string | null | undefined} currency */
export function invoiceBalance(amount, currency) {
  if (amount === 0) return "No balance outstanding.";
  const value = money(amount == null ? null : Math.abs(amount), currency);
  if (value === "Amount unavailable") return "Balance unavailable. Contact Green Leaf.";
  return amount < 0 ? `Credit balance ${value}.` : `${value} outstanding.`;
}
