import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { inspectPayments } from "./payment-preflight.mjs";

const secret = "private-fixture-never-emit";
const identity = secret + "@example.test";
const source = fileURLToPath(new URL("./payment-preflight.mjs", import.meta.url));
const env = {
  PAYMENT_API_USERNAME: secret, PAYMENT_API_KEY: secret, STORE_PUBLIC_URL: "https://shop.example.test",
  ERPNEXT_BASE_URL: "https://erp.example.test", ERPNEXT_SITE_NAME: "site.example.test",
  ERPNEXT_API_KEY: secret, ERPNEXT_API_SECRET: secret, PAYMENT_PREFLIGHT_REST_USER: identity,
  PAYMENT_ENABLED: "false", PAYMENT_ERP_WRITE_ENABLED: "false"
};
const config = {
  enabled: false, gatewayConfigured: true, environment: "uat", payableDoctype: "Sales Invoice", currency: "FJD",
  erp: { writeEnabled: false, amountMode: "outstanding_total", modeOfPayment: secret + "-mode",
    paidFrom: secret + "-from", paidTo: secret + "-to" }
};
const grants = [{ operation: "INSERT", field: null }, { operation: "UPDATE", field: null }];

async function probe(options = {}) {
  const sql = [];
  const requests = [];
  const result = await inspectPayments({
    env: { ...env, ...options.env },
    config: { ...config, ...options.config, erp: { ...config.erp, ...options.erp } },
    db: {
      async execute(query, params) {
        sql.push({ query, params });
        if (query.includes("information_schema")) return [options.grants ?? grants];
        if (query.includes("matches_found")) return [options.mapping ? options.mapping(query, params) : [{ matches_found: 1 }]];
        if (query.includes("tabWebsite Payment Event") && options.sqlError) throw options.sqlError;
        return [[]];
      }
    },
    fetchImpl: async (url, init) => {
      requests.push({ url: new URL(url), init });
      if (url.includes("get_logged_user")) return Response.json({ message: options.identity ?? identity });
      if (options.httpError) return new Response(secret, { status: 403 });
      if (options.timeout) throw new Error(secret);
      return Response.json({ message: { has_permission: options.permission ?? 1 } });
    }
  });
  assert.doesNotMatch(JSON.stringify(result), new RegExp(secret));
  assert.equal(result.bank_approval, "not_assessed");
  return { ...result, sql, requests };
}

test("only empty selects, scoped grant metadata, mapping aggregate and restricted ERP GETs", async () => {
  const { static_checks_passed, sql, requests } = await probe();
  assert.equal(static_checks_passed, true);
  assert.equal(sql.length, 19);
  for (const { query } of sql) {
    assert.match(query, /^SELECT /);
    if (!query.includes("information_schema") && !query.includes("matches_found")) assert.match(query, / LIMIT 0$/);
    assert.doesNotMatch(query, new RegExp(secret));
  }
  const events = sql.find(({ query }) => query.endsWith("FROM `tabWebsite Payment Event` t LIMIT 0")).query;
  for (const col of ["hpp_url", "expires_at", "provider_payload_hash", "customer_email", "original_outstanding_amount",
    "provider_transaction_id", "callback_count", "effect_status", "payment_entry", "last_error"]) assert.ok(events.includes(col));
  assert.equal(requests.length, 5);
  assert.deepEqual(requests.slice(1).map(({ url }) => url.searchParams.get("perm_type")), ["read", "create", "write", "submit"]);
  for (const { url, init } of requests) {
    assert.equal(url.origin, env.ERPNEXT_BASE_URL);
    assert.equal(init.method, "GET");
    assert.equal(init.redirect, "error");
    assert.equal(init.body, undefined);
    assert.equal(init.headers["X-Frappe-Site-Name"], env.ERPNEXT_SITE_NAME);
    assert.ok(init.signal);
    if (url.pathname.endsWith("has_permission")) {
      assert.equal(url.searchParams.get("doctype"), "Payment Entry");
      assert.equal(url.searchParams.get("docname"), "");
    } else assert.equal(url.pathname, "/api/method/frappe.auth.get_logged_user");
  }
});

test("missing grants, rejected SQL and untrusted REST responses fail closed without exception text", async () => {
  for (const options of [
    { grants: [] }, { grants: [{ operation: "UPDATE", field: "status" }, grants[0]] },
    { sqlError: Object.assign(new Error(secret), { code: "ER_TABLEACCESS_DENIED_ERROR" }) },
    { sqlError: Object.assign(new Error(secret), { code: "ER_BAD_FIELD_ERROR" }) },
    { sqlError: new Error(secret) }, { httpError: true }, { timeout: true },
    { permission: "true" }, { permission: "0" }, { permission: false }, { permission: {} },
    { config: { gatewayConfigured: false } }, { erp: { amountMode: "deposit" } },
    { env: { PAYMENT_ENABLED: "unexpected" } }, { env: { PAYMENT_PREFLIGHT_MODE: "enabled" } }
  ]) assert.equal((await probe(options)).static_checks_passed, false);
  assert.equal((await probe({ permission: true })).static_checks_passed, true);
});

