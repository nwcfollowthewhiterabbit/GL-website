// Called by integration-contract-test after installing its synthetic payment config.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  getAccountInvoiceDetailByEmail, getAccountOrderDetailByEmail, getAccountQuotationDetailByEmail,
  getCustomerInvoicesByEmail, getCustomerOrdersByEmail, getCustomerQuotesForAccount, getWebsiteCustomerAccessList
} from "../api/account-service.mjs";
import { getErpPool } from "../api/erpnext-db.mjs";
import { websiteMigrationIds } from "../api/migrations/runner.mjs";
import { createPaymentSessionForAccount, processWindcaveNotification } from "../api/payment-orchestration-service.mjs";
import { invoiceBalance, invoiceStatus, money } from "../src/lib/documentMoney.js";

assert.equal(money(1240, "AUD"), "1,240.00 AUD");
assert.equal(money(1240, "JPY"), "1,240 JPY");
for (const code of [null, undefined, "", "ZZZ", "bad!"]) assert.equal(money(1240, code), "Amount unavailable");
assert.equal(money(null, "FJD"), "Amount unavailable");
assert.equal(invoiceStatus("Return", 0, "FJD").label, "Return");
assert.equal(invoiceStatus("Credit Note Issued", -40, "FJD").detail, "Credit balance 40.00 FJD.");
assert.equal(invoiceStatus("Partly Paid", 30, "FJD").detail, "30.00 FJD outstanding.");
assert.equal(invoiceStatus("Overdue", null, "FJD").label, "Overdue");
assert.match(invoiceBalance(30, null), /unavailable/);

const migrations = await Promise.all(websiteMigrationIds().map(async id => {
  const { migration } = await import(`../api/migrations/${id}.mjs`);
  return { migration_id: id, checksum: crypto.createHash("sha256").update(JSON.stringify(migration.statements)).digest("hex") };
}));
const email = "buyer@example.test";
const customer = "GL-WEB-E2E-ACCOUNT";
const invoice = { name: "INV1", company: "GL", customer, currency: "AUD", party_account_currency: "FJD",
  grand_total: "120.00", outstanding_amount: "150.00", status: "Partly Paid", docstatus: 1 };
const event = { name: "EVENT1", request_id: "REQUEST-123", provider_session_id: "SESSION1", customer_email: email,
  payable_doctype: "Sales Invoice", payable_name: invoice.name, company: invoice.company, customer, currency: "FJD", amount: "150.00" };
