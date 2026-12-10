// Run from the storefront root, including inside the API container via stdin.
// Output is built from fixed labels. Never return provider config, ERP rows,
// request headers, account names, grant text or exceptions from either service.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const insertFields = "name creation modified request_id provider payable_doctype payable_name customer customer_email company grand_total original_outstanding_amount amount currency status effect_status";
const updateFields = "modified provider_session_id provider_transaction_id hpp_url expires_at status effect_status payment_entry callback_count provider_payload_hash last_error";
const eventFields = [...new Set((insertFields + " " + updateFields).split(" "))].join(" ");
const orderFields = "name company customer docstatus contact_person contact_email";
const lineFields = "name parent parenttype parentfield";
const columns = {
  "GL Website Schema Migration": "migration_id checksum",
  "Website Payment Event": eventFields,
  "Website Customer Credential": "name creation enabled email customer",
  Customer: "name customer_name customer_group territory customer_type",
  Contact: "name email_id user mobile_no phone",
  "Contact Email": "parent parenttype email_id",
  "Dynamic Link": "parent parenttype link_doctype link_name",
  Quotation: "name company party_name quotation_to contact_person contact_email creation website_customer_email website_source website_quote_id website_payload enq_det",
  "Quotation Item": lineFields,
  "Sales Order": orderFields,
  "Sales Order Item": lineFields + " prevdoc_docname quotation_item",
  "Sales Invoice": orderFields + " currency party_account_currency grand_total outstanding_amount status debit_to is_return",
  "Sales Invoice Item": lineFields + " sales_order so_detail",
  Company: "name default_currency",
  Account: "name company account_type account_currency disabled is_group",
  "Mode of Payment": "name enabled",
  "Payment Entry": "name reference_no"
};
// These queries in document-access and payment-orchestration also select t.*.
// Explicit names below detect missing columns even when a wildcard is present.
const wildcard = new Set(["Quotation", "Sales Order", "Sales Invoice", "Website Payment Event"]);
const operations = ["read", "create", "write", "submit"];
const present = value => typeof value === "string" && value.trim() !== "";
const yes = value => value === 1 || value === true;
const put = (report, key, ok) => { report[key] = ok ? "pass" : "fail"; };

async function schema(db) {
  const checks = {};
  for (const [table, fields] of Object.entries(columns)) {
    const select = fields.split(" ").map(name => "t.`" + name + "`").join(", ");
    try {
      const [rows] = await db.execute("SELECT " + (wildcard.has(table) ? "t.*, " : "") + select +
        " FROM `tab" + table + "` t LIMIT 0");
      put(checks, table, Array.isArray(rows) && rows.length === 0);
    } catch (error) {
      if (["ER_TABLEACCESS_DENIED_ERROR", "ER_COLUMNACCESS_DENIED_ERROR"].includes(error?.code)) checks[table] = "denied";
      else if (["ER_NO_SUCH_TABLE", "ER_BAD_FIELD_ERROR"].includes(error?.code)) checks[table] = "missing";
      else checks[table] = "unverified";
    }
  }
  return checks;
}

// Read only direct privilege metadata for the active DB principal. A role,
// wildcard schema or privilege hidden by the server can remain unconfirmed.
// A narrow column grant is sufficient when it covers every required field.
const grantsSql = `SELECT privilege_type AS operation, field FROM (
  SELECT grantee, privilege_type, NULL AS field FROM information_schema.USER_PRIVILEGES
  UNION ALL
  SELECT grantee, privilege_type, NULL FROM information_schema.SCHEMA_PRIVILEGES
    WHERE table_schema = DATABASE()
  UNION ALL
  SELECT grantee, privilege_type, NULL FROM information_schema.TABLE_PRIVILEGES
    WHERE table_schema = DATABASE() AND table_name = 'tabWebsite Payment Event'
  UNION ALL
  SELECT grantee, privilege_type, column_name FROM information_schema.COLUMN_PRIVILEGES
    WHERE table_schema = DATABASE() AND table_name = 'tabWebsite Payment Event'
) AS grants_for_event
WHERE BINARY grantee = BINARY CONCAT(
  QUOTE(LEFT(CURRENT_USER(), CHAR_LENGTH(CURRENT_USER()) - CHAR_LENGTH(SUBSTRING_INDEX(CURRENT_USER(), '@', -1)) - 1)),
  '@', QUOTE(SUBSTRING_INDEX(CURRENT_USER(), '@', -1)))
  AND privilege_type IN ('INSERT','UPDATE')`;

