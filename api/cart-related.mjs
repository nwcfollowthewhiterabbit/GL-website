import { readCatalog } from "./catalog-reads.mjs";

// Only join recommendations to the public snapshot. Both ends must still be
// published, and different selling units of one product count as one choice.
export async function cartRecommendations(skus, published, read = readCatalog) {
  const offers = new Map();
  for (const item of published) if (!offers.has(item.sku)) offers.set(item.sku, item);
  const selected = new Set(skus);
  const sources = [...selected].filter(sku => offers.has(sku));
  if (!sources.length) return [];
  const [links] = await read(
    `SELECT related_sku FROM gl_storefront_related_product
     WHERE source_sku IN (${sources.map((_, i) => ":sku" + i).join(", ")})
       AND source_sku <> related_sku
     GROUP BY related_sku ORDER BY MIN(sort_order), related_sku`,
    Object.fromEntries(sources.map((sku, i) => ["sku" + i, sku]))
  );
  const result = [];
  for (const { related_sku } of links) {
    const item = offers.get(related_sku);
    if (!item || selected.has(item.sku)) continue;
    result.push(item);
    if (result.length === 4) break;
  }
  return result;
}

export function validCartSkus(skus) {
  return Array.isArray(skus) && skus.length > 0 && skus.length <= 100 &&
    skus.every(sku => typeof sku === "string" && sku.length <= 140 && sku.trim().length > 0);
}
