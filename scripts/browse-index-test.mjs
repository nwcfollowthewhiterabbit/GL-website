import assert from "node:assert/strict";
import express from "express";
import { assembleBrowseIndex, browseIndexResponse, createBrowseSnapshot } from "../api/browse-index.mjs";

const product = (sku, uom, category) => ({ sku, uom, category, name: sku, quantity: 3, availability: "available" });
const products = [product("CUP", "Each", "Mugs"), product("CUP", "Case", "Mugs"), product("PAN", "Each", "Pans"), product("BOARD", "Each", "Kitchen")];
const orders = { featured: [2, 1, 0, 3], name_asc: [3, 0, 1, 2], name_desc: [2, 0, 1, 3] };
const allGroups = [["Kitchen", null], ["Mugs", "Kitchen"], ["Pans", "Kitchen"], ["Empty", null]].map(([name, parent]) =>
  ({ name, parent, showOnStorefront: true }));
const fixture = assembleBrowseIndex({ products, orders }, allGroups,
  [{ id: "table", label: "Tableware", itemGroups: ["Mugs", "Mugs", "missing"] }]);
assert.deepEqual(fixture.departments[0].itemGroups, ["Mugs"]);
assert.deepEqual(fixture.departmentCounts, { table: 2 });
assert.deepEqual(fixture.groupCounts, { Kitchen: 4, Mugs: 2, Pans: 1 });
assert.deepEqual(fixture.groupMembers.Kitchen, ["Mugs", "Pans", "Kitchen"]);
assert.equal(fixture.products.length, 4);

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
// A first visitor can read the verified snapshot while the API refreshes it.
let tick = 0;
let alarm;
let fulfill;
let reject;
let revisions = 0;
const warm = createBrowseSnapshot(() => {
  revisions++;
  return new Promise((yes, no) => { fulfill = yes; reject = no; });
}, () => tick, { continuous: true, schedule(fn, ms) { alarm = { fn, at: tick + ms }; return alarm; } });
async function fire() {
  tick = alarm.at;
  const { fn } = alarm;
  alarm = undefined;
  fn();
  await new Promise(resolve => setImmediate(resolve));
}
warm.startWarmup();
await fire();
const firstWarm = warm();
fulfill(fixture);
const original = await firstWarm;
await fire();
assert.equal(revisions, 2);
assert.equal(await warm(), original);
reject(new Error("erp_offline"));
await new Promise(resolve => setImmediate(resolve));
assert.equal(await warm(), original);
tick = original.expiresAt;
await assert.rejects(warm(), /retry_later/);
await fire();
const recovered = warm();
fulfill({ ...fixture, products: [] });
assert.notEqual((await recovered).etag, original.etag);
console.log("Catalog index counts, shared rebuilds, prewarming, content validators and failure recovery passed.");
