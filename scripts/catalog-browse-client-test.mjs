import assert from "node:assert/strict";
import test from "node:test";
import { loadCatalogBrowseIndex, selectCatalogPage } from "../src/lib/catalogBrowse.ts";

const products = [
  { sku: "A", category: "Plates", uom: "Each", stockDisplay: "status" },
  { sku: "B", category: "Mugs", uom: "Each", stockDisplay: "status" },
  { sku: "A", category: "Plates", uom: "Box", stockDisplay: "status", stockDisplayOverride: "quantity" }
];
const snapshot = {
  version: 1, products, departments: [], orders: { featured: [1, 0, 2], name_asc: [0, 2, 1], name_desc: [1, 0, 2] },
  groups: [{ name: "Tableware", stockDisplay: "contact" }], groupMembers: { Tableware: ["Plates", "Mugs"] },
  groupCounts: { Tableware: 3 }, departmentCounts: {}
};

test("Department membership, group descendants, selling units, sorting and paging match the public list", () => {
  const list = query => selectCatalogPage(snapshot, "/api/catalog/products?" + query);
  assert.deepEqual(list("categories=Plates,Plates&sort=popular").products, [products[0], products[2]]);
  const page = list("category=Tableware&sort=name_asc&page=2&pageSize=1");
  assert.equal(page.total, 3);
  assert.equal(page.products[0].uom, "Box");
  assert.equal(page.products[0].stockDisplay, "quantity");
  assert.equal(list("category=Tableware&sort=name_desc").products[0].stockDisplay, "contact");
  assert.equal(list("categories=Missing").total, 0);
  assert.equal(list("category=toString").total, 0);
  assert.deepEqual(list("sort=popular&page=2&pageSize=4").products, []);
  assert.equal(list("q=A"), null);
});

test("Coalesce initial reads, reuse valid data, keep identity on 304 and replace changed revisions", async t => {
  let revision = 1;
  let calls = 0;
  let ttl = 0;
  t.mock.method(globalThis, "fetch", async (_path, options) => {
    calls++;
    const etag = 'W/"v' + revision + '"';
    const headers = { ETag: etag, "X-Catalog-Max-Age-Ms": String(ttl) };
    return options.headers["If-None-Match"] === etag ? new Response(null, { status: 304, headers })
      : Response.json({ ...snapshot, products: products.slice(revision - 1) }, { headers });
  });
  const [first, duplicate] = await Promise.all([loadCatalogBrowseIndex(), loadCatalogBrowseIndex()]);
  assert.equal(calls, 1);
  assert.strictEqual(first.index, duplicate.index);
  assert.strictEqual((await loadCatalogBrowseIndex()).index, first.index);
  revision = 2;
  ttl = 15_000;
  const next = await loadCatalogBrowseIndex();
  assert.notStrictEqual(next.index, first.index);
  assert.equal(next.index.products.length, 2);
  assert.strictEqual((await loadCatalogBrowseIndex()).index, next.index);
  assert.equal(calls, 3);
});
