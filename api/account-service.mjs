import { amountOrNull, currencyCode, documentTotal, invoiceAmounts } from "./document-money.mjs";
import { displayItemName, withoutEmbeddedPrices } from "./catalog-verified-content.mjs";
import crypto from "node:crypto";
import { getErpPool } from "./erpnext-db.mjs";
import { assertWebsiteMigrationsApplied } from "./migrations/runner.mjs";

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const WEBSITE_CUSTOMER_ROLE = "Website Customer";
const WEBSITE_CREDENTIAL_TABLE = "tabWebsite Customer Credential";
const PASSWORD_MIN_LENGTH = 10;
const PASSWORD_MAX_LENGTH = 128;
const runtimeSessionSecret = crypto.randomBytes(32).toString("base64url");
let credentialTableReady;
export const ACCOUNT_SESSION_COOKIE = "gl_account_session";

export function isAccountLoginAvailable() {
  return process.env.ACCOUNT_LOGIN_ENABLED === "true" && clean(process.env.ACCOUNT_SESSION_SECRET).length >= 32;
}

function clean(value) {
  return String(value || "").trim();
}

export function normalizeAccountEmail(value) {
  return clean(value).replace(/[A-Z]/g, (character) => character.toLowerCase());
}

const normalizeEmail = normalizeAccountEmail;

export function sameAccountEmail(left, right) {
  return normalizeEmail(left) === normalizeEmail(right);
}

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean(value));
}

function nowMs() {
  return Date.now();
}

function nowSql() {
  return new Date().toISOString().slice(0, 19).replace("T", " ");
}

function stableName(prefix, value) {
  return `${prefix}-${crypto.createHash("sha1").update(value).digest("hex").slice(0, 16)}`;
}

function sessionSecret() {
  return clean(process.env.ACCOUNT_SESSION_SECRET) || runtimeSessionSecret;
}

function hash(value) {
  return crypto.createHmac("sha256", sessionSecret()).update(value).digest("base64url");
}

function safeEqual(leftValue, rightValue) {
  const left = Buffer.from(String(leftValue || ""));
  const right = Buffer.from(String(rightValue || ""));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

export function createAccountSessionToken(email, credentialVersion = 1) {
  const payload = Buffer.from(
    JSON.stringify({
      email,
      credentialVersion: Number(credentialVersion),
      issuedAt: nowMs(),
      expiresAt: nowMs() + SESSION_TTL_MS,
      nonce: crypto.randomBytes(12).toString("base64url")
    })
  ).toString("base64url");
  return `${payload}.${hash(payload)}`;
}

function sessionFromToken(tokenValue) {
  const token = clean(tokenValue);
  const [payload, signature, ...extra] = token.split(".");
  if (!payload || !signature || extra.length || !safeEqual(hash(payload), signature)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    const email = normalizeEmail(parsed.email);
    const expiresAt = Number(parsed.expiresAt || 0);
    if (!isValidEmail(email) || !expiresAt || expiresAt <= nowMs()) return null;
    const credentialVersion = Number(parsed.credentialVersion || 0);
    if (!Number.isInteger(credentialVersion) || credentialVersion < 1) return null;
    return {
      email,
      token,
      credentialVersion,
      createdAt: new Date(Number(parsed.issuedAt || nowMs())).toISOString(),
      expiresAt
    };
  } catch {
    return null;
  }
}

function cookieValue(req) {
  const cookies = String(req.headers.cookie || "").split(";");
  for (const cookie of cookies) {
    const [name, ...value] = cookie.trim().split("=");
    if (name === ACCOUNT_SESSION_COOKIE) {
      try { return decodeURIComponent(value.join("=")); } catch { return ""; }
    }
  }
  return "";
}

export function accountSessionCookieOptions(req) {
  const forwardedProto = clean(req.headers["x-forwarded-proto"]).split(",")[0];
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" || req.secure || forwardedProto === "https",
    sameSite: "lax",
    maxAge: SESSION_TTL_MS,
    path: "/"
  };
}

function placeholders(values, prefix = "value") {
  return values.map((_, index) => `:${prefix}${index}`).join(", ");
}

function namedList(values, prefix = "value") {
  return Object.fromEntries(values.map((value, index) => [`${prefix}${index}`, value]));
}

