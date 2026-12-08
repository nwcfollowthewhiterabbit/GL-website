const currencies = new Set(Intl.supportedValuesOf("currency"));

export function currencyCode(value) {
  const code = String(value ?? "").trim().toUpperCase();
  return currencies.has(code) ? code : null;
}

export function amountOrNull(value) {
  if (value == null || String(value).trim() === "") return null;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : null;
}

export function documentTotal(row) {
  return { currency: currencyCode(row.currency), grandTotal: amountOrNull(row.grand_total) };
}

export function invoiceAmounts(row) {
  // ERPNext denominates the balance in the receivable account's currency.
  return {
    ...documentTotal(row),
    outstandingCurrency: currencyCode(row.party_account_currency),
    outstandingAmount: amountOrNull(row.outstanding_amount)
  };
}
