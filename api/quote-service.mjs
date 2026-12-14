import { documentIdentity, identitySql, quoteAccessSql } from "./document-access.mjs";
import { documentTotal } from "./document-money.mjs";
import { withoutEmbeddedPrices } from "./catalog-verified-content.mjs";
import crypto from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { assignedList, tradeRates } from "./trade-prices.mjs";
import { woodDraftRates } from "./wood-draft-rates.mjs";
import { normalizeWood, woodDetails, woodSelection } from "./wood-collection.mjs";
import mysql from "mysql2/promise";
import { getErpPool, getErpDbConfig } from "./erpnext-db.mjs";
import { createDoc, hasErpnextRestCredentials } from "./erpnext-rest.mjs";
import { EXCLUDED_STOREFRONT_GROUPS } from "./catalog-service.mjs";
import { getCatalogPublicationSql } from "./catalog-publication-rules.mjs";
import { erpLocalDate as quoteTransactionDate, publicSellingUnitsSql, sellingName, skuPlaceholders, storePriceParams } from "./selling-units.mjs";
import { exceedsAvailable, sellableQuantity, stockDemand, stockJoin, stockOfferSql, stockOnly, stockParams } from "./sellable-stock.mjs";
import { deliveryError } from "./fiji-delivery.mjs";
import { legacySyncRules } from "./legacy-sync-rules.mjs";
import { availableCustomFields } from "./storefront-rules.mjs";

const DEFAULTS = legacySyncRules.quote.defaults;
const customFieldCache = new Map();
const inFlightQuoteRequests = new Map();
const MAX_QUOTE_LINES = 50;
const MAX_QUOTE_QUANTITY = 1000;
const MAX_CUSTOMER_FIELD_LENGTH = 200;
const MAX_NOTES_LENGTH = 2000;

function escapeDescription(text) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function clean(value) {
  return String(value || "").trim();
}

export { quoteTransactionDate };

function quoteId() {
  return `GLQ-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function normalizeQuoteRequestId(value) {
  const normalized = clean(value).replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);
  return normalized || quoteId();
}

export function quoteMarkerFromId(value) {
  return `Green Leaf Website Quote #${normalizeQuoteRequestId(value)}`;
}

async function hasCustomField(dt, fieldname) {
  const key = `${dt}.${fieldname}`;
  if (customFieldCache.has(key)) return customFieldCache.get(key);

  const [rows] = await getErpPool().execute(
    "SELECT name FROM `tabCustom Field` WHERE dt = :dt AND fieldname = :fieldname LIMIT 1",
    { dt, fieldname }
  );
  const exists = Boolean(rows[0]);
  customFieldCache.set(key, exists);
  return exists;
}

async function hasCustomFields(dt, fieldnames) {
  const entries = await Promise.all(fieldnames.map(async (fieldname) => [fieldname, await hasCustomField(dt, fieldname)]));
  return Object.fromEntries(entries);
}

function normalizeLines(lines) {
  if (!Array.isArray(lines)) return [];
  return lines
    .slice(0, MAX_QUOTE_LINES)
    .filter((line) => line && typeof line === "object")
    .map((line) => ({
      sku: clean(line.sku || line.item_code || line.itemCode),
      uom: clean(line.uom),
      qty: Number(line.qty ?? line.quantity ?? 1),
      note: clean(line.note).slice(0, 500),
      ...(Object.hasOwn(line, "wood") ? {wood:normalizeWood(line.wood)} : {})
    }))
    .filter(
      (line) =>
        line.wood !== null && line.sku &&
        line.sku.length <= 140 &&
        line.uom.length <= 140 &&
        Number.isFinite(line.qty) &&
        line.qty > 0 &&
        line.qty <= MAX_QUOTE_QUANTITY
    );
}

export function validQuoteLines(lines) {
  if (!Array.isArray(lines) || !lines.length || lines.length > MAX_QUOTE_LINES) return false;
  if (lines.some((line) => !line || typeof line !== "object")) return false;
  const normalized = normalizeLines(lines);
  return normalized.length === lines.length && new Set(normalized.map((line) => JSON.stringify([line.sku, line.uom, line.wood]))).size === normalized.length;
}

