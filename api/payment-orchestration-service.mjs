import crypto from "node:crypto";
import { erpLocalDate } from "./selling-units.mjs";
import { currencyCode } from "./document-money.mjs";
import { getErpPool } from "./erpnext-db.mjs";
import { createDoc, readDoc, submitDoc } from "./erpnext-rest.mjs";
import { documentIdentity, invoiceAccessSql } from "./document-access.mjs";
import {
  createWindcaveHostedSession,
  getPaymentConfig,
  getPaymentRuntimeConfig,
  exactAmount, notificationSessionId, validHostedUrl, validPaymentReference,
  verifyWindcaveNotification
} from "./payment-service.mjs";
import { assertWebsiteMigrationsApplied } from "./migrations/runner.mjs";

const PAYMENT_EVENT_TABLE = "tabWebsite Payment Event";

function nowSql() {
  return new Date().toISOString().slice(0, 19).replace("T", " ");
}

function stableName(value) {
  return `website-payment-${crypto.createHash("sha256").update(value).digest("hex").slice(0, 24)}`;
}

function fail(code) {
  throw Object.assign(new Error(code), { code });
}

const denied = error => ({ ok: false, error });

export function paymentSessionMatchesEvent(session, event) {
  return Boolean(session && event && validPaymentReference(session.reference) &&
    session.reference === event.request_id && session.currency === "FJD" && event.currency === "FJD" &&
    exactAmount(session.amount) && exactAmount(session.amount) === exactAmount(event.amount));
}

export function buildPaymentEntry(event, transactionId, config = getPaymentRuntimeConfig()) {
  if (event.payable_doctype !== "Sales Invoice") {
    const error = new Error("Only Sales Invoice allocation is supported");
    error.code = "unsupported_payable_doctype";
    throw error;
  }
  // Book on the ERP local processing day. The reference uses the provider's
  // UTC transaction timestamp when supplied. Finance must confirm this policy.
  const postingDate = erpLocalDate();
  let referenceDate = postingDate;
  if (event.transaction_utc) {
    const stamp = String(event.transaction_utc);
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]00:00)?$/.test(stamp)) fail("invalid_transaction_date");
    const instant = new Date(/(?:Z|[+-]00:00)$/.test(stamp) ? stamp : stamp + "Z");
    if (!Number.isFinite(instant.getTime())) fail("invalid_transaction_date");
    referenceDate = erpLocalDate(instant);
  }
  return {
    payment_type: "Receive",
    party_type: "Customer",
    party: event.customer,
    company: event.company,
    posting_date: postingDate,
    mode_of_payment: config.erp.modeOfPayment,
    paid_from: config.erp.paidFrom,
    paid_to: config.erp.paidTo,
    paid_amount: Number(event.amount),
    received_amount: Number(event.amount),
    source_exchange_rate: 1,
    target_exchange_rate: 1,
    reference_no: transactionId,
    reference_date: referenceDate,
    remarks: `Windcave HPP payment for ${event.payable_name}`,
    references: [
      {
        reference_doctype: event.payable_doctype,
        reference_name: event.payable_name,
        total_amount: Number(event.grand_total),
        outstanding_amount: Number(event.outstanding_amount),
        allocated_amount: Number(event.amount)
      }
    ]
  };
}

// This flow posts at exchange rate 1. Never relabel an account balance as the invoice currency.
export function supportsInvoiceCurrency(invoice, gatewayCurrency = getPaymentConfig().currency) {
  const currency = currencyCode(gatewayCurrency);
  return Boolean(currency && invoice?.currency === currency && invoice.party_account_currency === currency);
}

// All writers for a given invoice use the same MariaDB session lock, including
// callbacks and browser reconciliation. The durable event survives disconnects.
// Never lend a connection with an uncertain lock state back to the pool.
async function withInvoiceLock(invoiceName, work) {
  await assertWebsiteMigrationsApplied();
  const db = await getErpPool().getConnection();
  const lock = stableName("invoice:" + invoiceName);
  let safe = false;
  try {
    const [[row]] = await db.execute("SELECT GET_LOCK(:lock, 0) AS acquired", { lock });
    if (Number(row.acquired) !== 1) {
      safe = row.acquired === 0;
      fail("payment_request_in_progress");
    }
    try {
      return await work(db);
    } finally {
      const [[released]] = await db.execute("SELECT RELEASE_LOCK(:lock) AS released", { lock });
      safe = Number(released.released) === 1;
    }
  } finally {
    if (safe) db.release();
    else db.destroy();
  }
}

