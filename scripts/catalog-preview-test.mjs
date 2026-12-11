import assert from "node:assert/strict";
import { catalogRouteMap } from "../api/public-navigation.mjs";
import { catalogPreview } from "../api/catalog-preview.mjs";

const names = ["Floor Care", "Soap & Soap", "Not published"];
const routes = catalogRouteMap(names.map((name, i) => ({ name, itemCount: 3, showOnStorefront: i < 2 })), [
  { id: "housekeeping-cleaning", label: "Housekeeping & Cleaning", itemGroups: names }, { id: "empty", itemGroups: [] }
]);
const getRoutes = async () => routes;
const result = { page: 1, total: 1, products: [{ sku: "A&B", name: 'Safe </template><img onerror="bad">', image: "/files/photo.jpg", uom: "1/Case" }] };
for (const [path, expected] of [
  ["/catalog", { sort: "popular" }],
  ["/catalog/housekeeping-cleaning", { sort: "featured", categories: "Floor Care,Soap & Soap" }],
  ["/catalog/housekeeping-cleaning/floor-care", { sort: "featured", category: "Floor Care" }],
  ["/catalog/soap-and-soap?q=floor+%26+more&page=2&sort=name_desc", { page: "2", q: "floor & more", sort: "name_desc", category: "Soap & Soap" }]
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
const empty = await catalogPreview("/catalog?q=nothing", getRoutes, async () => ({
  result: { page: 1, pageSize: 12, total: 0, products: [] }, expiresAt: Date.now() + 1000
}));
assert.match(empty, /No matching offers/);
assert.match(empty, /id="catalog-initial-data"/);
assert.equal(await catalogPreview("/catalog", getRoutes, async () => ({ result: { products: [] }, expiresAt: Date.now() + 1000 })), "");
console.log("Anonymous catalog HTML and exact route/expiry checks passed.");
