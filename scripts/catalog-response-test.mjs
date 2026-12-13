import { catalogProductImage } from "../api/catalog-product-media.mjs";
import { withoutEmbeddedPrices } from "../api/catalog-verified-content.mjs";
import { getAccountQuotationDetail } from "../api/account-service.mjs";
import assert from "node:assert/strict";
import { isPublishedProductImage, getCatalogProducts, getRelatedCatalogProducts, getVisibleItemReference, getCatalogFacetInfo, getPublishedCatalogSkus } from "../api/catalog-service.mjs";
import { hasCustomField, getErpPool } from "../api/erpnext-db.mjs";
import { normalizeCategoryRule } from "../api/storefront-rules.mjs";

const archiveSku = "WIN-WB-29S";
const archiveTitle = "Pipe Style Wine Bucket Stand For Wb-4 & Wb-4hv - 1/Case";
const archivePath = "/image/sites/default/files/products_images/556929102ce0ad8838f7d57b9a99e9c9.jpg";
const archiveUrl = "https://greenleafpacific.com" + archivePath;
assert.equal(catalogProductImage(archiveSku, archiveTitle, archiveUrl), archivePath);
assert.equal(catalogProductImage("OTHER", archiveTitle, archiveUrl), null);
assert.equal(catalogProductImage(archiveSku, "Replaced product", archiveUrl), null);
assert.equal(catalogProductImage(archiveSku, archiveTitle, archiveUrl + "?changed"), null);
assert.equal(catalogProductImage(archiveSku, archiveTitle, "/files/new-public.jpg"), "/files/new-public.jpg");
assert.equal(catalogProductImage("UNKNOWN", "Product", "/private/files/fixture.jpg"), null);
assert.equal(catalogProductImage(archiveSku, archiveTitle, null), null);

const frameSku = "ART‐MPF1";
const frameTitle = "1360*760*25 mm Picture mahogany frame";
const wrongFrameUrl = "https://everwhiteboards.com/wp-content/uploads/2016/06/Narrow_Mahogany.png";
assert.equal(catalogProductImage(frameSku, frameTitle, wrongFrameUrl), null);
assert.equal(catalogProductImage(frameSku, frameTitle, "/files/correct-frame.jpg"), "/files/correct-frame.jpg");
assert.equal(catalogProductImage("ANOTHER", frameTitle, wrongFrameUrl), wrongFrameUrl);

