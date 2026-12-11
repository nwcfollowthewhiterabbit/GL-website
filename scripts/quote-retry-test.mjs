import assert from "node:assert/strict";
import { test } from "node:test";
import { createDoc } from "../api/erpnext-rest.mjs";
import { retryQuotationDeadlock } from "../api/quote-service.mjs";
import { createQuoteRequest as sendQuote } from "../src/lib/api.ts";

const rollback = () => Response.json({ exc_type: "QueryDeadlockError" }, { status: 500 });

test("Frappe numbering conflict retries the quotation operation with tracebacks disabled", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => rollback());
  fetch.mock.mockImplementationOnce(async () => Response.json({ data: { name: "QTN-2" } }), 1);
  const result = await retryQuotationDeadlock(() => createDoc("Quotation", { website_quote_id: "GLQ-2" }));
  assert.equal(result.name, "QTN-2");
  assert.equal(fetch.mock.callCount(), 2);
  assert.equal(fetch.mock.calls[0].arguments[1].body, fetch.mock.calls[1].arguments[1].body);
});

test("persistent transaction conflicts stop after three attempts", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => rollback());
  await assert.rejects(retryQuotationDeadlock(() => createDoc("Quotation", {})), { erpExceptionType: "QueryDeadlockError" });
  assert.equal(fetch.mock.callCount(), 3);
});

test("unknown HTTP or transport failures never trigger an automatic second write", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => { throw new Error("connection lost"); });
  fetch.mock.mockImplementationOnce(async () => Response.json({
    exc_type: "ValidationError", exception: "untrusted text: QueryDeadlockError"
  }, { status: 500 }), 0);
  await assert.rejects(retryQuotationDeadlock(() => createDoc("Quotation", {})), { erpExceptionType: "ValidationError" });
  await assert.rejects(retryQuotationDeadlock(() => createDoc("Quotation", {})), /connection lost/);
  assert.equal(fetch.mock.callCount(), 2);
});

test("browser retains the pending ID for double submit and retry even if storage is blocked", async t => {
  const ids = [];
  let confirmed = false;
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    ids.push(JSON.parse(init.body).id);
    return confirmed
      ? Response.json({ mode: "idempotent", quotation: "QTN-2" })
      : Response.json({ error: "temporarily_unavailable" }, { status: 503 });
  });
  globalThis.window = { get localStorage() { throw new Error("storage denied"); } };
  try {
    const payload = { lines: [{ sku: "GL-WEB-E2E", qty: 1 }] };
    await Promise.all([sendQuote(payload), sendQuote(payload)]);
    confirmed = true;
    await sendQuote(payload);
    assert.match(ids[0], /^GLQ-/);
    assert.deepEqual(ids.slice(0, 3), [ids[0], ids[0], ids[0]]);
    await sendQuote(payload);
    assert.notEqual(ids[3], ids[0], "a new request after a receipt gets a new ID");
  } finally {
    delete globalThis.window;
  }
});