export function bindQuoteToAccount(payload, account) {
  if (!account?.email || !account?.customer) return { error: "not_authenticated" };
  const email = clean(account.email).toLowerCase();
  const suppliedEmail = clean(payload?.customer?.email).toLowerCase();
  if (suppliedEmail && suppliedEmail !== email) return { error: "account_email_mismatch" };
  return { payload: { ...payload, customer: { ...payload?.customer, email } } };
}

export function trustedQuoteRate(item) {
  const rate = Number(item?.price);
  return Number.isFinite(rate) && rate > 0 ? rate : 0;
}

export async function getErpItemsBySku(skus) {
  if (!skus.length) return new Map();

  const placeholders = skuPlaceholders(skus.length);
  const params = Object.fromEntries(skus.map((sku, index) => [`sku${index}`, sku]));
  const excludedGroups = EXCLUDED_STOREFRONT_GROUPS.map((_, index) => `:excludedGroup${index}`).join(", ");
  EXCLUDED_STOREFRONT_GROUPS.forEach((group, index) => {
    params[`excludedGroup${index}`] = group;
  });
  Object.assign(params, storePriceParams(), stockParams());
  const [itemFields, groupFields, publication] = await Promise.all([
    availableCustomFields("Item", ["website_show_on_storefront", "website_stock_display_override"]),
    availableCustomFields("Item Group", ["website_show_on_storefront", "website_stock_display"]),
    getCatalogPublicationSql()
  ]);
  const publicationClauses = [
    "IFNULL(i.disabled, 0) = 0",
    "IFNULL(i.is_sales_item, 1) = 1",
    "IFNULL(i.has_variants, 0) = 0",
    `IFNULL(i.item_group, '') NOT IN (${excludedGroups})`,
    publication.productReady,
    stockOfferSql(itemFields, groupFields)
  ];
  if (itemFields.website_show_on_storefront) {
    publicationClauses.push("IFNULL(i.website_show_on_storefront, 1) = 1");
  }
  if (groupFields.website_show_on_storefront) {
    publicationClauses.push("IFNULL(ig.website_show_on_storefront, 1) = 1");
  }

  const [rows] = await getErpPool().execute(
    `
      SELECT
        i.name AS sku,
        i.item_name AS item_name,
        i.stock_uom, i.sales_uom, price.uom, price.conversion_factor, price.packing_unit,
        IFNULL(price.price_list_rate, 0) AS price,
        IFNULL(price.currency, :currency) AS currency,
        IFNULL(stock.free_qty, 0) AS available_quantity
      FROM \`tabItem\` i
      JOIN (${await publicSellingUnitsSql({ skuCount: skus.length })}) price ON price.item_code = i.name
      ${stockJoin({ skuCount: skus.length })}
      LEFT JOIN \`tabItem Group\` ig ON ig.name = i.item_group
      WHERE i.name IN (${placeholders})
        AND ${publicationClauses.join("\n        AND ")}
    `,
    { ...params, currency: process.env.DEFAULT_CURRENCY || "FJD" }
  );

  const items = new Map();
  for (const row of rows) {
    if (!items.has(row.sku)) items.set(row.sku, []);
    items.get(row.sku).push(row);
  }
  return items;
}

export function quoteRequestFingerprint(payload = {}) {
  const customer = payload.customer || payload;
  const binding = {
    id: normalizeQuoteRequestId(payload.id),
    customer: {
      company: clean(customer.company), contact: clean(customer.contact),
      email: clean(customer.email).toLowerCase(), phone: clean(customer.phone),
      location: clean(customer.location || payload.deliveryLocation)
    },
    lines: normalizeLines(payload.lines),
    notes: clean(payload.notes)
  };
  return crypto.createHash("sha256").update(JSON.stringify(binding)).digest("hex");
}

export function quoteLookupSql(fields) {
  const columns = ["name", "quotation_to", "party_name", "enq_det",
    fields.website_quote_id ? "website_quote_id" : "NULL AS website_quote_id",
    fields.website_customer_email ? "website_customer_email" : "NULL AS website_customer_email",
    fields.website_payload ? "website_payload" : "NULL AS website_payload"];
  // Exact first-line legacy marker, never LIKE: underscores and prefixes are literal.
  const legacy = "SUBSTRING_INDEX(enq_det, CHAR(10), 1) = :marker";
  const where = fields.website_quote_id
    ? `website_quote_id = :id OR ((website_quote_id IS NULL OR website_quote_id = '') AND ${legacy})`
    : legacy;
  return `SELECT ${columns.join(", ")} FROM \`tabQuotation\` WHERE ${where} ORDER BY creation DESC LIMIT 2`;
}