const pool = getErpPool();
const row = {
  sku: "SAMPLE", name: "Sample cups - $137.25", brand: "Tiger Hotel", offer_count: 1, category: "Cups", uom: "50/Case",
  price: 137.25, currency: "FJD", price_mode_override: "Price List", packing_unit: 2,
  available_quantity: "27.000000000", conversion_factor: "2.000000000", availability: "available",
  description: "<p>Foam - $450</p><p>10cm US$1,200.20 cushion, 180*94*83-$5000</p><p>5mm glass -FJD&nbsp;20.50</p><p>Metal 29.99 FJD, 20 USD frame</p>"
};
const lookups = [];
let metadata = 0;
pool.execute = async (sql, params) => {
  if (params?.fieldname === "retry" && !metadata++) throw new Error("temporary");
  if (sql.includes("SUM(i.offer_count)")) {
    assert.match(sql, /stock.free_qty >= price.conversion_factor/);
    return [[{ name: "Cups", item_count: 1 }]];
  }
  if (sql.includes("SELECT DISTINCT i.name")) {
    assert.match(sql, /stock.free_qty >= price.conversion_factor/);
    assert.match(sql, /tabItem Price/);
    return [[{ name: row.sku }]];
  }
  if (sql.includes("FROM `tabCustom Field`")) return [[{ name: params.fieldname }]];
  if (sql.includes("INFORMATION_SCHEMA.COLUMNS")) return [[{ COLUMN_NAME: "description" }]];
  if (params.tableName === "gl_storefront_related_product") return [[{ TABLE_NAME: params.tableName }]];
  if (sql.includes("FROM gl_storefront_related_product")) {
    assert.match(sql, /source_sku = :sku AND related_sku <> source_sku/);
    assert.match(sql, /GROUP BY related_sku\s+ORDER BY MIN\(sort_order\), related_sku/);
    return [params.sku === "SET-FORK" ? [
      { related_sku: "UNPUBLISHED" }, { related_sku: "SET-SPOON" }, { related_sku: "SET-KNIFE" }
    ] : []];
  }
  if (sql.includes("AS offer_count")) {
    if (params?.exactSku === "UNPUBLISHED") return [[]];
    if (params?.exactSku?.startsWith("SET-")) return [[{ ...row, sku: params.exactSku, offer_count: 2 }]];
    lookups.push({ sql, params });
    return [[row]];
  }
  if (sql.includes("AS price_mode")) return [[{
    sku: "FUR-AT-K1556-1", name: "5-Roller Hotdog Grill - 1/Case", stock_uom: "Case", price_mode: "Price List"
  }]];
  if (sql.includes("SELECT uom FROM")) return [[{ uom: "Each", price_list_rate: 137.25, currency: "FJD" }]];
  if (sql.includes("SELECT name AS sku FROM tabItem")) {
    return [params.path.includes("shared") ? Array(5).fill({ sku: row.sku }) : [{ sku: row.sku }]];
  }
  if (params.exactSku && sql.includes("AS website_sort_order")) {
    return [[{ ...row, image: "/files/public.jpg" }]];
  }
  if (params.imagePath) {
    assert.match(sql, /BINARY :imagePath/);
    return [[{ ...row, image: "/files/shared.jpg" }]];
  }
  if (sql.includes("FROM visible_quotes d")) return [[{
    name: params.name, issued_total: params.name === "ISSUED" ? 137.25 : null,
    line_id: "LINE", item_code: row.sku, item_name: row.name, description: row.description, qty: 1, uom: "Each",
    rate: 137.25, amount: 137.25
  }]];
  throw new Error("Unexpected catalog lookup");
};
try {
  assert.equal(await getRelatedCatalogProducts("UNPUBLISHED"), null);
  assert.deepEqual(await getRelatedCatalogProducts("SET-EMPTY"), []);
  assert.deepEqual((await getRelatedCatalogProducts("SET-FORK", 1)).map(item => item.sku), ["SET-SPOON"]);
  assert.deepEqual((await getRelatedCatalogProducts("SET-FORK")).map(item => item.sku), ["SET-SPOON", "SET-KNIFE"]);
  await assert.rejects(hasCustomField("Item", "retry"), /temporary/);
  assert.deepEqual(await Promise.all([hasCustomField("Item", "retry"), hasCustomField("Item", "retry")]), [true, true]);
  assert.equal(metadata, 2);
  assert.deepEqual((await getCatalogFacetInfo()).topGroups, [{ item_group: "Cups", item_count: 1 }]);
  assert.deepEqual(await getPublishedCatalogSkus(), [row.sku]);
  const standard = await getCatalogProducts({ q: "tiger" });
  const obsolete = await getCatalogProducts({ q: "tiger", sort: "price_desc", minPrice: 150, maxPrice: 160 });
  assert.deepEqual(lookups[0], lookups[1]);
  assert.deepEqual(standard, obsolete);
  assert.equal(standard.total, 1);
  assert.equal(standard.products[0].brand, "Tiger Hotel");
  assert.match(lookups[0].sql, /i\.brand,/);
  assert.match(lookups[0].sql, /OR item\.brand LIKE :q/);
  assert.equal(lookups[0].params.q, "%tiger%");
  assert.match(lookups[0].sql, /b\.reserved_stock/);
  assert.ok(lookups[0].params.stockCompany);
  const results = await Promise.all(Array.from({ length: 7 }, () => getCatalogProducts({ q: "parallel" })));
  assert.equal(lookups.length, 3);
  for (const result of results) assert.deepEqual(result, standard);
  const allProducts = await getCatalogProducts({ pageSize: 12 });
  const popularSql = lookups.at(-1).sql;
  assert.doesNotMatch(popularSql, /item\.brand LIKE/);
  assert.match(popularSql, /LEFT JOIN gl_storefront_purchase_frequency_90d frequency ON frequency.item_code = i.name/);
  assert.match(popularSql, /ORDER BY COALESCE\(frequency.purchase_count, 0\) DESC,[^\n]+i.name,[^\n]+price.uom\s+LIMIT :limit OFFSET :offset/);
  assert.doesNotMatch(popularSql, /tabSales Invoice/);
  assert.doesNotMatch(JSON.stringify(allProducts), /purchase_count|purchaseCount/);
  const cachedQueries = lookups.length;
  assert.deepEqual(await getCatalogProducts({ pageSize: 12, sort: "popular" }), allProducts);
  assert.equal(lookups.length, cachedQueries);
  await getCatalogProducts({ page: 2, pageSize: 12 });
  assert.equal(lookups.at(-1).sql, popularSql);
  assert.equal(lookups.at(-1).params.offset, 12);
  for (const options of [{ sort: "featured" }, { sort: "name_desc" }, { q: "sample" }, { categories: "Cups" }]) {
    await getCatalogProducts(options);
    assert.doesNotMatch(lookups.at(-1).sql, /gl_storefront_purchase_frequency/);
  }
  const engraving = "<p>Local Fijian timber</p><p>Additional 20 FJD/board for logo engraving</p>";
  assert.equal(withoutEmbeddedPrices(engraving, "ART-SB2050RT"),
    "<p>Local Fijian timber</p><p>Logo engraving is available at an additional charge per board.</p>");
  assert.equal(withoutEmbeddedPrices("Additional/board for logo engraving", "ART-SB2050RT"), "Additional/board for logo engraving");
  assert.equal(standard.products[0].description, "<p>Foam</p><p>10cm cushion, 180*94*83</p><p>5mm glass</p><p>Metal, frame</p>");
  assert.deepEqual(
    [standard.products[0].uom, standard.products[0].packingUnit, standard.products[0].quantity],
    ["50/Case", 2, 12]
  );
  const category = normalizeCategoryRule({
    name: "Cups", item_count: 1, website_price_mode: "Quote Only",
    website_price_list: "Private", website_show_products_without_price: 1
  });
  const enquiry = await getVisibleItemReference("FUR-AT-K1556-1", { withDetails: true });
  assert.equal(enquiry, null);
  assert.equal(await isPublishedProductImage("public.jpg"), true);
  assert.equal(await isPublishedProductImage("shared.jpg"), true);
  for (const path of ["private.jpg", "PUBLIC.jpg", "invoice.pdf", "x.svg", "../private.jpg", "%2fprivate.jpg"]) {
    assert.equal(await isPublishedProductImage(path), false);
  }
  const account = { email: "fixture@example.test", customer: "ACME" };
  const draft = await getAccountQuotationDetail(account, "DRAFT");
  const issued = await getAccountQuotationDetail(account, "ISSUED");
  assert.equal(draft.lines[0].itemName, "Sample cups");
  assert.equal(draft.lines[0].description, standard.products[0].description);
  assert.equal(issued.lines[0].itemName, row.name);
  assert.equal(issued.lines[0].description, row.description);
  assert.equal(issued.lines[0].rate, 137.25);
  const publicData = JSON.stringify({ standard, category, enquiry, draft });
  assert.doesNotMatch(publicData, /"(?:price|priceMode|priceList|currency|amount|rate|showProductsWithoutPrice)"\s*:/i);
  assert.doesNotMatch(publicData, /137\.25|FJD|Private/);
} finally {
  await pool.end();
}