let previousEvent = null;
const pool = getErpPool();
const originalFetch = globalThis.fetch;
let existingEntries = [];
globalThis.fetch = async (url, init) => {
  assert.match(url, /\/api\/resource\/Payment%20Entry\?/);
  assert.equal(init.method, undefined, "No ERP write may reach REST");
  return Response.json({ data: existingEntries });
};
pool.execute = async (sql, params) => {
  if (sql.includes("tabGL Website Schema Migration")) return [migrations];
  if (sql.includes(" AS sales_orders")) {
    for (const alias of ["so", "si"]) assert.ok(sql.includes(alias + ".docstatus IN (1, 2)"));
    return [[]];
  }
  if (sql.includes("FROM `tabWebsite Payment Event`")) return [previousEvent ? [previousEvent] : []];
  if (sql.includes("UPDATE `tabWebsite Payment Event`")) return [{ affectedRows: 1 }];
  if (sql.includes("FROM `tabSales Invoice`\n")) {
    assert.match(sql, /party_account_currency/);
    assert.match(sql, /docstatus = 1/);
    return [[invoice]];
  }
  if (sql.includes("FROM `tabQuotation` q")) {
    assert.match(sql, /q.currency, CASE WHEN q.docstatus IN \(1, 2\) THEN q.grand_total END/);
    const rows = [{ name: "DRAFT", issued_total: null }, { name: "ISSUED", issued_total: "12" }];
    return [rows.filter(r => !params.name || r.name === params.name).map(r => ({ ...r, currency: "NZD", party_name: customer }))];
  }
  if (sql.includes("FROM `tabQuotation Item`")) {
    assert.equal(sql.includes(", rate, amount"), params.name === "ISSUED");
    return [[{ item_code: "ITEM", qty: 1, ...(params.name === "ISSUED" ? { rate: 12, amount: 12 } : {}) }]];
  }
  if (/FROM `tabSales (Order|Invoice) Item`/.test(sql)) return [[{ item_code: "ITEM", qty: 1, rate: "120", amount: "120" }]];
  if (/FROM `tabSales (Order|Invoice)` (so|si)/.test(sql)) {
    const alias = sql.includes("tabSales Invoice") ? "si" : "so";
    assert.ok(sql.includes(alias + ".currency"));
    if (alias === "si") assert.match(sql, /si.party_account_currency/);
    assert.match(sql, /docstatus IN \(1, 2\)\s+AND \(BINARY .* OR s[oi]\.customer IN/);
    return [params.name === "DRAFT" ? [] : [{ ...invoice, status: "Cancelled" }]];
  }
  if (sql.includes("FROM `tabCustomer`")) return [[{ name: customer, email_id: email }]];
  if (/FROM `tab(User|Contact)`/.test(sql)) return [[]];
  throw new Error("Unexpected query: " + sql);
};
try {
  await getWebsiteCustomerAccessList();
  const quotes = await getCustomerQuotesForAccount(email);
  assert.equal(quotes[1].currency, "NZD");
  const draft = await getAccountQuotationDetailByEmail(email, "DRAFT");
  assert.doesNotMatch(JSON.stringify([quotes[0], draft]), /"(grandTotal|currency|rate|amount)":/);
  const issued = await getAccountQuotationDetailByEmail(email, "ISSUED");
  assert.equal(issued.currency, "NZD");
  assert.equal(issued.lines[0].rate, 12);
  for (const [list, detail] of [[getCustomerOrdersByEmail, getAccountOrderDetailByEmail],
    [getCustomerInvoicesByEmail, getAccountInvoiceDetailByEmail]]) {
    assert.equal(await detail(email, "DRAFT"), null);
    for (const doc of [(await list(email))[0], await detail(email, "ISSUED")]) {
      assert.equal(doc.status, "Cancelled");
      assert.equal(doc.currency, "AUD");
      assert.equal(doc.grandTotal, 120);
      if (list === getCustomerInvoicesByEmail) {
        assert.equal(doc.outstandingCurrency, "FJD");
        assert.equal(doc.outstandingAmount, 150);
      }
    }
  }
  const request = { requestId: event.request_id, doctype: event.payable_doctype, name: invoice.name };
  const noGateway = () => assert.fail("No new hosted session expected");
  for (const [currency, party, docstatus] of [["AUD", "FJD", 1], ["AUD", "AUD", 1], ["FJD", null, 1], ["FJD", "FJD", 0], ["FJD", "FJD", 2]]) {
    Object.assign(invoice, { currency, party_account_currency: party, docstatus });
    for (previousEvent of [null, event]) {
      assert.equal((await createPaymentSessionForAccount(email, request, noGateway)).error, "payable_document_not_found");
    }
  }
  invoice.docstatus = 1;
  assert.equal((await createPaymentSessionForAccount(email, request, noGateway)).reused, true);
  invoice.party_account_currency = "AUD";
  const approved = async () => Response.json({
    id: event.provider_session_id, merchantReference: event.request_id, currency: "FJD", amount: event.amount,
    state: "complete", transactions: [{ id: "TX1", authorised: true }]
  });
  for (existingEntries of [[], [{ name: "PE1", docstatus: 0 }]]) {
    await assert.rejects(processWindcaveNotification({ id: event.provider_session_id }, approved), { code: "payable_document_changed" });
  }
  existingEntries = [{ name: "PE1", docstatus: 1 }];
  assert.equal((await processWindcaveNotification({ id: event.provider_session_id }, approved)).effect, "reused");
} finally {
  globalThis.fetch = originalFetch;
  await pool.end();
}
console.log("Document visibility, currencies, invoice balances and hosted-payment currency guards passed.");
