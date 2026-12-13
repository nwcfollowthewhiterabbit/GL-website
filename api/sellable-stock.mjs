import { legacySyncRules } from "./legacy-sync-rules.mjs";
import { skuPlaceholders } from "./selling-units.mjs";

export const { includedWarehouses, excludedWarehouses } = legacySyncRules.catalog.defaults;
export const stockOnly = includedWarehouses.length > 0;
const warehouses = stockOnly ? includedWarehouses : excludedWarehouses;

export function stockParams() {
  return {
    stockCompany: legacySyncRules.quote.defaults.company,
    ...Object.fromEntries(warehouses.map((name, i) => [`stockWarehouse${i}`, name]))
  };
}

// One order line must be fillable at one warehouse. Bin is unique per item and
// warehouse. reserved_stock includes open holds across channels. reserved_qty
// is planning demand and can overlap those holds.
export function stockJoin({ exactSku = false, skuCount = 0 } = {}) {
  const names = warehouses.map((_, i) => `:stockWarehouse${i}`).join(", ");
  const eligible = stockOnly ? `w.name IN (${names})`
    : `w.name NOT IN (${names}) AND LOWER(w.name) NOT LIKE '%showroom%'`;
  return `LEFT JOIN (
    SELECT b.item_code,
           MAX(GREATEST(IFNULL(b.actual_qty, 0) - GREATEST(IFNULL(b.reserved_stock, 0), 0), 0)) AS free_qty
    FROM \`tabBin\` b
    JOIN \`tabWarehouse\` w ON w.name = b.warehouse
    WHERE w.company = :stockCompany
      AND IFNULL(w.disabled, 0) = 0 AND IFNULL(w.is_group, 0) = 0
      AND IFNULL(w.is_rejected_warehouse, 0) = 0
      AND ${eligible}
      ${exactSku ? "AND b.item_code = :exactSku" : ""}
      ${skuCount ? `AND b.item_code IN (${skuPlaceholders(skuCount)})` : ""}
    GROUP BY b.item_code
  ) stock ON stock.item_code = i.name`;
}

// Apply before ranking, paging and counting. One complete pack must be
// available at one eligible warehouse, even for exact URLs and saved carts.
export function stockOfferSql(itemFields, groupFields) {
  if (!stockOnly) return "1 = 1";
  const item = itemFields.website_stock_display_override ? "NULLIF(i.website_stock_display_override, '')" : "NULL";
  const group = groupFields.website_stock_display ? "ig.website_stock_display" : "NULL";
  return `stock.free_qty >= price.conversion_factor * GREATEST(1, price.packing_unit)
    AND COALESCE(${item}, ${group}, 'Availability') <> 'Special Order'`;
}

// ERP quantities and conversion factors have nine decimal places. Work in
// scaled integers so 0.3 stock covers three 0.1 units exactly in both paths.
const scale = 1_000_000_000n;
function scaled(value) {
  const decimal = typeof value === "number" ? value.toFixed(9) : String(value);
  const [whole, fraction = ""] = decimal.split(".");
  if (!/^\d+(\.\d{1,9})?$/.test(decimal)) throw new Error("invalid_stock_decimal");
  return BigInt(whole + fraction.padEnd(9, "0"));
}

export function stockDemand(qty, conversion) {
  return scaled(qty) * scaled(conversion);
}

export function exceedsAvailable(demand, available) {
  return demand > scaled(available) * scale;
}

export function sellableQuantity({ available_quantity, conversion_factor, packing_unit }) {
  const step = Math.max(1, Number(packing_unit || 0));
  const packs = (scaled(available_quantity) * scale) / stockDemand(step, conversion_factor);
  return Number(packs) * step;
}