function accountLine(row) {
  // Draft quotation queries omit rates. Submitted business documents keep the original ERP copy.
  const issued = row.rate !== undefined;
  const name = displayItemName(row.item_code, row.item_name || row.item_code);
  const description = row.description || "";
  return {
    itemCode: row.item_code,
    itemName: issued ? name : (withoutEmbeddedPrices(name) || row.item_code),
    description: issued ? description : withoutEmbeddedPrices(description, row.item_code),
    qty: Number(row.qty || 0),
    uom: row.uom || row.stock_uom || "",
    ...(issued ? { rate: amountOrNull(row.rate), amount: amountOrNull(row.amount) } : {}),
    image: row.image || null,
    deliveryDate: row.delivery_date,
    deliveredQty: row.delivered_qty === undefined ? undefined : Number(row.delivered_qty || 0),
    billedAmount: row.billed_amt === undefined ? undefined : Number(row.billed_amt || 0)
  };
}

async function getUserByEmail(email) {
  const [rows] = await getErpPool().execute(
    `
      SELECT name, email, first_name, last_name, full_name, enabled, user_type, last_login, last_active
      FROM \`tabUser\`
      WHERE BINARY LOWER(name) = BINARY :email OR BINARY LOWER(email) = BINARY :email
      LIMIT 1
    `,
    { email }
  );
  if (!rows[0]) return null;

  const [roleRows] = await getErpPool().execute(
    "SELECT role FROM `tabHas Role` WHERE parent = :user AND parenttype = 'User' ORDER BY idx",
    { user: rows[0].name }
  );

  return {
    name: rows[0].name,
    email: rows[0].email || email,
    firstName: rows[0].first_name || "",
    lastName: rows[0].last_name || "",
    fullName: rows[0].full_name || rows[0].name,
    enabled: Boolean(Number(rows[0].enabled || 0)),
    userType: rows[0].user_type || "",
    lastLogin: rows[0].last_login || "",
    lastActive: rows[0].last_active || "",
    roles: roleRows.map((row) => row.role).filter(Boolean)
  };
}

async function getContactsByEmail(email) {
  const [rows] = await getErpPool().execute(
    `
      SELECT DISTINCT c.name, c.first_name, c.last_name, c.email_id, c.mobile_no, c.phone, c.user, c.status
      FROM \`tabContact\` c
      LEFT JOIN \`tabContact Email\` ce ON ce.parent = c.name
      WHERE BINARY LOWER(IFNULL(c.email_id, '')) = BINARY :email
         OR BINARY LOWER(IFNULL(ce.email_id, '')) = BINARY :email
         OR BINARY LOWER(IFNULL(c.user, '')) = BINARY :email
      ORDER BY c.is_primary_contact DESC, c.modified DESC
    `,
    { email }
  );
  return rows;
}

async function getCustomersForContacts(contacts) {
  if (!contacts.length) return [];
  const contactNames = contacts.map((contact) => contact.name);
  const params = namedList(contactNames, "contact");
  const [rows] = await getErpPool().execute(
    `
      SELECT DISTINCT c.name, c.customer_name, c.email_id, c.mobile_no, c.customer_group, c.territory
      FROM \`tabCustomer\` c
      JOIN \`tabDynamic Link\` dl ON dl.link_doctype = 'Customer' AND dl.link_name = c.name
      WHERE dl.parenttype = 'Contact'
        AND dl.parent IN (${placeholders(contactNames, "contact")})
      ORDER BY c.modified DESC
    `,
    params
  );
  return rows;
}

async function getFallbackCustomersByEmail(email) {
  const [rows] = await getErpPool().execute(
    `
      SELECT name, customer_name, email_id, mobile_no, customer_group, territory
      FROM \`tabCustomer\`
      WHERE BINARY LOWER(IFNULL(email_id, '')) = BINARY :email
      ORDER BY modified DESC
      LIMIT 5
    `,
    { email }
  );
  return rows;
}

function profileFromCustomer(row, email) {
  return row
    ? {
        name: row.name,
        customerName: row.customer_name || row.name,
        email: row.email_id || email,
        phone: row.mobile_no || "",
        group: row.customer_group || "",
        territory: row.territory || ""
      }
    : {
        name: "",
        customerName: email,
        email,
        phone: "",
        group: "",
        territory: ""
      };
}

export async function resolveCustomerAccessByEmail(emailValue) {
  const email = normalizeEmail(emailValue);
  if (!email) {
    return { email: "", user: null, contacts: [], customers: [], customerNames: [], profile: null, source: "empty" };
  }

  const [user, contacts] = await Promise.all([getUserByEmail(email), getContactsByEmail(email)]);
  let customers = await getCustomersForContacts(contacts);
  let source = customers.length ? "user_contact_customer" : "customer_email_fallback";
  if (!customers.length) customers = await getFallbackCustomersByEmail(email);

  const customerNames = customers.map((customer) => customer.name).filter(Boolean);
  return {
    email,
    user,
    contacts: contacts.map((contact) => ({
      name: contact.name,
      firstName: contact.first_name || "",
      lastName: contact.last_name || "",
      email: contact.email_id || email,
      phone: contact.mobile_no || contact.phone || "",
      user: contact.user || "",
      status: contact.status || ""
    })),
    customers: customers.map((customer) => profileFromCustomer(customer, email)),
    customerNames,
    profile: profileFromCustomer(customers[0], email),
    source
  };
}