async function eventPrivileges(db) {
  const result = { insert: "unverified", update: "unverified" };
  try {
    const [rows] = await db.execute(grantsSql);
    for (const [op, fields] of Object.entries({ insert: insertFields, update: updateFields })) {
      const allowed = new Set(rows.filter(row => row.operation === op.toUpperCase()).map(row => row.field));
      if (allowed.has(null) || fields.split(" ").every(field => allowed.has(field))) result[op] = "pass";
    }
  } catch { /* Unreadable metadata cannot establish write access. */ }
  return result;
}

// Mirror the ledger constraints that can be checked without reading any
// invoice. The actual invoice's company, debit_to and balance are checked later.
async function mapping(db, erp) {
  const { modeOfPayment, paidFrom, paidTo } = erp;
  if (![modeOfPayment, paidFrom, paidTo].every(present)) return "not_configured";
  if (paidFrom === paidTo) return "fail";
  try {
    const [rows] = await db.execute(
      `SELECT COUNT(*) AS matches_found FROM \`tabCompany\` c
       JOIN \`tabAccount\` src ON src.company = c.name AND BINARY src.name = BINARY :paidFrom
       JOIN \`tabAccount\` dst ON dst.company = c.name AND BINARY dst.name = BINARY :paidTo
       JOIN \`tabMode of Payment\` mop ON BINARY mop.name = BINARY :modeOfPayment AND mop.enabled = 1
       WHERE c.default_currency = 'FJD' AND src.name <> dst.name AND src.account_type = 'Receivable'
         AND src.disabled = 0 AND dst.disabled = 0 AND src.is_group = 0 AND dst.is_group = 0
         AND COALESCE(NULLIF(src.account_currency, ''), c.default_currency) = 'FJD'
         AND COALESCE(NULLIF(dst.account_currency, ''), c.default_currency) = 'FJD'`,
      { modeOfPayment, paidFrom, paidTo }
    );
    return rows.length === 1 && [1, "1"].includes(rows[0].matches_found) ? "pass" : "fail";
  } catch { return "unverified"; }
}

function restOrigin(value) {
  try {
    const url = new URL(value);
    // Frappe may be reached over an internal HTTP service network.
    if (["https:", "http:"].includes(url.protocol) && value.replace(/\/+$/, "") === url.origin) return url.origin;
  } catch { /* Invalid destination. Do not send credentials. */ }
  return "";
}

async function permissions(env, fetchImpl) {
  const checks = { identity: "unverified", ...Object.fromEntries(operations.map(op => [op, "unverified"])) };
  const origin = restOrigin(env.ERPNEXT_BASE_URL);
  const expected = env.PAYMENT_PREFLIGHT_REST_USER?.trim();
  if (!origin || !present(env.ERPNEXT_API_KEY) || !present(env.ERPNEXT_API_SECRET) ||
      !expected || /^(guest|administrator)$/i.test(expected)) return checks;
  const headers = { Accept: "application/json", Authorization: `token ${env.ERPNEXT_API_KEY}:${env.ERPNEXT_API_SECRET}` };
  if (env.ERPNEXT_SITE_NAME) headers["X-Frappe-Site-Name"] = env.ERPNEXT_SITE_NAME;
  const get = async method => {
    const response = await fetchImpl(origin + "/api/method/" + method, {
      method: "GET", headers, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(13000)
    });
    if (!response.ok) throw new Error("permission_check_failed");
    return (await response.json()).message;
  };
  try {
    const identity = await get("frappe.auth.get_logged_user");
    put(checks, "identity", identity === expected);
    if (identity !== expected) return checks;
  } catch { return checks; }
  for (const op of operations) {
    try {
      const result = await get("frappe.client.has_permission?doctype=Payment%20Entry&docname=&perm_type=" + op);
      put(checks, op, yes(result?.has_permission));
    } catch { /* Keep this permission unverified and continue. */ }
  }
  return checks;
}

