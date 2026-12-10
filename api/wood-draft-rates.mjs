import { getErpPool } from "./erpnext-db.mjs";
import { skuPlaceholders, storePriceParams } from "./selling-units.mjs";

// Only for the internal draft, after woodDetails has checked the collection
// and ERP visibility. A short ordinary catalogue description says nothing
// about whether the same stock unit has a current base price.
export function woodRateSql(count) {
  return `
    SELECT sku, uom, MIN(rate) AS price, MIN(pack) AS packing_unit
    FROM (
      SELECT i.name AS sku, i.stock_uom AS uom, ip.price_list_rate AS rate,
             COALESCE(ip.packing_unit, 0) AS pack,
             DENSE_RANK() OVER (PARTITION BY i.name ORDER BY ip.valid_from DESC) AS priority
      FROM \`tabItem Price\` ip
      JOIN tabItem i ON i.name = ip.item_code
      JOIN \`tabItem Group\` g ON g.name = i.item_group
      JOIN \`tabPrice List\` pl ON pl.name = ip.price_list
      WHERE i.name IN (${skuPlaceholders(count)})
        AND ip.price_list = :priceList AND ip.currency = :currency
        AND COALESCE(NULLIF(g.website_price_list, ''), :priceList) = :priceList
        AND pl.enabled = 1 AND pl.selling = 1 AND pl.currency = :currency
        AND ip.docstatus = 0 AND ip.selling = 1
        AND COALESCE(NULLIF(ip.uom, ''), i.stock_uom) = i.stock_uom
        AND COALESCE(ip.min_qty, 0) <= 1
        AND COALESCE(ip.customer, '') = '' AND COALESCE(ip.supplier, '') = ''
        AND COALESCE(ip.batch_no, '') = ''
        AND (ip.valid_from IS NULL OR ip.valid_from <= :priceDate)
        AND (ip.valid_upto IS NULL OR ip.valid_upto >= :priceDate)
    ) applicable
    WHERE priority = 1
    GROUP BY sku, uom
    HAVING COUNT(rate) = COUNT(*) AND MIN(rate) = MAX(rate) AND MIN(rate) > 0
       AND MIN(pack) = MAX(pack) AND MIN(pack) BETWEEN 0 AND 1000`;
}

export async function woodDraftRates(products) {
  const units = new Map([...products].map(p => [p.sku, p.uom]));
  if (!units.size) return new Map();
  const params = storePriceParams();
  [...units.keys()].forEach((sku, i) => { params["sku" + i] = sku; });
  const [rows] = await getErpPool().execute(woodRateSql(units.size), params);
  return new Map(rows.filter(row => units.get(row.sku) === row.uom).map(row => [row.sku, row]));
}