export function isProvisionedWebsiteCustomerAccess(access, customerValue) {
  const customer = clean(customerValue);
  if (!customer || !access?.customerNames?.includes(customer)) return false;

  const email = normalizeEmail(access.email);
  const customerEmailMatches = access.customers?.some(
    (entry) => entry.name === customer && normalizeEmail(entry.email) === email
  );
  const contactEmailMatches = access.contacts?.some(
    (contact) => normalizeEmail(contact.email) === email
  );
  const websiteUserMatches = Boolean(
    access.user?.enabled &&
      access.user.userType === "Website User" &&
      access.user.roles.includes(WEBSITE_CUSTOMER_ROLE) &&
      access.contacts.some((contact) => normalizeEmail(contact.user) === email)
  );

  return Boolean(customerEmailMatches || contactEmailMatches || websiteUserMatches);
}

export function isDocumentWithinCustomerAccess(document, access) {
  const documentEmail = normalizeEmail(document?.websiteCustomerEmail);
  const customer = clean(document?.customer);
  return Boolean(
    access?.email &&
      ((documentEmail && documentEmail === normalizeEmail(access.email)) ||
        (customer && Array.isArray(access.customerNames) && access.customerNames.includes(customer)))
  );
}

function passwordValue(value) {
  return String(value || "");
}

function validPassword(value) {
  const password = passwordValue(value);
  return password.length >= PASSWORD_MIN_LENGTH && password.length <= PASSWORD_MAX_LENGTH;
}

function scrypt(value, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(value, salt, 64, (error, derivedKey) => {
      if (error) reject(error);
      else resolve(derivedKey);
    });
  });
}

export async function hashWebsitePassword(password) {
  const salt = crypto.randomBytes(16).toString("base64url");
  const derivedKey = await scrypt(password, salt);
  return `scrypt$${salt}$${derivedKey.toString("base64url")}`;
}