async function ownedInvoice(db, account, name) {
  const identity = documentIdentity(account);
  if (!identity || typeof name !== "string" || !name) return null;
  const [rows] = await db.execute(
    `${invoiceAccessSql}
      SELECT name, customer, company, currency, party_account_currency, grand_total, outstanding_amount, docstatus, status
      FROM visible_invoices
      WHERE name = :name AND BINARY name = BINARY :name AND docstatus = 1
      LIMIT 1`,
    { ...identity, name }
  );
  const row = rows[0];
  return row && Number(row.docstatus) === 1 && supportsInvoiceCurrency(row) ? row : null;
}

function matchesOwner(event, invoice, identity) {
  return Boolean(event && invoice && identity && event.provider === "windcave" &&
    event.payable_doctype === "Sales Invoice" && event.payable_name === invoice.name &&
    event.customer_email === identity.email && event.customer === identity.customer &&
    event.customer === invoice.customer && event.company === invoice.company && event.currency === invoice.currency);
}

function eligible(invoice) {
  return invoice && ["unpaid", "overdue", "outstanding", "partly paid", "partially paid"].includes(
    String(invoice.status).trim().toLowerCase()
  ) && exactAmount(invoice.outstanding_amount) && exactAmount(invoice.grand_total);
}

function payableMatches(event, invoice) {
  return eligible(invoice) && exactAmount(event.amount) && exactAmount(invoice.outstanding_amount) === exactAmount(event.amount) &&
    exactAmount(event.grand_total) && exactAmount(invoice.grand_total) === exactAmount(event.grand_total);
}

// Validate the configured ledger against this exact invoice before redirecting
// and again before posting. This adapter does not implement foreign exchange.
async function assertLedger(db, invoice, config) {
  if (!config.erpConfigured) fail("payment_flow_not_ready");
  const { paidFrom, paidTo, modeOfPayment } = config.erp;
  const [rows] = await db.execute(
    `SELECT i.name FROM \`tabSales Invoice\` i
     JOIN \`tabCompany\` c ON c.name = i.company AND c.default_currency = 'FJD'
     JOIN \`tabAccount\` src ON src.name = i.debit_to AND src.company = c.name
     JOIN \`tabAccount\` dst ON dst.name = :paidTo AND dst.company = c.name
     JOIN \`tabMode of Payment\` mop ON mop.name = :modeOfPayment AND mop.enabled = 1
     WHERE i.name = :name AND i.company = :company AND i.docstatus = 1 AND i.is_return = 0
       AND src.name = :paidFrom AND src.name <> dst.name AND src.account_type = 'Receivable'
       AND src.disabled = 0 AND dst.disabled = 0 AND src.is_group = 0 AND dst.is_group = 0
       AND COALESCE(NULLIF(src.account_currency, ''), c.default_currency) = 'FJD'
       AND COALESCE(NULLIF(dst.account_currency, ''), c.default_currency) = 'FJD'`,
    { name: invoice.name, company: invoice.company, paidFrom, paidTo, modeOfPayment }
  );
  if (rows.length !== 1) fail("payment_account_mapping_invalid");
}

// DATETIME is written as UTC. CAST avoids mysql2 interpreting it in the API host timezone.
const selectEvent = `SELECT *, CAST(expires_at AS CHAR) AS expiry_utc FROM \`${PAYMENT_EVENT_TABLE}\``;
async function eventBy(db, column, value) {
  if (!["request_id", "provider_session_id"].includes(column)) throw new Error("Unsupported event key");
  const [rows] = await db.execute(`${selectEvent} WHERE \`${column}\` = :value LIMIT 1`, { value });
  return rows[0]?.[column] === value ? rows[0] : null;
}

async function updateEvent(db, event, fields) {
  const assignments = Object.keys(fields).map(key => `\`${key}\` = :${key}`).join(", ");
  const [result] = await db.execute(
    `UPDATE \`${PAYMENT_EVENT_TABLE}\` SET ${assignments}, modified = :modified WHERE name = :name`,
    { ...fields, modified: nowSql(), name: event.name }
  );
  if (Number(result.affectedRows) !== 1) fail("payment_event_not_found");
  Object.assign(event, fields);
}

function localExpiry(event) {
  return Date.parse(String(event.expiry_utc).replace(" ", "T") + "Z");
}