test("identity mismatch stops before permission checks and invalid targets receive no credentials", async () => {
  const wrong = await probe({ identity: "different@example.test" });
  assert.equal(wrong.static_checks_passed, false);
  assert.equal(wrong.requests.length, 1);
  for (const patch of [{ PAYMENT_PREFLIGHT_REST_USER: "" }, { PAYMENT_PREFLIGHT_REST_USER: "Administrator" },
    { ERPNEXT_BASE_URL: "https://erp.example.test/unexpected" }, { ERPNEXT_API_SECRET: "" }]) {
    const result = await probe({ env: patch });
    assert.equal(result.requests.length, 0);
    assert.equal(result.static_checks_passed, false);
  }
});

test("mode comparison never depends on flipping a live switch", async () => {
  const settings = {
    env: { PAYMENT_ENABLED: "true", PAYMENT_ERP_WRITE_ENABLED: "true", PAYMENT_PREFLIGHT_MODE: "enabled" },
    config: { enabled: true }, erp: { writeEnabled: true }
  };
  assert.equal((await probe(settings)).static_checks_passed, true);
  settings.env.PAYMENT_PREFLIGHT_MODE = "disabled";
  assert.equal((await probe(settings)).static_checks_passed, false);
});

test("mapping requires one active same-company FJD pair and enabled payment mode", async () => {
  const missing = await probe({ erp: { paidTo: "" } });
  assert.equal(missing.checks.ledger.mapping, "not_configured");
  assert.equal(missing.sql.some(({ query }) => query.includes("matches_found")), false);
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("CREATE TABLE tabCompany(name, default_currency);" +
      "CREATE TABLE tabAccount(name, company, account_type, account_currency, disabled, is_group);" +
      "CREATE TABLE `tabMode of Payment`(name, enabled); INSERT INTO tabCompany VALUES ('F', 'FJD');");
    db.prepare("INSERT INTO `tabMode of Payment` VALUES (?,1)").run(config.erp.modeOfPayment);
    db.prepare("INSERT INTO tabAccount VALUES (?, 'F', 'Receivable', '', 0, 0)").run(config.erp.paidFrom);
    db.prepare("INSERT INTO tabAccount VALUES (?, 'F', 'Bank', 'FJD', 0, 0)").run(config.erp.paidTo);
    const mapping = (query, params) => db.prepare(query.replaceAll("BINARY ", "")).all(params);
    assert.equal((await probe({ mapping })).static_checks_passed, true);
    for (const change of [
      "UPDATE tabAccount SET company='different' WHERE account_type='Bank'",
      "UPDATE tabAccount SET account_currency='USD'", "UPDATE tabAccount SET disabled=1",
      "UPDATE tabAccount SET is_group=1", "UPDATE tabAccount SET account_type='Bank'",
      "UPDATE `tabMode of Payment` SET enabled=0", "INSERT INTO tabAccount SELECT * FROM tabAccount"
    ]) {
      db.exec("BEGIN;" + change);
      assert.equal((await probe({ mapping })).static_checks_passed, false);
      db.exec("ROLLBACK");
    }
  } finally { db.close(); }
});

test("CLI file and stdin exit nonzero on missing config or unavailable runtime and redact errors", () => {
  const dir = mkdtempSync(join(tmpdir(), "payment-preflight-"));
  try {
    mkdirSync(join(dir, "api"));
    writeFileSync(join(dir, "api", "erpnext-db.mjs"), "export function getErpPool(){return {execute: async()=>[[]],end:async()=>{}}}");
    writeFileSync(join(dir, "api", "payment-service.mjs"), "export function getPaymentRuntimeConfig(){return {erp:{}}}");
    for (const stdin of [false, true]) {
      const run = runtime => spawnSync(process.execPath, stdin ? ["--input-type=module", "-"] : [source], {
        cwd: dir, input: stdin ? readFileSync(source) : undefined, encoding: "utf8", env: runtime
      });
      for (const [runtime, exit] of [[{}, 2], [{ ERPNEXT_DB_USER: secret, ERPNEXT_DB_PASSWORD: secret }, 1]]) {
        const result = run(runtime);
        assert.equal(result.status, exit);
        assert.equal(JSON.parse(result.stdout).static_checks_passed, false);
        assert.doesNotMatch(result.stdout + result.stderr, new RegExp(secret));
      }
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