async function passwordMatches(password, storedValue) {
  const [algorithm, salt, expectedValue, ...extra] = String(storedValue || "").split("$");
  if (algorithm !== "scrypt" || !salt || !expectedValue || extra.length) return false;
  const expected = Buffer.from(expectedValue, "base64url");
  const actual = await scrypt(password, salt);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

async function ensureWebsiteCredentialTable() {
  if (!credentialTableReady) {
    credentialTableReady = assertWebsiteMigrationsApplied().catch((error) => {
      credentialTableReady = null;
      throw error;
    });
  }
  await credentialTableReady;
}

export async function setWebsiteCustomerPassword({ customer, email, password }) {
  const customerName = clean(customer);
  const normalizedEmail = normalizeEmail(email);
  if (!customerName) return { ok: false, error: "customer_required" };
  if (!isValidEmail(normalizedEmail)) return { ok: false, error: "invalid_email" };
  if (!validPassword(password)) {
    return { ok: false, error: "password_length_invalid", minLength: PASSWORD_MIN_LENGTH, maxLength: PASSWORD_MAX_LENGTH };
  }

  const access = await linkWebsiteCustomerAccess({
    customer: customerName,
    email: normalizedEmail
  });
  if (!access.ok) return access;

  await ensureWebsiteCredentialTable();
  const now = nowSql();
  const passwordHash = await hashWebsitePassword(passwordValue(password));
  await getErpPool().execute(
    `
      INSERT INTO \`${WEBSITE_CREDENTIAL_TABLE}\`
        (name, creation, modified, modified_by, owner, docstatus, idx, customer, email, password_hash, enabled, session_version)
      VALUES
        (:name, :now, :now, 'Administrator', 'Administrator', 0, 0, :customer, :email, :passwordHash, 1, 1)
      ON DUPLICATE KEY UPDATE
        modified = VALUES(modified),
        customer = VALUES(customer),
        password_hash = VALUES(password_hash),
        enabled = 1,
        session_version = session_version + 1
    `,
    {
      name: stableName("website-credential", normalizedEmail),
      now,
      customer: customerName,
      email: normalizedEmail,
      passwordHash
    }
  );

  return { ok: true, customer: customerName, email: normalizedEmail };
}

export async function authenticateAccountPassword(emailValue, password) {
  if (!isAccountLoginAvailable()) {
    return { ok: false, error: "account_login_unavailable" };
  }
  const email = normalizeEmail(emailValue);
  if (!isValidEmail(email) || !validPassword(password)) return { ok: false, error: "invalid_credentials" };

  await ensureWebsiteCredentialTable();
  const [rows] = await getErpPool().execute(
    `
      SELECT customer, email, password_hash, enabled, session_version
      FROM \`${WEBSITE_CREDENTIAL_TABLE}\`
      WHERE BINARY LOWER(email) = BINARY :email
      LIMIT 1
    `,
    { email }
  );
  const credential = rows[0];
  if (!credential || !sameAccountEmail(credential.email, email) || !Boolean(Number(credential.enabled || 0))) {
    await scrypt(passwordValue(password), crypto.randomBytes(16).toString("base64url"));
    return { ok: false, error: "invalid_credentials" };
  }

  const [matches, access] = await Promise.all([
    passwordMatches(passwordValue(password), credential.password_hash),
    resolveCustomerAccessByEmail(email)
  ]);
  if (!matches || !isProvisionedWebsiteCustomerAccess(access, credential.customer)) {
    return { ok: false, error: "invalid_credentials" };
  }

  await getErpPool().execute(
    `UPDATE \`${WEBSITE_CREDENTIAL_TABLE}\` SET last_login = :now, modified = :now WHERE BINARY LOWER(email) = BINARY :email`,
    { email, now: nowSql() }
  );
  const token = createAccountSessionToken(email, credential.session_version);
  const session = sessionFromToken(token);

  return {
    ok: true,
    token,
    email,
    expiresAt: new Date(session.expiresAt).toISOString()
  };
}

export function getAccountSession(req) {
  const header = clean(req.headers.authorization);
  const bearerToken = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  return sessionFromToken(cookieValue(req) || bearerToken);
}

export function isAccountSessionCurrent(session, credential) {
  return Boolean(
    session &&
      credential &&
      Number(credential.enabled || 0) === 1 &&
      Number(credential.user_enabled || 0) === 1 &&
      Number(credential.session_version || 0) === Number(session.credentialVersion || 0)
  );
}

function sessionDigest(session) {
  return crypto.createHash("sha256").update(session.token).digest();
}

export async function getVerifiedAccountSession(req) {
  const session = getAccountSession(req);
  if (!session) return null;

  await ensureWebsiteCredentialTable();
  const [rows] = await getErpPool().execute(
    `
      SELECT
        credential.customer,
        credential.email,
        credential.enabled,
        credential.session_version,
        CASE WHEN user.name IS NULL THEN 1 ELSE IFNULL(user.enabled, 0) END AS user_enabled
      FROM \`${WEBSITE_CREDENTIAL_TABLE}\` credential
      LEFT JOIN \`tabUser\` user
        ON BINARY LOWER(user.name) = BINARY LOWER(credential.email) OR BINARY LOWER(user.email) = BINARY LOWER(credential.email)
      WHERE BINARY LOWER(credential.email) = BINARY :email
        AND NOT EXISTS (SELECT 1 FROM \`tabWebsite Session Revocation\` WHERE token_digest = :tokenDigest)
      LIMIT 1
    `,
    { email: session.email, tokenDigest: sessionDigest(session) }
  );
  const credential = rows[0];
  if (!isAccountSessionCurrent(session, credential) || !sameAccountEmail(credential.email, session.email)) return null;

  const access = await resolveCustomerAccessByEmail(session.email);
  return isProvisionedWebsiteCustomerAccess(access, credential.customer) ? { ...session, customer: credential.customer } : null;
}

export async function endAccountSession(req) {
  const session = getAccountSession(req);
  if (!session) return;

  const pool = getErpPool();
  await pool.execute(
    "DELETE FROM `tabWebsite Session Revocation` WHERE expires_at_ms <= :now ORDER BY expires_at_ms LIMIT 128",
    { now: nowMs() }
  );
  await pool.execute(
    "INSERT IGNORE INTO `tabWebsite Session Revocation` (token_digest, expires_at_ms) VALUES (:tokenDigest, :expiresAt)",
    { tokenDigest: sessionDigest(session), expiresAt: session.expiresAt }
  );
}

export async function getCustomerProfileByEmail(emailValue) {
  return (await resolveCustomerAccessByEmail(emailValue)).profile;
}

export async function getCustomerQuotesForAccount(emailValue, limit = 20, offset = 0) {
  const access = await resolveCustomerAccessByEmail(emailValue);
  const maxLimit = Math.min(Math.max(Math.trunc(Number(limit)) || 20, 1), 51);
  const params = { email: access.email, limit: maxLimit, offset: Math.max(0, Math.trunc(Number(offset)) || 0) };
  const customerClause = access.customerNames.length
    ? `OR q.party_name IN (${placeholders(access.customerNames, "customer")})`
    : "";
  Object.assign(params, namedList(access.customerNames, "customer"));

  const [rows] = await getErpPool().execute(
    `
      SELECT q.name, q.owner, q.party_name, q.transaction_date, q.valid_till, q.currency, CASE WHEN q.docstatus IN (1, 2) THEN q.grand_total END AS issued_total, q.status, q.order_type, q.creation, q.enq_det
      FROM \`tabQuotation\` q
      WHERE BINARY LOWER(IFNULL(q.website_customer_email, '')) = BINARY :email
         ${customerClause}
      ORDER BY q.creation DESC, q.name DESC
      LIMIT :limit OFFSET :offset
    `,
    params
  );

  return rows.map((row) => ({
    name: row.name,
    owner: row.owner,
    customer: row.party_name,
    transactionDate: row.transaction_date,
    validTill: row.valid_till,
    ...(row.issued_total == null ? {} : { currency: currencyCode(row.currency), grandTotal: amountOrNull(row.issued_total) }),
    status: row.status,
    orderType: row.order_type || "",
    creation: row.creation,
    marker: String(row.enq_det || "").split("\n")[0] || ""
  }));
}

export async function getCustomerOrdersByEmail(emailValue, limit = 20, offset = 0) {
  const access = await resolveCustomerAccessByEmail(emailValue);
  if (!access.email) return [];
  const maxLimit = Math.min(Math.max(Math.trunc(Number(limit)) || 20, 1), 51);
  const params = { email: access.email, limit: maxLimit, offset: Math.max(0, Math.trunc(Number(offset)) || 0) };
  const customerClause = access.customerNames.length ? `OR so.customer IN (${placeholders(access.customerNames, "customer")})` : "";
  Object.assign(params, namedList(access.customerNames, "customer"));

  const [rows] = await getErpPool().execute(
    `
      SELECT so.name, so.customer, so.customer_name, so.transaction_date, so.delivery_date, so.currency, so.grand_total, so.status,
             so.per_delivered, so.per_billed, so.creation
      FROM \`tabSales Order\` so
      JOIN \`tabCustomer\` c ON c.name = so.customer
      WHERE so.docstatus IN (1, 2)
        AND (BINARY LOWER(IFNULL(c.email_id, '')) = BINARY :email ${customerClause})
      ORDER BY so.creation DESC, so.name DESC
      LIMIT :limit OFFSET :offset
    `,
    params
  );

  return rows.map((row) => ({
    name: row.name,
    customer: row.customer_name || row.customer,
    transactionDate: row.transaction_date,
    deliveryDate: row.delivery_date,
    ...documentTotal(row),
    status: row.status,
    perDelivered: Number(row.per_delivered || 0),
    perBilled: Number(row.per_billed || 0),
    creation: row.creation
  }));
}

export async function getCustomerInvoicesByEmail(emailValue, limit = 20, offset = 0) {
  const access = await resolveCustomerAccessByEmail(emailValue);
  if (!access.email) return [];
  const maxLimit = Math.min(Math.max(Math.trunc(Number(limit)) || 20, 1), 51);
  const params = { email: access.email, limit: maxLimit, offset: Math.max(0, Math.trunc(Number(offset)) || 0) };
  const customerClause = access.customerNames.length ? `OR si.customer IN (${placeholders(access.customerNames, "customer")})` : "";
  Object.assign(params, namedList(access.customerNames, "customer"));

  const [rows] = await getErpPool().execute(
    `
      SELECT si.name, si.customer, si.customer_name, si.posting_date, si.due_date, si.currency, si.party_account_currency, si.grand_total, si.outstanding_amount,
             si.status, si.creation
      FROM \`tabSales Invoice\` si
      JOIN \`tabCustomer\` c ON c.name = si.customer
      WHERE si.docstatus IN (1, 2)
        AND (BINARY LOWER(IFNULL(c.email_id, '')) = BINARY :email ${customerClause})
      ORDER BY si.creation DESC, si.name DESC
      LIMIT :limit OFFSET :offset
    `,
    params
  );

  return rows.map((row) => ({
    name: row.name,
    customer: row.customer_name || row.customer,
    postingDate: row.posting_date,
    dueDate: row.due_date,
    ...invoiceAmounts(row),
    status: row.status,
    creation: row.creation
  }));
}

export async function getAccountQuotationDetailByEmail(emailValue, quotationName) {
  const access = await resolveCustomerAccessByEmail(emailValue);
  const name = clean(quotationName);
  if (!access.email || !name) return null;
  const params = { name, email: access.email };
  const customerClause = access.customerNames.length
    ? `OR q.party_name IN (${placeholders(access.customerNames, "customer")})`
    : "";
  Object.assign(params, namedList(access.customerNames, "customer"));

  const [rows] = await getErpPool().execute(
    `
      SELECT q.name, q.owner, q.party_name, q.transaction_date, q.valid_till, q.currency, CASE WHEN q.docstatus IN (1, 2) THEN q.grand_total END AS issued_total, q.status, q.order_type,
             q.creation, q.enq_det, q.contact_email, q.contact_mobile, q.terms, q.website_customer_email
      FROM \`tabQuotation\` q
      WHERE q.name = :name
        AND (
          BINARY LOWER(IFNULL(q.website_customer_email, '')) = BINARY :email
          ${customerClause}
        )
      LIMIT 1
    `,
    params
  );
  const row = rows[0];
  if (
    !row ||
    !isDocumentWithinCustomerAccess(
      { customer: row.party_name, websiteCustomerEmail: row.website_customer_email },
      access
    )
  ) {
    return null;
  }

  const [lineRows] = await getErpPool().execute(
    `
      SELECT item_code, item_name, description, qty, uom, stock_uom, image
             ${row.issued_total == null ? "" : ", rate, amount"}
      FROM \`tabQuotation Item\`
      WHERE parent = :name
      ORDER BY idx
    `,
    { name }
  );

  return {
    type: "quote",
    name: row.name,
    owner: row.owner,
    customer: row.party_name,
    transactionDate: row.transaction_date,
    validTill: row.valid_till,
    ...(row.issued_total == null ? {} : { currency: currencyCode(row.currency), grandTotal: amountOrNull(row.issued_total) }),
    status: row.status,
    orderType: row.order_type || "",
    creation: row.creation,
    marker: String(row.enq_det || "").split("\n")[0] || "",
    contactEmail: row.contact_email || access.email,
    contactMobile: row.contact_mobile || "",
    notes: row.enq_det || "",
    terms: row.terms || "",
    lines: lineRows.map(accountLine)
  };
}

export async function getAccountOrderDetailByEmail(emailValue, orderName) {
  const access = await resolveCustomerAccessByEmail(emailValue);
  const name = clean(orderName);
  if (!access.email || !name) return null;
  const params = { name, email: access.email };
  const customerClause = access.customerNames.length ? `OR so.customer IN (${placeholders(access.customerNames, "customer")})` : "";
  Object.assign(params, namedList(access.customerNames, "customer"));

  const [rows] = await getErpPool().execute(
    `
      SELECT so.name, so.customer, so.customer_name, so.transaction_date, so.delivery_date, so.currency, so.grand_total, so.status,
             so.delivery_status, so.billing_status, so.per_delivered, so.per_billed, so.contact_email, so.contact_phone,
             so.po_no, so.po_date, so.terms, so.creation
      FROM \`tabSales Order\` so
      JOIN \`tabCustomer\` c ON c.name = so.customer
      WHERE so.name = :name AND so.docstatus IN (1, 2)
        AND (BINARY LOWER(IFNULL(c.email_id, '')) = BINARY :email ${customerClause})
      LIMIT 1
    `,
    params
  );
  const row = rows[0];
  if (!row || !isDocumentWithinCustomerAccess({ customer: row.customer }, access)) return null;

  const [lineRows] = await getErpPool().execute(
    `
      SELECT item_code, item_name, description, qty, uom, stock_uom, rate, amount, image, delivery_date, delivered_qty, billed_amt
      FROM \`tabSales Order Item\`
      WHERE parent = :name
      ORDER BY idx
    `,
    { name }
  );

  return {
    type: "order",
    name: row.name,
    customer: row.customer_name || row.customer,
    transactionDate: row.transaction_date,
    deliveryDate: row.delivery_date,
    ...documentTotal(row),
    status: row.status,
    deliveryStatus: row.delivery_status || "",
    billingStatus: row.billing_status || "",
    perDelivered: Number(row.per_delivered || 0),
    perBilled: Number(row.per_billed || 0),
    contactEmail: row.contact_email || access.email,
    contactPhone: row.contact_phone || "",
    poNo: row.po_no || "",
    poDate: row.po_date,
    terms: row.terms || "",
    creation: row.creation,
    lines: lineRows.map(accountLine)
  };
}

export async function getAccountInvoiceDetailByEmail(emailValue, invoiceName) {
  const access = await resolveCustomerAccessByEmail(emailValue);
  const name = clean(invoiceName);
  if (!access.email || !name) return null;
  const params = { name, email: access.email };
  const customerClause = access.customerNames.length ? `OR si.customer IN (${placeholders(access.customerNames, "customer")})` : "";
  Object.assign(params, namedList(access.customerNames, "customer"));

  const [rows] = await getErpPool().execute(
    `
      SELECT si.name, si.customer, si.customer_name, si.posting_date, si.due_date, si.currency, si.party_account_currency, si.grand_total, si.outstanding_amount,
             si.status, si.contact_email, si.contact_mobile, si.po_no, si.po_date, si.terms, si.creation
      FROM \`tabSales Invoice\` si
      JOIN \`tabCustomer\` c ON c.name = si.customer
      WHERE si.name = :name AND si.docstatus IN (1, 2)
        AND (BINARY LOWER(IFNULL(c.email_id, '')) = BINARY :email ${customerClause})
      LIMIT 1
    `,
    params
  );
  const row = rows[0];
  if (!row || !isDocumentWithinCustomerAccess({ customer: row.customer }, access)) return null;

  const [lineRows] = await getErpPool().execute(
    `
      SELECT item_code, item_name, description, qty, uom, stock_uom, rate, amount
      FROM \`tabSales Invoice Item\`
      WHERE parent = :name
      ORDER BY idx
    `,
    { name }
  );

  return {
    type: "invoice",
    name: row.name,
    customer: row.customer_name || row.customer,
    postingDate: row.posting_date,
    dueDate: row.due_date,
    ...invoiceAmounts(row),
    status: row.status,
    contactEmail: row.contact_email || access.email,
    contactMobile: row.contact_mobile || "",
    poNo: row.po_no || "",
    poDate: row.po_date,
    terms: row.terms || "",
    creation: row.creation,
    lines: lineRows.map(accountLine)
  };
}

export async function linkWebsiteCustomerAccess({ customer, email }) {
  const customerName = clean(customer);
  const normalizedEmail = normalizeEmail(email);
  if (!customerName) return { ok: false, error: "customer_required" };
  if (!isValidEmail(normalizedEmail)) return { ok: false, error: "invalid_email" };

  const access = await resolveCustomerAccessByEmail(normalizedEmail);
  const customerRecord = access.customers.find((entry) => entry.name === customerName);
  if (!customerRecord) return { ok: false, error: "customer_not_found" };
  if (!isProvisionedWebsiteCustomerAccess(access, customerName)) {
    return { ok: false, error: "erp_customer_access_provisioning_required" };
  }

  return {
    ok: true,
    customer: customerRecord.name,
    customerName: customerRecord.customerName,
    email: normalizedEmail,
    contact: access.contacts[0]?.name || "",
    user: access.user?.name || "",
    role: access.user ? WEBSITE_CUSTOMER_ROLE : ""
  };
}

export async function disableWebsiteCustomerAccess(emailValue) {
  const email = normalizeEmail(emailValue);
  if (!isValidEmail(email)) return { ok: false, error: "invalid_email" };
  await ensureWebsiteCredentialTable();
  await getErpPool().execute(
    `
      UPDATE \`${WEBSITE_CREDENTIAL_TABLE}\`
      SET enabled = 0, session_version = session_version + 1, modified = :now
      WHERE BINARY LOWER(email) = BINARY :email
    `,
    { email, now: nowSql() }
  );
  return { ok: true, email };
}

export async function enableWebsiteCustomerAccess(emailValue) {
  const email = normalizeEmail(emailValue);
  if (!isValidEmail(email)) return { ok: false, error: "invalid_email" };

  await ensureWebsiteCredentialTable();
  const [credentials] = await getErpPool().execute(
    `SELECT customer FROM \`${WEBSITE_CREDENTIAL_TABLE}\` WHERE BINARY LOWER(email) = BINARY :email LIMIT 1`,
    { email }
  );
  if (!credentials[0]) return { ok: false, error: "credential_not_found" };

  const access = await resolveCustomerAccessByEmail(email);
  if (!isProvisionedWebsiteCustomerAccess(access, credentials[0].customer)) {
    return { ok: false, error: "erp_customer_access_provisioning_required" };
  }

  const now = nowSql();
  await getErpPool().execute(
    `
      UPDATE \`${WEBSITE_CREDENTIAL_TABLE}\`
      SET enabled = 1, session_version = session_version + 1, modified = :now
      WHERE BINARY LOWER(email) = BINARY :email
    `,
    { email, now }
  );
  return { ok: true, email, customer: credentials[0].customer };
}

export async function getWebsiteCustomerAccessList({ q = "", limit = 30 } = {}) {
  await ensureWebsiteCredentialTable();
  const search = `%${clean(q).toLowerCase()}%`;
  const maxLimit = Math.min(Math.max(Number(limit) || 30, 1), 100);
  const [rows] = await getErpPool().execute(
    `
      SELECT
        c.name,
        c.customer_name,
        c.email_id,
        c.customer_group,
        c.territory,
        (SELECT COUNT(*) FROM \`tabSales Order\` so WHERE so.customer = c.name AND so.docstatus IN (1, 2)) AS sales_orders,
        (SELECT COUNT(*) FROM \`tabSales Invoice\` si WHERE si.customer = c.name AND si.docstatus IN (1, 2)) AS invoices
      FROM \`tabCustomer\` c
      WHERE (:search = '%%'
         OR LOWER(c.name) LIKE :search
         OR LOWER(IFNULL(c.customer_name, '')) LIKE :search
         OR LOWER(IFNULL(c.email_id, '')) LIKE :search)
      ORDER BY c.modified DESC
      LIMIT :limit
    `,
    { search, limit: maxLimit }
  );

  const customers = [];
  for (const row of rows) {
    const [accessRows] = await getErpPool().execute(
      `
        SELECT DISTINCT
          ct.name AS contact,
          COALESCE(NULLIF(ce.email_id, ''), NULLIF(ct.email_id, ''), NULLIF(c.email_id, '')) AS email,
          u.name AS user,
          u.enabled AS user_enabled,
          u.last_login,
          credential.enabled AS credential_enabled,
          credential.session_version,
          credential.password_hash IS NOT NULL AS password_set
        FROM \`tabCustomer\` c
        LEFT JOIN \`tabDynamic Link\` dl ON dl.link_doctype = 'Customer' AND dl.link_name = c.name AND dl.parenttype = 'Contact'
        LEFT JOIN \`tabContact\` ct ON ct.name = dl.parent
        LEFT JOIN \`tabContact Email\` ce ON ce.parent = ct.name
        LEFT JOIN \`tabUser\` u ON BINARY LOWER(u.name) = BINARY LOWER(COALESCE(NULLIF(ct.user, ''), NULLIF(ce.email_id, ''), NULLIF(ct.email_id, ''), NULLIF(c.email_id, '')))
                             OR BINARY LOWER(u.email) = BINARY LOWER(COALESCE(NULLIF(ce.email_id, ''), NULLIF(ct.email_id, ''), NULLIF(c.email_id, '')))
        LEFT JOIN \`${WEBSITE_CREDENTIAL_TABLE}\` credential
          ON BINARY LOWER(credential.email) = BINARY LOWER(COALESCE(NULLIF(ce.email_id, ''), NULLIF(ct.email_id, ''), NULLIF(c.email_id, '')))
        WHERE c.name = :customer
        LIMIT 20
      `,
      { customer: row.name }
    );
    const contacts = [...new Set(accessRows.map((access) => clean(access.contact)).filter(Boolean))];
    const emails = [...new Set([row.email_id, ...accessRows.map((access) => clean(access.email))].filter(Boolean))];
    const users = [...new Set(accessRows.map((access) => clean(access.user)).filter(Boolean))];
    const websiteAccessEnabled = accessRows.some(
      (access) =>
        (!clean(access.user) || Number(access.user_enabled || 0)) &&
        Number(access.credential_enabled || 0)
    );
    const passwordSet = accessRows.some((access) => Number(access.password_set || 0));
    const sessionVersion = Math.max(0, ...accessRows.map((access) => Number(access.session_version || 0)));
    const lastLogin = accessRows.map((access) => access.last_login).filter(Boolean).sort().pop() || "";

    customers.push({
      customer: row.name,
      customerName: row.customer_name || row.name,
      email: row.email_id || "",
      group: row.customer_group || "",
      territory: row.territory || "",
      contacts,
      emails,
      users,
      websiteAccessEnabled,
      passwordSet,
      sessionVersion,
      lastLogin,
      salesOrders: Number(row.sales_orders || 0),
      invoices: Number(row.invoices || 0)
    });
  }

  return customers.sort((a, b) => Number(b.websiteAccessEnabled) - Number(a.websiteAccessEnabled));
}
