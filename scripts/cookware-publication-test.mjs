import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { getCatalogPublicationSql } from "../api/catalog-publication-rules.mjs";
import { getPublishedCatalogSkus } from "../api/catalog-service.mjs";
import { getErpPool } from "../api/erpnext-db.mjs";
import { getErpItemsBySku } from "../api/quote-service.mjs";

const codes = JSON.parse(readFileSync(new URL("../api/cookware-description-exceptions.json", import.meta.url), "utf8"));

test("decision 4B covers exactly the 120 Cookware rows missing only details", () => {
  // Sorted item codes, separated by LF, from the Cookware details sheet of the sent workbook
  // SHA-256 a2a13ffaa46c904946251cde9d72bc18c7147644f52c871b14e564bf00e48021.
  assert.equal(new Set(codes).size, 120);
  assert.equal(createHash("sha256").update(codes.toSorted().join("\n")).digest("hex"),
    "00774477aa80da3210595a455d82596931f31ab0d0254301b35bbb7505cfc49b");
});

test("catalog and quote validation share the same narrow description exception", async t => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const queries = [];
  t.mock.method(getErpPool(), "execute", async sql => {
    if (sql.includes("INFORMATION_SCHEMA.COLUMNS")) return [[{ COLUMN_NAME: "description" }]];
    if (sql.includes("tabCustom Field")) return [[]];
    queries.push(sql);
    return [[]];
  });
  const { productReady, descriptionReady } = await getCatalogPublicationSql();
  db.function("CHAR_LENGTH", text => text.length);
  db.function("REGEXP_REPLACE", (text, pattern, replacement) => text.replace(new RegExp(pattern, "g"), replacement));
  const check = db.prepare(`
    SELECT (${productReady}) AS ready, (${descriptionReady}) AS has_details
    FROM (SELECT :sku COLLATE NOCASE AS name, :category COLLATE NOCASE AS item_group,
      :title AS item_name, :description AS description, :image AS image) i
    CROSS JOIN (SELECT :sku AS item_code, 10 AS price_list_rate) price
  `);
  const eligible = (sku, overrides = {}) => check.get({
    sku, category: "Cookware", title: "Frypan", description: "", image: "/files/pan.jpg", ...overrides
  });
  for (const sku of codes) {
    const row = eligible(sku);
    assert.equal(row.ready, 1, sku);
    assert.equal(row.has_details, 0, sku);
  }
  const approved = "REW-2426430";
  for (const sku of ["AP-2400-08", "NEW-COOKWARE", approved.toLowerCase(), approved + " ", "WIN-407FRYPANNS8"]) {
    assert.equal(eligible(sku).ready, 0, sku);
  }
  for (const overrides of [
    { category: "Bowls" }, { category: "cookware" }, { category: "Cookware " },
    { title: "   " }, { image: null }, { image: "" }
  ]) assert.equal(eligible(approved, overrides).ready, 0);
  assert.equal(eligible("OTHER", { description: "Frypan with a removable handle." }).ready, 1);

  await getPublishedCatalogSkus();
  await getErpItemsBySku([approved]);
  assert.equal(queries.length, 2);
  for (const sql of queries) {
    assert.ok(sql.includes(productReady));
    assert.match(sql, /IFNULL\(i\.disabled, 0\) = 0/);
    assert.match(sql, /stock\.free_qty >= price\.conversion_factor/);
  }
});