export function quoteReplayMatches(row, payload, customer) {
  if (!customer || row.quotation_to !== "Customer" || row.party_name !== customer) return false;
  try {
    const stored = JSON.parse(row.website_payload || "null");
    if (!stored || stored.id !== payload.id || !stored.customer?.email) return false;
    const email = clean(payload.customer?.email || payload.email).toLowerCase();
    if (clean(stored.customer.email).toLowerCase() !== email) return false;
    if (!email || clean(row.website_customer_email).toLowerCase() !== email) return false;
    return quoteRequestFingerprint(stored) === quoteRequestFingerprint(payload);
  } catch {
    return false;
  }
}

async function existingQuotationByMarker(marker, id, payload, account) {
  const fields = await hasCustomFields("Quotation", ["website_quote_id", "website_customer_email", "website_payload"]);
  const [rows] = await getErpPool().execute(quoteLookupSql(fields), { id, marker });
  if (!rows.length) return null;
  if (rows.length !== 1 || !quoteReplayMatches(rows[0], payload, account.customer)) return { conflict: true };
  const [owned] = await getErpPool().execute(
    `${quoteAccessSql} SELECT name FROM visible_quotes WHERE BINARY name = BINARY :name`,
    { ...documentIdentity(account), name: rows[0].name }
  );
  return owned[0] || { conflict: true };
}

export async function withQuoteRequestLock(id, operation, openConnection = null) {
  // A separate short-lived connection avoids consuming the bounded read pool
  // while the request's ERP SQL/REST work is in progress.
  const connect = openConnection || (() => {
    const { connectionLimit, waitForConnections, ...config } = getErpDbConfig();
    return mysql.createConnection(config);
  });
  const connection = await connect();
  const lockName = "glquote:" + crypto.createHash("sha256").update(id.toLowerCase()).digest("hex").slice(0, 54);
  let acquired = false;
  try {
    const [rows] = await connection.execute("SELECT GET_LOCK(?, 30) AS acquired", [lockName]);
    acquired = Number(rows[0]?.acquired) === 1;
    if (!acquired) throw new Error("quote_request_busy");
    return await operation();
  } finally {
    if (acquired) await connection.execute("SELECT RELEASE_LOCK(?)", [lockName]).catch(() => undefined);
    await connection.end();
  }
}

export function coalesceQuoteRequest(payload, operation, websiteAccount) {
  // Never let an unconfirmed request share an in-flight creation. Historical
  // receipts still match the original address fingerprint across the upgrade.
  const fingerprint = JSON.stringify([websiteAccount, quoteRequestFingerprint(payload), deliveryError(payload)]);
  const requestKey = payload.id.toLowerCase();
  const existing = inFlightQuoteRequests.get(requestKey);
  if (existing) {
    return existing.fingerprint === fingerprint ? existing.promise : Promise.resolve({
      mode: "validation_failed", error: "request_id_conflict", id: payload.id
    });
  }
  const promise = Promise.resolve().then(operation).finally(() => inFlightQuoteRequests.delete(requestKey));
  inFlightQuoteRequests.set(requestKey, { fingerprint, promise });
  return promise;
}

export function resolveSellingLines(lines, erpItems) {
  const missing = [];
  const validLines = [];
  const selected = new Set();
  const demandBySku = new Map();
  for (const line of lines) {
    const offers = erpItems.get(line.sku) || [];
    // Older requests omitted the unit. Recover only an unambiguous offer.
    const item = line.uom ? offers.find((offer) => offer.uom === line.uom)
      : offers.length === 1 ? offers[0] : null;
    if (!item || (stockOnly && sellableQuantity(item) <= 0)) {
      missing.push({ sku: line.sku, uom: line.uom, reason: offers.length ? "selling_unit_unavailable" : "item_not_found" });
      continue;
    }
    const packingUnit = Number(item.packing_unit || 0);
    if (packingUnit > 0 && line.qty % packingUnit !== 0) {
      missing.push({ sku: line.sku, uom: item.uom, reason: "invalid_pack_quantity", packingUnit });
      continue;
    }
    const key = JSON.stringify([line.sku, item.uom]);
    if (selected.has(key)) {
      missing.push({ sku: line.sku, uom: item.uom, reason: "duplicate_selling_unit" });
      continue;
    }
    selected.add(key);
    const factor = Number(item.conversion_factor);
    demandBySku.set(line.sku, (demandBySku.get(line.sku) || 0n) + stockDemand(line.qty, item.conversion_factor));
    validLines.push({
      item_code: line.sku,
      item_name: sellingName(item.item_name || line.sku, item.sales_uom, item.uom),
      qty: line.qty, rate: trustedQuoteRate(item), uom: item.uom, conversion_factor: factor,
      stock_uom: item.stock_uom,
      availableQuantity: sellableQuantity(item)
    });
  }
  for (const line of validLines) {
    const offers = erpItems.get(line.item_code);
    const stock = offers[0].available_quantity;
    line.fulfillmentStatus = line.availableQuantity <= 0 ? "special_order"
      : exceedsAvailable(demandBySku.get(line.item_code), stock) ? "low_stock" : "in_stock";
  }
  return { missing, validLines };
}