async function ownedEvent(account, requestId) {
  const identity = documentIdentity(account);
  if (!identity || !validPaymentReference(requestId)) return null;
  await assertWebsiteMigrationsApplied();
  const db = getErpPool();
  const event = await eventBy(db, "request_id", requestId);
  if (!event || event.customer_email !== identity.email || event.customer !== identity.customer) return null;
  const invoice = await ownedInvoice(db, identity, event.payable_name);
  return matchesOwner(event, invoice, identity) && exactAmount(event.amount) ? event : null;
}

function customerStatus(event) {
  if (event.last_error) return "review";
  if (event.status === "approved" && event.effect_status === "created" &&
      event.payment_entry && event.provider_transaction_id) return "paid";
  if (["declined", "cancelled"].includes(event.status) && event.effect_status === "not_required") return event.status;
  if (event.status === "pending" && localExpiry(event) > Date.now()) return "pending";
  return "review";
}

export async function paymentStatusForAccount(account, requestId) {
  const event = await ownedEvent(account, requestId);
  if (!event) return denied("payment_not_found");
  return { ok: true, status: customerStatus(event), payable: event.payable_name,
    amount: exactAmount(event.amount), currency: event.currency };
}

export async function reconcilePaymentForAccount(account, requestId, fetchImpl = fetch) {
  const event = await ownedEvent(account, requestId);
  if (!event) return denied("payment_not_found");
  if (event.provider_session_id) {
    await processWindcaveNotification({ sessionId: event.provider_session_id }, fetchImpl);
  }
  return paymentStatusForAccount(account, requestId);
}

function sessionResponse(event, expires, reused) {
  return { ok: true, reused, requestId: event.request_id, hppUrl: event.hpp_url,
    status: "pending", expires, amount: exactAmount(event.amount),
    currency: event.currency, payable: event.payable_name };
}

export async function createPaymentSessionForAccount(account, payload = {}, fetchImpl = fetch) {
  const config = getPaymentRuntimeConfig();
  if (!config.enabled) return denied("payment_flow_not_ready");
  const requestId = payload?.requestId;
  if (!validPaymentReference(requestId)) return denied("invalid_payment_request_id");
  if (payload.doctype !== config.payableDoctype) return denied("unsupported_payable_doctype");
  const identity = documentIdentity(account);
  // Reject foreign requests before acquiring a lock or disclosing any event state.
  const visible = await ownedInvoice(getErpPool(), identity, payload.name);
  if (!eligible(visible)) return denied("payable_document_not_found");
  if (!exactAmount(payload.expectedAmount) || payload.expectedCurrency !== "FJD" ||
      exactAmount(payload.expectedAmount) !== exactAmount(visible.outstanding_amount)) return denied("payment_amount_changed");

  return withInvoiceLock(visible.name, async db => {
    const invoice = await ownedInvoice(db, identity, visible.name);
    if (!eligible(invoice)) return denied("payable_document_not_found");
    const amount = exactAmount(invoice.outstanding_amount);
    if (!amount || amount !== exactAmount(payload.expectedAmount) || !exactAmount(invoice.grand_total)) {
      return denied("payment_amount_changed");
    }
    await assertLedger(db, invoice, config);
    // Missing visibility of prior Payment Entries must block collection up front.
    await db.execute("SELECT name, reference_no FROM `tabPayment Entry` WHERE 1=0");
    const prior = await eventBy(db, "request_id", requestId);
    if (prior && !matchesOwner(prior, invoice, identity)) return denied("invalid_payment_request_id");
    if (prior && ["declined", "cancelled", "paid"].includes(customerStatus(prior))) return denied("payment_attempt_closed");

    // Only a verified terminal non-payment frees the invoice for a new attempt.
    // A timeout (including an ambiguous create response) is not proof of failure.
    const [open] = await db.execute(
      `${selectEvent} WHERE payable_doctype = 'Sales Invoice' AND payable_name = :name
       AND NOT (status IN ('declined','cancelled') AND effect_status = 'not_required'
                AND last_error IS NULL AND provider_transaction_id IS NULL) LIMIT 2`,
      { name: invoice.name }
    );
    if (open.length) {
      const event = open[0];
      if (open.length !== 1 || !matchesOwner(event, invoice, identity) || !payableMatches(event, invoice) ||
          customerStatus(event) !== "pending" || !event.provider_session_id || !validHostedUrl(event.hpp_url)) {
        return denied("payment_review_required");
      }
      // Query before reusing a link. A browser return or notification may have been lost.
      const result = await settle(db, event, fetchImpl);
      if (!result.reusable) return denied(["declined", "cancelled"].includes(result.outcome)
        ? "payment_attempt_closed" : "payment_review_required");
      await currentInvoice(db, event, config);
      return sessionResponse(event, new Date(result.expires).toISOString(), true);
    }
    const now = nowSql();
    const event = { name: stableName(requestId), request_id: requestId, payable_name: invoice.name, amount, currency: invoice.currency };
    try {
      await db.execute(
        `INSERT INTO \`${PAYMENT_EVENT_TABLE}\`
          (name, creation, modified, request_id, provider, payable_doctype, payable_name, customer,
           customer_email, company, grand_total, original_outstanding_amount, amount, currency, status, effect_status)
         VALUES (:name, :now, :now, :request_id, 'windcave', 'Sales Invoice', :payable_name, :customer,
           :email, :company, :grandTotal, :amount, :amount, :currency, 'creating', 'pending')`,
        { ...event, now, ...identity, company: invoice.company, grandTotal: invoice.grand_total }
      );
    } catch (error) {
      if (error.code === "ER_DUP_ENTRY") return denied("invalid_payment_request_id");
      throw error;
    }
    try {
      const session = await createWindcaveHostedSession({ reference: requestId, amount, customer: identity }, fetchImpl);
      await updateEvent(db, event, {
        provider_session_id: session.id, hpp_url: session.hppUrl,
        expires_at: session.expires.slice(0, 19).replace("T", " "), status: "pending"
      });
      const current = await ownedInvoice(db, identity, invoice.name);
      if (!eligible(current) || exactAmount(current.outstanding_amount) !== amount ||
          current.company !== invoice.company || exactAmount(current.grand_total) !== exactAmount(invoice.grand_total)) {
        await updateEvent(db, event, { last_error: "payable_document_changed" });
        return denied("payment_review_required");
      }
      return sessionResponse(event, session.expires, false);
    } catch (error) {
      await updateEvent(db, event, { status: "review", last_error: "session_creation_uncertain" });
      throw error;
    }
  });
}

