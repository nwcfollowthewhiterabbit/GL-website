import assert from "node:assert/strict";
import { catalogRouteMap } from "../api/public-navigation.mjs";
import { createBrowseSnapshot } from "../api/browse-index.mjs";
import { catalogDepartmentMenu, catalogPreview } from "../api/catalog-preview.mjs";

const names = ["Floor Care", "Soap & Soap", "Not published"];
const routes = catalogRouteMap(names.map((name, i) => ({ name, itemCount: 3, showOnStorefront: i < 2 })), [
  { id: "housekeeping-cleaning", label: "Housekeeping & Cleaning", itemGroups: names }, { id: "empty", itemGroups: [] }
]);
const getRoutes = async () => routes;
const result = { page: 1, total: 1, products: [{ sku: "A&B", name: 'Safe </template><img onerror="bad">', image: "/files/photo.jpg", uom: "1/Case" }] };
for (const [path, expected] of [
  ["/catalog", { sort: "popular" }],
  ["/catalog/housekeeping-cleaning", { sort: "featured", categories: "Floor Care,Soap & Soap" }],
  ["/catalog/housekeeping-cleaning/floor-care", { sort: "featured", category: "Floor Care" }]
]) {
  const html = await catalogPreview(path, getRoutes, async opts => {
    assert.deepEqual(opts, { page: "1", pageSize: "12", ...expected });
    return { result, expiresAt: Date.now() + 900 };
  });
  assert.match(html, /<main data-catalog-preview/);
  if (path === "/catalog/housekeeping-cleaning") assert.match(html, /<h1>Housekeeping &amp; Cleaning<\/h1>/);
  assert.match(html, /<a class="product-card__image" href="\/products\/A%26B\?uom=1%2FCase"/);
  assert.match(html, /src="\/api\/files\/photo.jpg\?w=480"/);
  assert.doesNotMatch(html, /<img onerror=/);
  assert.match(html, /<template id="catalog-initial-data">\{"documentPath":/);
  assert.match(html, /Safe &lt;\/template>/);
  const seedJson = html.match(/<template id="catalog-initial-data">(.+)<\/template>/)[1];
  const seed = JSON.parse(seedJson.replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&"));
  assert.equal(seed.documentPath, path);
  assert.deepEqual(seed.result, result);
  assert.ok(seed.maxAgeMs > 0 && seed.maxAgeMs <= 900);
}
for (const path of ["/account", "/catalog/not-published", "/catalog/empty", "/catalog/housekeeping-cleaning/unknown", "/catalog?sort=bad", "/catalog?page=0"]) {
  assert.equal(await catalogPreview(path, getRoutes, () => assert.fail("unexpected products read")), "");
}
assert.equal(await catalogPreview("/catalog", getRoutes, async () => ({ result, expiresAt: 0 })), "");
const groups = [{ name: "Floor Care", itemCount: 1 }, { name: "Drinkware", itemCount: 1 }];
const products = [
  { sku: "MOP-123", name: "Steam Mop", uom: "Each", image: "/files/mop.jpg", category: "Floor Care", quantity: 2 },
  { sku: "CUP-234", name: "Steam Cup", uom: "Case", image: "/files/cup.jpg", category: "Drinkware", quantity: 8 }
];
const searchIndex = { products, orders: { featured: [1,0], name_desc: [0,1], name_asc: [1,0] },
  groups, departments: [{ id: "cleaning", label:"Cleaning", itemGroups: ["Floor Care"] }],
  groupMembers: { "Floor Care":["Floor Care"], Drinkware:["Drinkware"] } };
let builds=0;
const readIndex=createBrowseSnapshot(async () => { builds++; return searchIndex; });
const noSql=() => assert.fail("search documents must not call the standalone SQL search or category loaders");
const samples=[
  ["/catalog?q=cup-234",["CUP-234"]],
  ["/catalog?q=StEaM",["CUP-234","MOP-123"]],
  ["/catalog/cleaning?q=steam",["MOP-123"]],
  ["/catalog/cleaning/floor-care?q=cup",[]],
  ["/catalog?q=steam&page=2",[]],
  ["/catalog?q=nothing",[]]
];
await Promise.all(samples.map(async ([path,skus]) => {
  const html=await catalogPreview(path,noSql,noSql,readIndex);
  assert.match(html,/id="catalog-initial-data"/);
  const encoded=html.match(/<template id="catalog-initial-data">(.+)<\/template>/)[1];
  const seed=JSON.parse(encoded.replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&"));
  assert.deepEqual(seed.result.products.map(p=>p.sku),skus,path);
  if (!skus.length) assert.match(html,/No matching offers/);
}));
assert.equal(builds,1,"shared search links join one versioned index build");
assert.equal(await catalogPreview("/catalog", getRoutes, async () => ({ result: { products: [] }, expiresAt: Date.now() + 1000 })), "");
// One index supplies the requested document and every first department page, including overlapping offers.
const variants = [
  ...products,
  { ...products[0], uom: "Box" },
  ...Array.from({ length: 14 }, (_, i) => ({ ...products[0], sku: "MOP-" + i }))
];
const ordered = variants.map((_, i) => i);
const menuIndex = { ...searchIndex, products: variants, orders: { featured: ordered.toReversed(), name_asc: ordered, name_desc: ordered.toReversed() },
  departments: [...searchIndex.departments, { id: "both", label: "Care & Serving", itemGroups: ["Floor Care", "Drinkware"] }],
  departmentCounts: { cleaning: 16, both: 17 } };
let reads = 0;
const readMenuIndex = async () => { reads++; return { index: menuIndex, expiresAt: Date.now() + 15_000 }; };
const menuHtml = await catalogPreview("/catalog", noSql, noSql, readMenuIndex);
const decode = html => JSON.parse(html.match(/<template id="catalog-initial-data">(.+)<\/template>/)[1]
  .replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&"));
const { starters } = decode(menuHtml);
assert.equal(reads, 1);
assert.match(menuHtml, /<a class="catalog-nav-button" href="\/catalog\/both"/);
assert.match(menuHtml, /Care &amp; Serving/);
assert.deepEqual(starters.departments.map(dept => dept.id), ["cleaning", "both"]);
assert.deepEqual(starters.pages.map(p => [p.total,p.items.length]), [[17,12],[16,12],[17,12]]);
assert.equal(new Set(starters.offers.map(p => JSON.stringify([p.sku,p.uom]))).size, starters.offers.length);
assert.deepEqual(starters.pages[1].items.map(id => starters.offers[id]), variants.toReversed().filter(p => p.category === "Floor Care").slice(0,12));
assert.deepEqual(starters.pages[0].items.map(id => starters.offers[id].uom).slice(0,3), ["Each","Case","Box"]);
const custom = decode(await catalogPreview("/catalog/both?sort=name_desc&page=2", noSql, noSql, readMenuIndex));
assert.equal(custom.result.page, 2);
assert(!custom.starters.pages.some(p => p.path === custom.apiPath));
assert.doesNotMatch(catalogDepartmentMenu(menuIndex.departments), /aria-current/);
assert.match(catalogDepartmentMenu(menuIndex.departments,"/catalog?q=mop&sort=name_desc&page=2"), /href="\/catalog\/cleaning\?q=mop&amp;sort=name_desc"/);
assert.equal(await catalogPreview("/catalog?q=mop", noSql, noSql, async () => { throw new Error("index unavailable"); }), "");
console.log("Anonymous catalog HTML and exact route/expiry checks passed.");