async function prepareQuoteRequest(payload, account) {
  const id = normalizeQuoteRequestId(payload.id);
  const marker = quoteMarkerFromId(id);
  const customer = payload.customer || {
    company: payload.company,
    contact: payload.contact,
    email: payload.email,
    phone: payload.phone
  };
  const normalizedCustomer = {
    company: clean(customer.company),
    contact: clean(customer.contact),
    email: clean(customer.email).toLowerCase(),
    phone: clean(customer.phone),
    location: clean(customer.location || payload.deliveryLocation)
  };
  const lines = normalizeLines(payload.lines);
  const ordinary = lines.filter(line => !line.wood);
  const erpItems = await getErpItemsBySku([...new Set(ordinary.map(line => line.sku))]);
  const { missing, validLines } = resolveSellingLines(ordinary, erpItems);
  // Re-read the current assignment and rates from ERP at submission. No price
  // or list supplied by the browser participates in this draft.
  const tradeList = validLines.length ? await assignedList(account) : null;
  const reviewRates = tradeList ? [] : validLines.filter(line => !line.rate).map(line => line.item_code);
  if (tradeList) {
    const offers = validLines.map(line => ({
      sku: line.item_code, uom: line.uom,
      packingUnit: erpItems.get(line.item_code)?.find(o => o.uom === line.uom)?.packing_unit
    }));
    const rates = await tradeRates(account.customer, tradeList, offers);
    for (const line of validLines) {
      const rate = rates.find(row => row.sku === line.item_code && row.uom === line.uom);
      if (rate) line.rate = rate.net;
      else {
        // A missing negotiated price is for sales review, never a silent
        // switch to the public list or another customer's trade tier.
        line.rate = 0;
        reviewRates.push(line.item_code);
      }
    }
  }
  const custom = lines.filter(line => line.wood);
  const products = await woodDetails(custom.map(line => line.wood.id));
  const rates = await woodDraftRates(products.values());
  for (const line of custom) {
    const product = products.get(line.wood.id);
    const specification = woodSelection(line, product);
    if (!specification) {
      missing.push({sku:line.sku, uom:line.uom, reason:"invalid_wood_selection"});
      continue;
    }
    const base = rates.get(line.sku);
    const packingUnit = Number(base?.packing_unit || 0);
    if (packingUnit > 0 && line.qty % packingUnit !== 0) {
      missing.push({sku:line.sku, uom:line.uom, reason:"invalid_pack_quantity", packingUnit});
      continue;
    }
    validLines.push({item_code:line.sku, item_name:product.name, qty:line.qty,
      uom:product.uom, stock_uom:product.uom, conversion_factor:1,
      rate:trustedQuoteRate(base), availableQuantity:0, fulfillmentStatus:"special_order", specification});
  }

  const fulfillment = {
    mode: validLines.some((line) => line.fulfillmentStatus === "special_order")
      ? "special_order"
      : validLines.some((line) => line.fulfillmentStatus === "low_stock")
        ? "low_stock"
        : "in_stock",
    requiresSalesConfirmation: true,
    onlinePaymentEnabled: false
  };

  const duplicate = await existingQuotationByMarker(marker, id, { ...payload, id }, account);
  const duplicateQuotation = duplicate?.name || null;
  const requestConflict = Boolean(duplicate?.conflict);
  const erpCustomer = { name: account.customer, created: false };

  const notes = [
    marker,
    normalizedCustomer.company ? `Company: ${normalizedCustomer.company}` : "",
    normalizedCustomer.contact ? `Contact: ${normalizedCustomer.contact}` : "",
    normalizedCustomer.email ? `Email: ${normalizedCustomer.email}` : "",
    normalizedCustomer.phone ? `Phone: ${normalizedCustomer.phone}` : "",
    normalizedCustomer.location ? `Delivery location: ${normalizedCustomer.location}` : "",
    "Customer confirmed delivery or collection in Fiji. Sales must verify the location and contact details.",
    `Website quotation request: ${fulfillment.mode}`,
    "Sales review required. No online payment or confirmed Sales Order is created by this request.",
    reviewRates.length ? "No matching selling price. Zero is a placeholder. Set a selling price before issue for " + reviewRates.join(", ") : "",
    "Sales will confirm availability, VAT, delivery and the final quotation with the customer.",
    ...validLines.filter(line => line.specification).map(line => line.item_code + " × " + line.qty + " " + line.uom + " — " + line.specification +
      (line.rate > 0 ? " Check the ERP base rate and any extras." : " Set a selling price before issue. Zero is a placeholder.")),
    clean(payload.notes) ? `Notes: ${clean(payload.notes)}` : "",
    missing.length ? `Missing SKU lines: ${missing.map((line) => line.sku).join(", ")}` : ""
  ].filter(Boolean);

  const quotationDoc = {
    doctype: "Quotation",
    quotation_to: "Customer",
    party_name: erpCustomer.name,
    company: process.env.ERP_COMPANY || DEFAULTS.company,
    transaction_date: quoteTransactionDate(),
    currency: process.env.DEFAULT_CURRENCY || "FJD",
    selling_price_list: tradeList || storePriceParams().priceList,
    order_type: "Sales",
    ignore_pricing_rule: 1,
    items: validLines.map((line) => ({
      item_code: line.item_code,
      item_name: line.item_name,
      uom: line.uom,
      stock_uom: line.stock_uom,
      conversion_factor: line.conversion_factor,
      qty: line.qty,
      ...(line.specification ? {description:escapeDescription(line.item_name + " — " + line.specification)} : {}),
      price_list_rate: line.rate,
      rate: line.rate
    })),
    enq_det: notes.join("\n")
  };

  const quotationFields = await hasCustomFields("Quotation", [
    "website_quote_id",
    "website_source",
    "website_customer_email",
    "website_payload"
  ]);

  if (!Object.values(quotationFields).every(Boolean)) throw new Error("website_quote_ownership_fields_missing");
  quotationDoc.website_quote_id = id;
  quotationDoc.website_source = "greenleaf-storefront";
  quotationDoc.website_customer_email = normalizedCustomer.email;
  quotationDoc.website_payload = JSON.stringify({
    id,
    marker,
    websiteAccount: account.websiteAccount,
    deliveryCountry: "FJ",
    customer: normalizedCustomer,
    lines,
    fulfillment,
    missing,
    notes: clean(payload.notes)
  });

  return {
    id,
    marker,
    customer: normalizedCustomer,
    erpCustomer,
    validLines,
    fulfillment,
    missing,
    duplicateQuotation,
    requestConflict,
    quotationDoc,
    canCreate: hasErpnextRestCredentials() && validLines.length > 0 && !missing.length && !duplicateQuotation && !requestConflict
  };
}

