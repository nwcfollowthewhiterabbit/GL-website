import { getErpPool, hasCustomField } from "./erpnext-db.mjs";
import { listDoc, readDoc } from "./erpnext-rest.mjs";
import { documentIdentity, identitySql } from "./document-access.mjs";
import { storePriceParams, skuPlaceholders } from "./selling-units.mjs";

const key = ({ sku, uom }) => JSON.stringify([sku, uom]);
const pack = n => Math.max(1, Number(n || 1));

// The verified login, never a query parameter, chooses the Customer and list.
// Self-registration alone grants neither a price list nor commercial terms.
export async function assignedList(session) {
  const identity = documentIdentity(session);
  if (!identity) return null;
  const [rows] = await getErpPool().execute(
    identitySql + `
    SELECT pl.name FROM personal
    JOIN \`tabCustomer\` c ON BINARY c.name = BINARY personal.customer
    JOIN \`tabPrice List\` pl ON pl.name = c.default_price_list
    WHERE c.disabled = 0 AND (c.customer_type = 'Company' OR pl.name = 'High Priority') AND IFNULL(c.is_internal_customer, 0) = 0
      AND pl.enabled = 1 AND pl.selling = 1 AND pl.currency = 'FJD' LIMIT 2`, identity);
  return rows.length === 1 ? rows[0].name : null;
}

export function matchRates(offers, rows) {
  const allowed = new Map(offers.map(o => [key(o), pack(o.packingUnit)]));
  return rows.filter(row => allowed.get(key(row)) === pack(row.packing)
    && Number.isFinite(Number(row.net)) && Number(row.net) > 0)
    .map(({ sku, uom, net }) => ({ sku, uom, net: Number(net) }));
}

export async function tradeRates(customer, priceList, offers) {
  const [itemMode, groupMode] = await Promise.all([
    hasCustomField("Item", "website_price_mode_override"),
    hasCustomField("Item Group", "website_price_mode")
  ]);
  const codes = [...new Set(offers.map(o => o.sku))];
  const rows = [];
  for (let start = 0; start < codes.length; start += 400) {
    const batch = codes.slice(start, start + 400);
    const [prices] = await getErpPool().execute(`
      SELECT sku, uom, MIN(price_list_rate) net, MIN(packing) packing
      FROM (
        SELECT i.name sku, COALESCE(NULLIF(ip.uom, ''), i.stock_uom) uom,
          ip.price_list_rate, GREATEST(IFNULL(ip.packing_unit,0),1) packing,
          DENSE_RANK() OVER (PARTITION BY ip.item_code, COALESCE(NULLIF(ip.uom, ''), i.stock_uom)
            ORDER BY (IFNULL(ip.customer,'') <> '') DESC, ip.valid_from DESC, ip.modified DESC) priority
        FROM \`tabItem Price\` ip
        JOIN \`tabItem\` i ON i.name = ip.item_code
        LEFT JOIN \`tabItem Group\` g ON g.name = i.item_group
        JOIN \`tabCustomer\` c ON c.name = :customer AND BINARY c.name = BINARY :customer
          AND c.disabled = 0 AND c.default_price_list = ip.price_list
        WHERE ip.item_code IN (${skuPlaceholders(batch.length)})
          AND ip.price_list = :priceList AND ip.currency = 'FJD' AND ip.selling = 1 AND ip.docstatus = 0
          AND (IFNULL(ip.customer, '') = '' OR BINARY ip.customer = BINARY :customer)
          AND IFNULL(ip.supplier, '') = '' AND IFNULL(ip.batch_no, '') = '' AND IFNULL(ip.min_qty, 0) <= 1
          AND (ip.valid_from IS NULL OR ip.valid_from <= :priceDate)
          AND (ip.valid_upto IS NULL OR ip.valid_upto >= :priceDate)
          AND COALESCE(${itemMode ? "NULLIF(i.website_price_mode_override,'')" : "NULL"},
            ${groupMode ? "NULLIF(g.website_price_mode,'')" : "NULL"}, 'Price List') = 'Price List'
      ) ranked WHERE priority = 1 GROUP BY sku, uom
      HAVING MIN(price_list_rate) = MAX(price_list_rate) AND MIN(packing) = MAX(packing)`,
    { ...storePriceParams(), customer, priceList, ...Object.fromEntries(batch.map((sku, n) => ["sku" + n, sku])) });
    rows.push(...prices);
  }
  return matchRates(offers, rows);
}

export function standardVat(template, company) {
  const [line] = template?.taxes || [];
  if (template?.company !== company || Number(template.disabled) !== 0 || Number(template.is_default) !== 1
    || template.taxes?.length !== 1 || line.charge_type !== "On Net Total" || !/^VAT\s*-/.test(line.account_head)
    || Number(line.included_in_print_rate) !== 0 || !(Number(line.rate) > 0 && Number(line.rate) <= 100)) return null;
  return Number(line.rate);
}

async function readStandardVat() {
  const company = process.env.ERP_COMPANY || "Green Leaf Ltd";
  const dt = "Sales Taxes and Charges Template";
  const rows = await listDoc(dt, { filters: [["company","=",company],["disabled","=",0],["is_default","=",1]], limit: 2 });
  return rows.length === 1 ? standardVat(await readDoc(dt, rows[0].name), company) : null;
}

export async function accountPrices(session, snapshot) {
  const list = await assignedList(session);
  if (!list) return { assigned: false, prices: [] };
  const [{ index }, vat] = await Promise.all([snapshot(), readStandardVat()]);
  if (vat === null) return { assigned: true, prices: [] };
  const prices = await tradeRates(session.customer, list, index.products);
  return { assigned: true, currency: "FJD", vat, prices };
}
