// Synthetic gateway and ERP REST only. The optional MariaDB runner supplies a
// disposable database seeded with seedOwnership() and the payment event schema.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import { getErpPool } from "../api/erpnext-db.mjs";
import { websiteMigrationIds } from "../api/migrations/runner.mjs";
import { migration as paymentTable } from "../api/migrations/002-website-payment-event.mjs";
import {
  createPaymentSessionForAccount, paymentStatusForAccount,
  reconcilePaymentForAccount, processWindcaveNotification
} from "../api/payment-orchestration-service.mjs";
import { exactAmount, getPaymentConfig, validHostedUrl } from "../api/payment-service.mjs";
import { seedOwnership } from "./account-ownership-test.mjs";

const settings = {
  ERP_TIME_ZONE: "Pacific/Fiji", PAYMENT_ENABLED: "true", PAYMENT_ERP_WRITE_ENABLED: "true", PAYMENT_PAYABLE_DOCTYPE: "Sales Invoice",
  PAYMENT_AMOUNT_MODE: "outstanding_total", PAYMENT_API_BASE_URL: "https://uat.windcave.com/api/v1",
  PAYMENT_API_USERNAME: "fixture", PAYMENT_API_KEY: "fixture", STORE_PUBLIC_URL: "https://shop.example.test",
  ERP_PAYMENT_MODE_OF_PAYMENT: "Card", ERP_PAYMENT_PAID_FROM: "Receivable", ERP_PAYMENT_PAID_TO: "Clearing",
  ERPNEXT_BASE_URL: "https://erp.example.test", ERPNEXT_API_KEY: "fixture", ERPNEXT_API_SECRET: "fixture"
};
const alice = { email: "alice@example.test", customer: "ACME" };
const bob = { email: "bob@example.test", customer: "ACME" };
const request = { name: "invoice", doctype: "Sales Invoice", requestId: "GL-WEB-E2E-payment-01",
  expectedAmount: "40.00", expectedCurrency: "FJD" };
const migrations = await Promise.all(websiteMigrationIds().map(async id => {
  const { migration } = await import(`../api/migrations/${id}.mjs`);
  return { migration_id: id, checksum: crypto.createHash("sha256").update(JSON.stringify(migration.statements)).digest("hex") };
}));

export async function exercisePayments({ execute, getConnection }) {
  const pool = getErpPool();
  const saved = { execute: pool.execute, getConnection: pool.getConnection, fetch: globalThis.fetch };
  const previous = Object.fromEntries(Object.keys(settings).map(key => [key, process.env[key]]));
  Object.assign(process.env, settings);
  pool.execute = (sql, params) => sql.includes("tabGL Website Schema Migration") ? [migrations] : execute(sql, params);
  pool.getConnection = getConnection;
  try {
    await scenarios(execute);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    pool.execute = saved.execute;
    pool.getConnection = saved.getConnection;
    globalThis.fetch = saved.fetch;
  }
}