export function publicQuoteReceipt({ id, missing, validLines, fulfillment }) {
  return {
    id, missing, fulfillment,
    validLines: validLines.map(({ item_code, item_name, qty, uom, stock_uom, conversion_factor, availableQuantity, fulfillmentStatus }) => ({
      item_code, item_name: withoutEmbeddedPrices(item_name || item_code) || item_code,
      qty, uom, stock_uom, conversion_factor, availableQuantity, fulfillmentStatus
    }))
  };
}

async function createQuoteRequestOnce(payload = {}, account = null) {
  const customer = payload.customer || {};
  const requiredCustomerFields = ["company", "contact", "email", "phone", "location"].filter((field) => !clean(customer[field]));
  if (requiredCustomerFields.length) {
    return {
      mode: "validation_failed",
      error: "customer_details_required",
      missingCustomerFields: requiredCustomerFields
    };
  }
  const invalidCustomerFields = ["company", "contact", "email", "phone", "location"].filter(
    (field) => clean(customer[field]).length > MAX_CUSTOMER_FIELD_LENGTH
  );
  if (
    invalidCustomerFields.length ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean(customer.email)) ||
    !validQuoteLines(payload.lines) ||
    clean(payload.notes).length > MAX_NOTES_LENGTH
  ) {
    return { mode: "validation_failed", error: "invalid_quote_payload" };
  }

  const prepared = await prepareQuoteRequest(payload, account);

  if (prepared.requestConflict) {
    return { mode: "validation_failed", error: "request_id_conflict", id: prepared.id };
  }

  const receipt = publicQuoteReceipt(prepared);
  if (prepared.duplicateQuotation) {
    return { ...receipt, mode: "idempotent", quotation: prepared.duplicateQuotation };
  }

  // Return an existing, owned receipt above even if the old form lacked a
  // destination declaration. No new request may pass without a Fiji destination.
  const destinationError = deliveryError(payload);
  if (destinationError) return { mode: "validation_failed", error: destinationError };
  if (!prepared.validLines.length || prepared.missing.length) {
    return {
      mode: "validation_failed",
      id: prepared.id,
      error: prepared.missing.some(line => line.reason === "invalid_wood_selection") ? "invalid_wood_selection" : prepared.missing.some((line) => line.reason === "invalid_pack_quantity") ? "invalid_pack_quantity" : "no_valid_erpnext_items",
      missing: prepared.missing
    };
  }

  if (!hasErpnextRestCredentials()) {
    return {
      ...receipt,
      mode: "validated_dry_run",
      marker: prepared.marker,
      customer: prepared.customer,
      erpCustomer: prepared.erpCustomer,
      nextAction: "configure_erpnext_rest_credentials"
    };
  }

  const quotation = await createDoc("Quotation", prepared.quotationDoc);
  return {
    ...receipt,
    mode: "created",
    quotation: { name: quotation.name, transaction_date: quotation.transaction_date, status: quotation.status }
  };
}