function assertPaymentEntry(entry, event, config) {
  const reference = entry?.references?.[0];
  const sameAmount = value => exactAmount(value) === exactAmount(event.amount);
  if (!entry?.name || ![0, 1].includes(entry.docstatus) ||
      (event.payment_entry && entry.name !== event.payment_entry) ||
      entry.reference_no !== event.provider_transaction_id || entry.payment_type !== "Receive" ||
      entry.party_type !== "Customer" || entry.party !== event.customer || entry.company !== event.company ||
      entry.mode_of_payment !== config.erp.modeOfPayment ||
      entry.paid_from !== config.erp.paidFrom || entry.paid_to !== config.erp.paidTo ||
      entry.paid_from_account_currency !== event.currency || entry.paid_to_account_currency !== event.currency ||
      Number(entry.source_exchange_rate) !== 1 || Number(entry.target_exchange_rate) !== 1 ||
      !sameAmount(entry.paid_amount) || !sameAmount(entry.received_amount) ||
      entry.references?.length !== 1 || reference?.reference_doctype !== event.payable_doctype ||
      reference?.reference_name !== event.payable_name || !sameAmount(reference?.allocated_amount) ||
      entry.deductions?.length || Number(entry.unallocated_amount || 0) !== 0) {
    fail("payment_entry_conflict");
  }
}

async function currentInvoice(db, event, config, settled = false) {
  const identity = { email: event.customer_email, customer: event.customer };
  const invoice = await ownedInvoice(db, identity, event.payable_name);
  if (!matchesOwner(event, invoice, identity) || (settled
    ? !/^0(?:\.0+)?$/.test(String(invoice.outstanding_amount))
    : !payableMatches(event, invoice))) fail("payable_document_changed");
  await assertLedger(db, invoice, config);
  return invoice;
}