async function scenarios(execute) {
  for (const invalid of [null, true, 0, -1, "0.001", "40.001", "1e2", "NaN", Infinity, "1,000", ["40"]]) {
    assert.equal(exactAmount(invalid), null);
  }
  assert.equal(exactAmount("40.010000"), "40.01");
  const withUser = new URL("https://uat.windcave.com/p");
  withUser.username = "synthetic";
  for (const invalid of ["http://uat.windcave.com/p", "https://uat.windcave.com.evil.test/p",
    withUser.href,
    "https://sec.windcave.com/p", "https://uat.windcave.com:9443/p"]) assert.equal(validHostedUrl(invalid), false);
  process.env.PAYMENT_API_BASE_URL = "https://evil.test/uat.windcave.com/api/v1";
  assert.equal(getPaymentConfig().enabled, false);
  process.env.PAYMENT_API_BASE_URL = settings.PAYMENT_API_BASE_URL;

  await execute("ALTER TABLE `tabSales Invoice` ADD COLUMN debit_to VARCHAR(32) DEFAULT 'Receivable'");
  await execute("ALTER TABLE `tabSales Invoice` ADD COLUMN is_return INT DEFAULT 0");
  await execute("CREATE TABLE `tabCompany` (name VARCHAR(32), default_currency VARCHAR(3))");
  await execute("INSERT INTO `tabCompany` VALUES ('GL', 'FJD')");
  await execute("CREATE TABLE `tabMode of Payment` (name VARCHAR(32), enabled INT)");
  await execute("INSERT INTO `tabMode of Payment` VALUES ('Card', 1)");
  await execute("CREATE TABLE `tabAccount` (name VARCHAR(32), company VARCHAR(32), account_type VARCHAR(32), account_currency VARCHAR(3), disabled INT, is_group INT)");
  await execute("INSERT INTO `tabAccount` VALUES ('Receivable','GL','Receivable','FJD',0,0), ('Clearing','GL','Bank','FJD',0,0)");
  await execute("CREATE TABLE `tabPayment Entry` (name VARCHAR(32), reference_no VARCHAR(32))");

  let session, entry, creates = 0, queries = 0, drafts = 0, submits = 0, onCreate, dropDraft, dropSubmit;
  const base = settings.PAYMENT_API_BASE_URL + "/sessions";
  const gateway = async (url, options) => {
    assert.equal(options.redirect, "error");
    assert.ok(options.signal);
    if (options.method === "POST") {
      assert.equal(url, base);
      const body = JSON.parse(options.body);
      assert.equal(body.amount, "40.00");
      assert.equal(body.currency, "FJD");
      assert.equal(body.storeCard, false);
      assert.equal(body.callbackUrls.cancelled, settings.STORE_PUBLIC_URL + "/payment/cancelled?requestId=" + body.merchantReference);
      const id = "Session" + (++creates);
      session = { ...body, id, state: "init", links: [
        { rel: "hpp", href: "https://uat.windcave.com/pxmi3/" + id }, { rel: "self", href: base + "/" + id }
      ] };
      await onCreate?.();
      return Response.json(session, { status: 202 });
    }
    assert.equal(url, base + "/Session" + creates);
    queries++;
    return Response.json(session);
  };
  const balance = amount => execute("UPDATE `tabSales Invoice` SET outstanding_amount=:amount WHERE name='invoice'", { amount });
  globalThis.fetch = async (url, options) => {
    assert.ok(url.startsWith("https://erp.example.test/api/resource/Payment%20Entry"));
    assert.equal(options.redirect, "error");
    if (options.method === "POST") {
      drafts++;
      const doc = JSON.parse(options.body);
      assert.equal(doc.reference_date, "2026-07-03");
      entry = { ...doc, name: "PE1", docstatus: 0, paid_from_account_currency: "FJD", paid_to_account_currency: "FJD" };
      await execute("INSERT INTO `tabPayment Entry` VALUES ('PE1',:ref)", { ref: entry.reference_no });
      if (dropDraft) throw new Error("synthetic lost create response");
    } else if (options.method === "PUT") {
      assert.equal(JSON.parse(options.body).docstatus, 1);
      submits++;
      entry.docstatus = 1;
      await balance(0);
      if (dropSubmit) throw new Error("synthetic lost submit response");
    }
    return Response.json({ data: entry });
  };
  const start = (patch = {}, user = alice) => createPaymentSessionForAccount(user, { ...request, ...patch }, gateway);
  const status = (user = alice, id = request.requestId) => paymentStatusForAccount(user, id);
  const reconcile = (user = alice) => reconcilePaymentForAccount(user, request.requestId, gateway);
  const notify = (id = session.id) => processWindcaveNotification({ sessionId: id, authorised: true }, gateway);
  const approve = () => {
    session.state = "complete";
    session.transactions = [{ id: "transaction1", sessionId: session.id, authorised: true, type: "purchase",
      method: "card", currency: "FJD", amount: "40.00", dateTimeUtc: "2026-07-02T15:00:00" }];
  };

  assert.equal((await start({}, bob)).error, "payable_document_not_found");
  assert.equal((await start({ expectedAmount: "39.99" })).error, "payment_amount_changed");
  assert.equal((await start({ expectedCurrency: "USD" })).error, "payment_amount_changed");
  assert.equal((await start({ requestId: "x".repeat(65) })).error, "invalid_payment_request_id");
  await execute("UPDATE `tabAccount` SET account_currency='AUD' WHERE name='Clearing'");
  await assert.rejects(start(), { code: "payment_account_mapping_invalid" });
  await execute("UPDATE `tabAccount` SET account_currency='FJD' WHERE name='Clearing'");
  assert.equal(creates, 0);
  const otherId = { requestId: request.requestId + "B" };
  onCreate = async () => {
    await assert.rejects(start(otherId), { code: "payment_request_in_progress" });
  };
  const first = await start();
  onCreate = null;
  assert.equal(first.ok, true);
  assert.equal((await start(otherId)).requestId, first.requestId);
  assert.equal((await start()).hppUrl, first.hppUrl);
  assert.equal(creates, 1);
  assert.deepEqual(await status(), { ok: true, status: "pending", payable: "invoice", amount: "40.00", currency: "FJD" });
  assert.equal((await status(bob)).error, "payment_not_found");
  assert.equal((await status(alice, request.requestId.toUpperCase())).error, "payment_not_found");
  const before = queries;
  assert.equal((await reconcile(bob)).error, "payment_not_found");
  await assert.rejects(notify("UnknownSession"), { code: "payment_event_not_found" });
  assert.equal(queries, before);
  assert.equal((await notify()).outcome, "pending");
  session.expires = "2000-01-01T00:00:00Z";
  assert.equal((await start()).error, "payment_review_required");
  assert.equal((await status()).status, "review");
  approve();
  const correct = structuredClone(session);
  for (const patch of [{ id: "Other" }, { merchantReference: "OtherReference" }, { currency: "USD" },
    { amount: "40.001" }, { transactions: [...session.transactions, ...session.transactions] }]) {
    session = { ...correct, ...patch };
    await assert.rejects(notify(correct.id), { code: "provider_result_mismatch" });
  }
  for (const patch of [{ type: "auth" }, { method: "other" }, { currency: "USD" }, { amount: "39.99" },
    { sessionId: "Other" }, { id: "" }]) {
    session = { ...correct, transactions: [{ ...correct.transactions[0], ...patch }] };
    await assert.rejects(notify(), { code: "provider_result_mismatch" });
  }
  session = correct;
  await balance(39);
  await assert.rejects(notify(), { code: "payable_document_changed" });
  await balance(40);
  await execute("UPDATE `tabSales Invoice` SET party_account_currency='AUD' WHERE name='invoice'");
  await assert.rejects(notify(), { code: "payable_document_changed" });
  await execute("UPDATE `tabSales Invoice` SET party_account_currency='FJD' WHERE name='invoice'");
  await execute("UPDATE `tabWebsite Customer Credential` SET enabled=0 WHERE email=:email", { email: alice.email });
  assert.equal((await status()).error, "payment_not_found");
  await assert.rejects(notify(), { code: "payable_document_changed" });
  await execute("UPDATE `tabWebsite Customer Credential` SET enabled=1 WHERE email=:email", { email: alice.email });
  assert.equal(drafts, 0);
  process.env.PAYMENT_ENABLED = "false";
  process.env.PAYMENT_ERP_WRITE_ENABLED = "false";
  await assert.rejects(notify(), { code: "payment_flow_not_ready" });
  assert.equal(drafts, 0);
  process.env.PAYMENT_ERP_WRITE_ENABLED = "true";
  assert.equal((await start()).error, "payment_flow_not_ready");
  dropDraft = true;
  await assert.rejects(notify(), /lost create/);
  assert.equal((await status()).status, "review");
  dropDraft = false;
  const validDraft = structuredClone(entry);
  for (const patch of [{ party: "OTHER" }, { docstatus: 2 }, { received_amount: 41 },
    { paid_to_account_currency: "AUD" }, { references: [{ ...validDraft.references[0], reference_name: "other" }] }]) {
    entry = { ...validDraft, ...patch };
    await assert.rejects(notify(), { code: "payment_entry_conflict" });
  }
  entry = validDraft;
  assert.equal(submits, 0);
  dropSubmit = true;
  await assert.rejects(notify(), /lost submit/);
  dropSubmit = false;
  assert.equal((await reconcile()).status, "paid");
  assert.equal((await notify()).effect, "reused");
  assert.equal(drafts, 1);
  assert.equal(submits, 1);
  session.transactions[0].authorised = false;
  await assert.rejects(notify(), { code: "provider_result_mismatch" });
  assert.equal((await status()).status, "review");
  session.transactions[0].authorised = true;
  assert.equal((await reconcile()).status, "paid");
  process.env.PAYMENT_ENABLED = "true";

  // Independent attempts in the disposable fixture. Only a verified terminal
  // non-payment can open the invoice for another hosted session.
  await balance(40);
  entry.docstatus = 2;
  await assert.rejects(notify(), { code: "payment_entry_conflict" });
  assert.equal((await start(otherId)).error, "payment_review_required");
  assert.equal(drafts, 1);
  assert.equal(submits, 1);
  await execute("DELETE FROM `tabWebsite Payment Event` WHERE request_id=:id", { id: request.requestId });
  await start();
  approve();
  session.transactions[0].authorised = false;
  assert.equal((await reconcile()).status, "declined");
  assert.equal((await start()).error, "payment_attempt_closed");
  assert.equal((await start(otherId)).ok, true);
  session.state = "cancelled";
  assert.equal((await notify()).outcome, "cancelled");
  assert.equal((await status(alice, otherId.requestId)).status, "cancelled");
  onCreate = () => { throw new Error("synthetic lost session response"); };
  await assert.rejects(start({ requestId: request.requestId + "C" }), /lost session/);
  assert.equal((await start({ requestId: request.requestId + "D" })).error, "payment_review_required");
  assert.equal(creates, 4);
  console.log("Payment ownership, exact totals, concurrent attempts, expiry, provider verification and ERP replay passed.");
}