function configChecks(config, env) {
  const checks = {};
  put(checks, "gateway_endpoint", ["uat", "production"].includes(config.environment));
  put(checks, "gateway_user_present", present(env.PAYMENT_API_USERNAME));
  put(checks, "gateway_key_present", present(env.PAYMENT_API_KEY));
  put(checks, "https_callback_origin", restOrigin(env.STORE_PUBLIC_URL).startsWith("https://"));
  put(checks, "gateway_configuration", config.gatewayConfigured === true && ["uat", "production"].includes(config.environment));
  put(checks, "invoice_in_fjd", config.payableDoctype === "Sales Invoice" && config.currency === "FJD" &&
    config.erp.amountMode === "outstanding_total");
  put(checks, "erp_credentials", present(env.ERPNEXT_API_KEY) && present(env.ERPNEXT_API_SECRET) && !!restOrigin(env.ERPNEXT_BASE_URL));
  put(checks, "expected_rest_identity_supplied", present(env.PAYMENT_PREFLIGHT_REST_USER));
  put(checks, "payment_mode_supplied", present(config.erp.modeOfPayment));
  put(checks, "receivable_supplied", present(config.erp.paidFrom));
  put(checks, "clearing_supplied", present(config.erp.paidTo));
  const mode = env.PAYMENT_PREFLIGHT_MODE || "disabled";
  const flag = name => (env[name] || "").trim().toLowerCase();
  const off = name => ["", "0", "false", "no", "off"].includes(flag(name));
  const on = name => ["1", "true", "yes", "on"].includes(flag(name));
  const flags = ["PAYMENT_ENABLED", "PAYMENT_ERP_WRITE_ENABLED"];
  // Defaults deliberately assess the pre-activation state. Never require a
  // live switch to pass a configuration review.
  put(checks, "expected_switches", mode === "disabled"
    ? flags.every(off) && config.enabled === false && config.erp.writeEnabled === false
    : mode === "enabled" && flags.every(on) && config.enabled === true && config.erp.writeEnabled === true);
  return checks;
}

export async function inspectPayments({ db, config, env, fetchImpl }) {
  const checks = {
    configuration: configChecks(config, env),
    sql_columns: await schema(db),
    event_direct_grants: await eventPrivileges(db),
    ledger: { mapping: await mapping(db, config.erp) },
    payment_entry: await permissions(env, fetchImpl)
  };
  return {
    checked_utc: new Date().toISOString(),
    scope: "Static access and configuration checks only. No gateway calls, document reads, writes or payment tests.",
    checks,
    static_checks_passed: Object.values(checks).every(group => Object.values(group).every(value => value === "pass")),
    bank_approval: "not_assessed"
  };
}

async function main() {
  let pool;
  try {
    const load = path => import(pathToFileURL(resolve(process.cwd(), "api", path)).href);
    const { getErpPool } = await load("erpnext-db.mjs");
    const { getPaymentRuntimeConfig } = await load("payment-service.mjs");
    const env = process.env;
    if (!present(env.ERPNEXT_DB_USER) || env.ERPNEXT_DB_USER.trim().toLowerCase() === "root" ||
        !present(env.ERPNEXT_DB_PASSWORD)) throw new Error("restricted_runtime_identity_required");
    pool = getErpPool();
    const result = await inspectPayments({ db: pool, config: getPaymentRuntimeConfig(), env, fetchImpl: fetch });
    await pool.end();
    pool = null;
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.static_checks_passed ? 0 : 1;
  } catch {
    if (pool) await pool.end().catch(() => {});
    console.log(JSON.stringify({ static_checks_passed: false, bank_approval: "not_assessed", error: "preflight_unavailable" }));
    process.exitCode = 2;
  }
}

const stdin = !process.argv[1] || process.argv[1] === "-";
if (stdin ? /\[eval\d*\]$/.test(import.meta.url) : import.meta.url === pathToFileURL(process.argv[1]).href) await main();
