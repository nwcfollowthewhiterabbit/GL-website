import assert from "node:assert/strict";
import express from "express";
import { assembleBrowseIndex, browseIndexResponse, createBrowseSnapshot } from "../api/browse-index.mjs";

const product = (sku, uom, category) => ({ sku, uom, category, name: sku, quantity: 3, availability: "available" });
const products = [product("CUP", "Each", "Mugs"), product("CUP", "Case", "Mugs"), product("PAN", "Each", "Pans")];
const orders = { featured: [2, 1, 0], name_asc: [0, 1, 2], name_desc: [2, 0, 1] };
const allGroups = [["Kitchen", null], ["Mugs", "Kitchen"], ["Pans", "Kitchen"]].map(([name, parent]) =>
  ({ name, parent, itemCount: 3, showOnStorefront: true }));
const fixture = assembleBrowseIndex({ products, orders }, allGroups,
  [{ id: "table", label: "Tableware", itemGroups: ["Mugs", "Mugs", "missing"] }]);
assert.deepEqual(fixture.departments[0].itemGroups, ["Mugs"]);
assert.deepEqual(fixture.departmentCounts, { table: 2 });
assert.deepEqual(fixture.groupCounts, { Kitchen: 3, Mugs: 2, Pans: 1 });
assert.deepEqual(fixture.groupMembers.Kitchen, ["Mugs", "Pans"]);
assert.equal(fixture.products.length, 3);

let clock = 0;
let loads = 0;
let fail = false;
let value = fixture;
const now = () => clock;
const read = createBrowseSnapshot(async () => {
  loads++;
  if (fail) throw new Error("database_unavailable");
  return value;
}, now);
const pair = await Promise.all([read(), read()]);
assert.equal(loads, 1);
assert.equal(pair[0], pair[1]);
const app = express();
app.get("/index", browseIndexResponse(read, now));
const server = app.listen(0, "127.0.0.1");
try {
  await new Promise(resolve => server.once("listening", resolve));
  const url = "http://127.0.0.1:" + server.address().port + "/index";
  const get = etag => fetch(url, { headers: etag ? { "If-None-Match": etag } : {} });
  const first = await get();
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), fixture);
  let etag = first.headers.get("etag");
  clock = 14_000;
  const warm = await get(etag);
  assert.equal(warm.status, 304);
  assert.equal(warm.headers.get("x-catalog-max-age-ms"), "1000");
  assert.equal(await warm.text(), "");
  clock = 15_001;
  assert.equal((await get(etag)).status, 304);
  assert.equal(loads, 2);
  for (const changed of [
    { products: products.map(p => ({ ...p, quantity: 0, availability: "special_order" })) },
    { orders: { ...orders, featured: [1, 2, 0] } },
    { products: products.slice(0, 2) },
    { departments: [{ ...fixture.departments[0], itemGroups: ["Pans"] }] }
  ]) {
    clock += 15_001;
    value = { ...value, ...changed };
    const response = await get(etag);
    assert.equal(response.status, 200);
    assert.notEqual(response.headers.get("etag"), etag);
    etag = response.headers.get("etag");
  }
  fail = true;
  clock += 15_001;
  const stale = await get(etag);
  assert.equal(stale.status, 503);
  assert.equal(stale.headers.get("cache-control"), "no-store");
  const attempts = loads;
  assert.equal((await get(etag)).status, 503);
  assert.equal(loads, attempts);
  fail = false;
  clock += 3001;
  assert.equal((await get(etag)).status, 304);
} finally {
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
console.log("Catalog index counts, shared rebuilds, content validators and failure recovery passed.");
