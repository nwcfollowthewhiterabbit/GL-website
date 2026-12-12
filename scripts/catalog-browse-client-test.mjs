import assert from "node:assert/strict";
import test from "node:test";
import { loadCatalogBrowseIndex, selectCatalogPage, selectCatalogSuggestions } from "../src/lib/catalogBrowse.ts";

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
  assert.deepEqual(list("q=missing").products, []);
});

const searchOffers = [
  { sku: "TRAY", name: "Buffet tray", category: "Plates", description: "Pairs with STEAM-7 and 200 &times; 100 mm" },
  { sku: "STEAM-71", name: "Compact steam cleaner", category: "Tools" },
  { sku: "STEAM-7", name: "Professional Cleaner", brand: "Tiger Hotel", category: "Tools", uom: "Box" },
  { sku: "STEAM-7", name: "Professional Cleaner", brand: "Tiger Hotel", category: "Tools", uom: "Each" },
  { sku: "ALT", name: "Steam-7", category: "Tools" }
].map(product => ({ uom: "Each", ...product }));
const searchIndex = {
  ...snapshot, products: searchOffers, orders: {
    featured: [0, 1, 2, 3, 4], name_asc: [0, 1, 2, 3, 4], name_desc: [4, 2, 3, 1, 0]
  },
  groups: [{ name: "Tools", stockDisplay: "status" }, { name: "Plates" }],
  departments: [{ id: "cleaning", label: "Cleaning tools", itemGroups: ["Tools"] }],
  groupMembers: { Tools: ["Tools"], Plates: ["Plates"] }, groupCounts: { Tools: 4, Plates: 1 }, departmentCounts: { cleaning: 4 }
};
const searchPath = params => "/api/catalog/products?" + new URLSearchParams(params);
const searchPage = params => selectCatalogPage(searchIndex, searchPath(params));
const suggestions = params => selectCatalogSuggestions(searchIndex, searchPath(params));

test("Search ranks exact offers, preserves their units, and filters and pages before rendering", () => {
  const params = { q: "  sTeAm-7  ", sort: "featured" };
  assert.deepEqual(searchPage(params).products, [searchOffers[2], searchOffers[3], searchOffers[4], searchOffers[1], searchOffers[0]]);
  const secondPage = searchPage({ ...params, page: 2, pageSize: 1 });
  assert.equal(secondPage.total, 5);
  assert.deepEqual(secondPage.products, [searchOffers[3]]);
  for (const sort of ["name_asc", "name_desc"]) {
    assert.deepEqual(searchPage({ ...params, sort }).products, searchIndex.orders[sort].map(i => searchOffers[i]));
  }
  assert.deepEqual(searchPage({ ...params, sort: "popular" }).products, searchOffers);
  assert.deepEqual(searchPage({ ...params, categories: "Plates" }).products, [searchOffers[0]]);
  assert.equal(searchPage({ ...params, category: "Tools" }).total, 4);
  assert.equal(searchPage({ q: "%_" }).total, 0);
});

test("Partial terms can span public title and SKU, in any order, or public description and dimensions", () => {
  for (const q of ["prof steam-7", "STEAM-7 PROF", "  PROf   sTeaM-7 "]) {
    assert.deepEqual(searchPage({ q }).products, [searchOffers[2], searchOffers[3]]);
  }
  for (const q of ["200x100", "200 × 100", "200 X 100", "tray 200x100 mm"]) {
    assert.deepEqual(searchPage({ q }).products, [searchOffers[0]]);
  }
  assert.deepEqual(searchPage({ q: "STEAM-7 Box" }).products, [searchOffers[2]]);
  assert.equal(searchPage({ q: "steam unheard" }).total, 0);
  const changed = { ...searchIndex, products: searchOffers.map(product => ({ ...product, sku: "REPLACED", name: "Updated", description: "" })) };
  assert.equal(selectCatalogPage(changed, searchPath({ q: "steam-7" })).total, 0);
});

test("A brand finds each published selling unit and combines with product terms and category filters", () => {
  for (const q of ["tIgEr", "TIGER HOTEL", "hotel prof"]) {
    assert.deepEqual(searchPage({ q }).products, [searchOffers[2], searchOffers[3]]);
    assert.deepEqual(suggestions({ q }).map(item => item.uom), ["Box", "Each"]);
  }
  assert.deepEqual(searchPage({ q: "tiger", category: "Plates" }).products, []);
  const rebranded = { ...searchIndex, products: searchOffers.map(product => ({ ...product, brand: "" })) };
  assert.equal(selectCatalogPage(rebranded, searchPath({ q: "tiger" })).total, 0);
  assert.equal(selectCatalogPage(rebranded, searchPath({ q: "prof" })).total, 2);
});

test("Local suggestions keep exact product identities and follow the same search scope", () => {
  const exact = suggestions({ q: "steam-7" });
  assert.deepEqual(exact.slice(0, 2).map(item => [item.sku, item.uom]), [["STEAM-7", "Box"], ["STEAM-7", "Each"]]);
  assert.equal(new Set(exact.map(item => item.id)).size, exact.length);
  assert.deepEqual(suggestions({ q: "steam-7", categories: "Plates" }).map(item => item.sku), ["TRAY"]);
  assert.deepEqual(suggestions({ q: "plates", category: "Tools" }), []);
  assert.equal(suggestions({ q: "cleaning" })[0].departmentId, "cleaning");
  assert.equal(suggestions({ q: "plates" })[0].category, "Plates");
  assert.equal(suggestions({ q: "200x100" })[0].sku, "TRAY");
  assert.deepEqual(suggestions({ q: " " }), []);
  assert.equal(selectCatalogSuggestions(searchIndex, searchPath({ q: "steam-7" }), 1).length, 1);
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

test("A stalled native image releases its speculative slot on timeout and keeps its mounted src", async t => {
  const { watchNativeCard } = await import("../src/lib/catalogPhotoViewport.ts");
  const priorWindow = globalThis.window, priorObserver = globalThis.IntersectionObserver;
  t.after(() => {
    if (priorWindow === undefined) delete globalThis.window; else globalThis.window = priorWindow;
    if (priorObserver === undefined) delete globalThis.IntersectionObserver; else globalThis.IntersectionObserver = priorObserver;
  });
  const timers = new Map(); let sequence = 0;
  globalThis.window = {
    setTimeout(callback, ms) { assert.equal(ms, 8000); timers.set(++sequence, callback); return sequence; },
    clearTimeout(id) { timers.delete(id); }
  };
  globalThis.IntersectionObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(image) { this.callback([{ target:image, isIntersecting:true }]); }
    disconnect() {}
  };
  const pending = new Promise(()=>{}), calls = [];
  const card = id => ({ isConnected:true, complete:false, loading:"lazy", src:"/photo-"+id,
    decode() { calls.push(id); return pending; }, removeAttribute() { assert.fail("mounted src should be retained"); } });
  const first = card(1), second=card(2), stopFirst=watchNativeCard(first), stopSecond=watchNativeCard(second);
  assert.deepEqual(calls,[1]);
  timers.values().next().value();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,[1,2]);assert.equal(first.src,"/photo-1");
  stopFirst();stopSecond();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(timers.size,0);
});
