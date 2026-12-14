import assert from "node:assert/strict";
import test from "node:test";
import { publishedCatalogues } from "../api/brand-catalogues.mjs";
import { cartRecommendations, validCartSkus } from "../api/cart-related.mjs";
import { websiteCatalogDownloads } from "../src/data/catalogDownloadsSeed.mjs";

test("unstructured older catalogues still have useful brand names", () => {
  const rows = websiteCatalogDownloads.map(({ title, id, sourceLabel, fileUrl }) => ({
    name: id, title, source_label: sourceLabel, file_url: fileUrl
  }));
  const editions = publishedCatalogues(rows);
  assert.deepEqual(editions.map(row => row.brand), ["Green Leaf & Dream Master", "Athena", "Winco", "BioPak", "Karcher", "Front of the House"]);
  assert.ok(editions.every(row => row.category === "General" && row.isPdf));
  assert.equal(editions[0].fileUrl, websiteCatalogDownloads[0].fileUrl);
});

test("ERP controls titles, labels and order, including repeated brands, category links and multi-part catalogues", () => {
  const rows = [
    ["Luzerne — Catalogue 4 & 2026 Capsule", "Category: Crockery | Brand: Luzerne", "View catalogues", "https://example.org/luzerne/"],
    ["Reward — Crockery", "Category: Crockery | Brand: Reward", "Visit website", "https://example.org/"],
    ["Reward — Equipment", "Category: Equipment | Brand: Reward", "View catalogues", "https://example.org/"],
    ["Brighthome Part 1", "Category: Furniture | Brand: Brighthome", "Download", "/files/Furniture 1.PDF"],
    ["Brighthome Part 2", "Category: Furniture | Brand: Brighthome", "Download", "https://example.org/part2.pdf?edition=4"],
    ["Brochure", "Category: Furniture | Brand: Brighthome", "Download", "https://example.org/flipbook"]
  ].map(([title, description, source_label, file_url], i) => ({ name: String(i), title, description, source_label, file_url }));
  const result = publishedCatalogues(rows);
  assert.deepEqual(result.map(row => row.title), rows.map(row => row.title));
  assert.deepEqual(result.map(row => row.sourceLabel), rows.map(row => row.source_label));
  assert.deepEqual(result.map(row => row.brand), ["Luzerne", "Reward", "Reward", "Brighthome", "Brighthome", "Brighthome"]);
  assert.deepEqual(result.map(row => row.category), ["Crockery", "Crockery", "Equipment", "Furniture", "Furniture", "Furniture"]);
  assert.deepEqual(result.map(row => row.isPdf), [false, false, false, true, true, false]);
  assert.equal(new URL(result[3].fileUrl).pathname, "/files/Furniture%201.PDF");
});

test("invalid or private links are omitted", () => {
  const invalidUser = new URL("https://example.org/file.pdf");
  invalidUser.username = "synthetic";
  const rows = ["https://brand.example/safe.pdf?version=1", "/private/files/file.pdf",
    "https://erp.example/private/files/file.pdf", "javascript:alert(1)", "//host/file.pdf",
    "https://bad.example/pri%76ate/offer.html", "http://bad.example/file.pdf", invalidUser.href]
    .map(file_url => ({ name: "brand", title: "Brand", file_url }));
  assert.deepEqual(publishedCatalogues(rows).map(r => r.fileUrl), [rows[0].file_url]);
});

test("mixed cart uses just the published sources, omits existing SKUs and selects one unit of each public complement", async () => {
  const published = ["A", "A", "B", "C", "D", "E", "F", "G", "H"].map((sku, i) => ({ sku, uom: i ? "Case" : "Each" }));
  const query = async (_sql, params) => {
    assert.deepEqual(Object.values(params), ["B", "C"]);
    return [["MISSING", "C", "A", "B", "E", "F", "H", "G"].map(related_sku => ({ related_sku }))];
  };
  assert.deepEqual(await cartRecommendations(["B", "C", "B", "REMOVED"], published, query),
    [published[0], published[5], published[6], published[8]]);
  assert.deepEqual(await cartRecommendations(["REMOVED"], published, () => assert.fail("Unpublished source queried")), []);
  assert.ok(validCartSkus(["A", "B"]));
  for (const invalid of [null, [], [" "], [{}], ["A".repeat(141)], Array(101).fill("A")]) assert.equal(validCartSkus(invalid), false);
});