export async function retryQuotationDeadlock(attempt) {
  for (let retries = 0; ; retries++) {
    try {
      return await attempt();
    } catch (error) {
      if (error?.erpHttpStatus !== 500 || error.erpExceptionType !== "QueryDeadlockError" || retries >= 2) throw error;
      await delay(50 * 2 ** retries + crypto.randomInt(50));
    }
  }
}

export async function createQuoteRequest(payload = {}, account = null) {
  const bound = bindQuoteToAccount(payload, account);
  if (bound.error) return { mode: "validation_failed", error: bound.error };
  const identity = documentIdentity(account);
  if (!identity) return { mode: "validation_failed", error: "not_authenticated" };
  const [[websiteAccount]] = await getErpPool().execute(
    `${identitySql} SELECT credential_id AS id, customer, CAST(registered AS CHAR) AS registered FROM personal`, identity
  );
  if (!websiteAccount) return { mode: "validation_failed", error: "customer_access_unavailable" };
  account = { ...identity, websiteAccount };
  payload = bound.payload;
  const requestPayload = structuredClone({ ...payload, id: normalizeQuoteRequestId(payload.id) });
  // Recheck the owned ERP receipt on every attempt while holding the same request lock.
  const attempt = () => createQuoteRequestOnce(requestPayload, account);
  return coalesceQuoteRequest(requestPayload, () =>
    withQuoteRequestLock(requestPayload.id, () => retryQuotationDeadlock(attempt)), websiteAccount
  );
}

export async function getRecentWebsiteQuotes(limit = 12) {
  const [rows] = await getErpPool().execute(
    `
      SELECT name, owner, party_name, transaction_date, currency, grand_total, status, creation, enq_det
      FROM \`tabQuotation\`
      WHERE enq_det LIKE '%Green Leaf Website Quote #%'
      ORDER BY creation DESC
      LIMIT :limit
    `,
    { limit: Math.min(Math.max(Number(limit) || 12, 1), 50) }
  );

  return rows.map((row) => ({
    name: row.name,
    owner: row.owner,
    customer: row.party_name,
    transactionDate: row.transaction_date,
    ...documentTotal(row),
    status: row.status,
    creation: row.creation,
    marker: String(row.enq_det || "").split("\n")[0] || ""
  }));
}