async function runInMemory() {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  db.function("JSON_UNQUOTE", value => value);
  db.function("TIMESTAMPDIFF", (_unit, start, end) => (Date.parse(end) - Date.parse(start)) / 1000);
  const locks = new Set();
  const execute = async (sql, params = {}) => {
    if (sql.startsWith("SELECT GET_LOCK")) {
      if (locks.has(params.lock)) return [[{ acquired: 0 }]];
      locks.add(params.lock);
      return [[{ acquired: 1 }]];
    }
    if (sql.startsWith("SELECT RELEASE_LOCK")) return [[{ released: Number(locks.delete(params.lock)) }]];
    const stmt = db.prepare(sql.replace(/\bBINARY /g, "").replaceAll("TIMESTAMPDIFF(SECOND,", "TIMESTAMPDIFF('SECOND',"));
    if (/^\s*(UPDATE|INSERT|DELETE)/i.test(sql)) return [{ affectedRows: stmt.run(params).changes }];
    return [stmt.all(params)];
  };
  try {
    await seedOwnership(execute);
    db.exec(paymentTable.statements[0].replace(/,\s*PRIMARY KEY \(name\)[\s\S]*/, ", PRIMARY KEY(name), UNIQUE(request_id), UNIQUE(provider_session_id), UNIQUE(provider_transaction_id))"));
    await exercisePayments({ execute, getConnection: async () => ({ execute, release() {}, destroy() {} }) });
    assert.equal(locks.size, 0);
  } finally {
    db.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await runInMemory();
