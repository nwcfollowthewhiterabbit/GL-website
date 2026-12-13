import assert from "node:assert/strict";
import test from "node:test";
import { publishedCatalogues } from "../api/brand-catalogues.mjs";
import { cartRecommendations, validCartSkus } from "../api/cart-related.mjs";
import { websiteCatalogDownloads } from "../src/data/catalogDownloadsSeed.mjs";

test("latest enabled edition per brand, with legacy labels and display order", () => {
  const rows = websiteCatalogDownloads.map(({ title, id, sourceLabel, fileUrl }) => ({
    name: id, title, source_label: sourceLabel, file_url: fileUrl, modified: new Date("2026-01-01")
  }));
  rows.push(
    { name: "new", title: "Spring tableware", source_label: "Athena", modified: new Date("2026-11-01"), file_url: "/files/Spring 2026.PDF" },
    { name: "old", title: "Old tableware", source_label: " ATHENA ", modified: new Date("2026-02-01"), file_url: "/files/Old.pdf" }
  );
  const editions = publishedCatalogues(rows);
  assert.deepEqual(editions.map(row => row.brand), ["Green Leaf & Dream Master", "Athena", "Winco", "BioPak", "Karcher", "Front of the House"]);
  assert.equal(editions[1].title, "Spring tableware");
  assert.equal(new URL(editions[1].fileUrl).pathname, "/files/Spring%202026.PDF");
  assert.equal(editions[0].fileUrl, websiteCatalogDownloads[0].fileUrl);
});

test("invalid or private links cannot replace a valid public PDF", () => {
  const invalidUser = new URL("https://example.org/file.pdf");
  invalidUser.username = "synthetic";
  const rows = ["https://brand.example/safe.pdf?version=1", "/private/files/file.pdf",
    "https://erp.example/private/files/file.pdf", "javascript:alert(1)", "//host/file.pdf",
    "https://bad.example/offer.html", "http://bad.example/file.pdf", invalidUser.href]
    .map((file_url, modified) => ({ name: "brand", title: "Brand", file_url, modified }));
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