async function postPayment(db, event) {
  const config = getPaymentRuntimeConfig();
  if (!config.erpConfigured) fail("payment_flow_not_ready");
  const transactionId = event.provider_transaction_id;
  // REST list permissions can hide a conflicting entry. Check every reference
  // in the same ERP database, then request the full document under API rights.
  const [rows] = await db.execute(
    "SELECT name FROM `tabPayment Entry` WHERE reference_no = :transactionId LIMIT 2", { transactionId }
  );
  if (!Array.isArray(rows) || rows.length > 1) fail("payment_entry_conflict");
  let entry;
  const reused = rows.length === 1;
  if (reused) {
    if (!rows[0]?.name) fail("payment_entry_conflict");
    entry = await readDoc("Payment Entry", rows[0].name);
    if (entry?.name !== rows[0].name) fail("payment_entry_conflict");
    assertPaymentEntry(entry, event, config);
    // Never submit an unrelated draft merely because its reference matches.
    if (entry.docstatus === 0 && event.effect_status !== "creating_entry") {
      fail("payment_entry_conflict");
    }
  } else {
    // A previous POST may still commit after a network timeout. Do not issue
    // another POST without proof. A subsequent retry may recover a visible entry.
    if (event.effect_status !== "pending" || event.payment_entry) fail("payment_entry_uncertain");
    const invoice = await currentInvoice(db, event, config);
    const draft = buildPaymentEntry({
      ...event, grand_total: invoice.grand_total, outstanding_amount: invoice.outstanding_amount
    }, transactionId, config);
    await updateEvent(db, event, { effect_status: "creating_entry" });
    entry = await createDoc("Payment Entry", draft);
    assertPaymentEntry(entry, event, config);
  }
  if (entry.docstatus === 0) {
    await currentInvoice(db, event, config);
    await updateEvent(db, event, { effect_status: "submitting", payment_entry: entry.name });
    entry = await submitDoc("Payment Entry", entry.name);
    assertPaymentEntry(entry, event, config);
  }
  if (entry.docstatus !== 1) fail("payment_entry_uncertain");
  await currentInvoice(db, event, config, true);
  await updateEvent(db, event, { effect_status: "created", payment_entry: entry.name, last_error: null });
  return { accepted: true, outcome: "approved", effect: reused ? "reused" : "created" };
}

async function settle(db, event, fetchImpl) {
  try {
    if (!validHostedUrl(event.hpp_url)) fail("provider_result_mismatch");
    const { session, outcome } = await verifyWindcaveNotification({ sessionId: event.provider_session_id }, fetchImpl);
    if (!paymentSessionMatchesEvent(session, event) || session.id !== event.provider_session_id ||
        (event.provider_transaction_id && (outcome !== "approved" || event.provider_transaction_id !== session.transactionId)) ||
        (["approved", "declined", "cancelled"].includes(event.status) && event.status !== outcome)) {
      fail("provider_result_mismatch");
    }
    const audit = {
      callback_count: Number(event.callback_count) + 1,
      provider_payload_hash: crypto.createHash("sha256").update(JSON.stringify(session)).digest("hex")
    };
    if (outcome === "approved") {
      // Persist the binding under the unique transaction key before any ERP mutation.
      await updateEvent(db, event, { ...audit, status: outcome, provider_transaction_id: session.transactionId });
      return await postPayment(db, { ...event, transaction_utc: session.transactionUtc });
    }
    if (outcome === "declined" || outcome === "cancelled") {
      await updateEvent(db, event, { ...audit, status: outcome, effect_status: "not_required", last_error: null });
      return { accepted: true, outcome, effect: "not_required" };
    }
    const expires = Math.min(localExpiry(event), Date.parse(session.expires));
    const active = expires > Date.now();
    const reusable = active && session.state === "init" && session.attempts === 0;
    await updateEvent(db, event, { ...audit, status: "pending",
      last_error: active && session.state !== "complete" ? null : "payment_review_required" });
    return { accepted: true, outcome: "pending", effect: "not_required", reusable, expires };
  } catch (error) {
    // Do not persist external exception text. Keep any durable transaction and
    // posting phase so a retry can reconcile rather than create another entry.
    await updateEvent(db, event, { last_error: "payment_reconciliation_required" });
    throw error;
  }
}

export async function processWindcaveNotification(payload, fetchImpl = fetch) {
  const id = notificationSessionId(payload);
  await assertWebsiteMigrationsApplied();
  const known = await eventBy(getErpPool(), "provider_session_id", id);
  if (!known || known.provider !== "windcave") fail("payment_event_not_found");
  return withInvoiceLock(known.payable_name, async db => {
    const event = await eventBy(db, "provider_session_id", id);
    if (!event || event.name !== known.name || event.payable_name !== known.payable_name) fail("payment_event_not_found");
    return settle(db, event, fetchImpl);
  });
}
