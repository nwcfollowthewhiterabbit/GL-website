import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import { getErpPool } from "../api/erpnext-db.mjs";
import {woodCollectionResponse, woodMedia, woodDetail, woodSelection, woodProductPath, visibleWoodProduct, normalizeWood} from "../api/wood-collection.mjs";
import {legacyDestination} from "../api/public-navigation.mjs";
import {validQuoteLines, quoteRequestFingerprint} from "../api/quote-service.mjs";

const data = JSON.parse(readFileSync(new URL("../api/wood-collection.json", import.meta.url)));
assert.equal(data.products.length, 396);
assert.equal(new Set(data.products.map(p => p.sku)).size, 396);
assert.equal(new Set(data.products.map(p => p.id)).size, 396);
assert.equal(new Set(data.products.map(p => p.category)).size, 13);
for (const id of [66443,66444,66491,66706,95577,102768,102777,106101]) assert.equal(woodProductPath(id), "/wooden-furniture?id=" + id);
for (const [id,c] of Object.entries(data.categories)) {
  const target = legacyDestination(c.path + "/", new URLSearchParams());
  assert.equal(target, c.name ? "/wooden-furniture?category=" + encodeURIComponent(c.name) : "/wooden-furniture");
  assert.equal(legacyDestination("/index.php", new URLSearchParams("route=product/category&path=132_" + id)), target);
}
for (const p of data.products) {
  const target = "/wooden-furniture?id=" + p.id;
  if (p.path) assert.equal(legacyDestination(p.path + "/", new URLSearchParams()), target);
  assert.equal(legacyDestination("/index.php", new URLSearchParams("route=product/product&product_id=" + p.id)), target);
  assert.doesNotMatch(JSON.stringify(p), /\$|\bFJD\b|\/private\/|historical_adjustment/i);
  for (const path of [...p.photos,...p.swatches]) assert.match(path, /^\/files\/wood-[a-f0-9]{24}\.(jpg|gif|png)$/);
  const preview = p.photos[0].slice(7).replace(/\.[^.]+$/, ".webp");
  assert.equal(readFileSync(new URL("../api/wood-previews/" + preview, import.meta.url)).toString("ascii",8,12), "WEBP");
}
const p = data.products.find(r => r.swatches.length);
assert.equal(visibleWoodProduct({sku:p.sku,stock_uom:"unknown"}),null);
assert.equal(visibleWoodProduct({sku:p.sku,stock_uom:p.uom,item_group:"Raw Material"}),null);
const option = {kind:"Option",label:"Timber",selection:"Single",is_required:1,historical_adjustment_fjd:9999,source_key:"private"};
const detail = woodDetail(p,[
  {...option,value_text:"Oak",swatch_url:p.swatches[0]},
  {...option,value_text:"Pine",swatch_url:"/files/unapproved.png"},
  ...["A","B"].map(value_text=>({...option,value_text,label:"Extras",selection:"Multiple",is_required:0}))
]);
assert.match(detail.options[0].values[0].image,/^\/api\/wooden-furniture\/media\//);
assert.equal(detail.options[0].values[1].image,"");
assert.doesNotMatch(JSON.stringify(detail), /private|historical_adjustment|unapproved|source_key|\/files\//);
const line = {sku:p.sku,uom:p.uom,qty:1,wood:{id:p.id,choices:{Timber:["Oak"]}}};
const select = choices => ({...line,wood:{id:p.id,choices}});
const second = select({Timber:["Pine"]});
assert.match(woodSelection(line,detail),/Timber — Oak/);
const check = {label:"Confirm before quoting", value:"Check the dimensions."};
assert.match(woodSelection(line,{...detail,specifications:[check]}),/Check the dimensions/);
assert.match(woodSelection({...line,uom:"Case"},{...detail,uom:"Case"}),/pieces per case/);
assert.equal(validQuoteLines([line,second]),true);
assert.equal(validQuoteLines([line,line]),false);
assert.equal(normalizeWood({id:"0",choices:{}}),null);
for (const choices of [{},{Timber:[]},{Timber:["Oak","Oak"]},{Timber:["Oak","Pine"]},{Timber:["Missing"]},{Timber:["Oak"],Forged:["A"]}])
  assert.equal(woodSelection(select(choices),detail),null);
for (const change of [{sku:"other"},{uom:"other"},{qty:0},{qty:1.5}])
  assert.equal(woodSelection({...line,...change},detail),null);
assert.equal(woodSelection(line,{...detail,id:"other"}),null);
assert.equal(woodSelection(line,undefined),null);
const fingerprint = l => quoteRequestFingerprint({id:"GL-WEB-E2E-wood",lines:[l]});
assert.notEqual(fingerprint(line),fingerprint(second));
assert.equal(fingerprint(select({Timber:["Oak"],Extras:["A","B"]})),fingerprint(select({Extras:["B","A"],Timber:["Oak"]})));
console.log("Wood collection routes, media, option validation and request identity passed.");


// Only the initial visible rows may carry thumbnail bytes. Cached artwork must
// stay inaccessible after the next ERP visibility observation excludes its SKU.
const db = getErpPool();
const originalQuery = db.query;
const realNow = Date.now;
let now = realNow();
let visibleRows = ["70495", "70998", "71539", "70496"].map(id => {
  const record = data.products.find(item => item.id === id);
  return {sku: record.sku, stock_uom: record.uom, item_group: "Wooden Furniture"};
});
try {
  Date.now = () => now;
  db.query = async () => [visibleRows];
  const plainList = await woodCollectionResponse(false);
  assert.equal(plainList.maxAge, 15);
  assert.ok(plainList.products.every(row => !row.cardImage));
  const illustrated = await woodCollectionResponse(true);
  assert.deepEqual(illustrated.products.map(row => row.id), plainList.products.map(row => row.id));
  for (const row of illustrated.products.slice(0, 3)) {
    assert.match(row.cardImage, /^data:image\/webp;base64,/);
    assert.ok(Buffer.from(row.cardImage.split(",")[1], "base64").length <= 8192);
  }
  assert.equal(illustrated.products[3].cardImage, undefined);
  now += 12_000;
  assert.equal((await woodCollectionResponse(true)).maxAge, 3);
  visibleRows = visibleRows.filter(row => row.sku !== illustrated.products[0].sku);
  now += 3001;
  assert.ok(!(await woodCollectionResponse(true)).products.some(row => row.id === illustrated.products[0].id));
  assert.equal(await woodMedia(illustrated.products[0].id, "preview"), null);
} finally {
  Date.now = realNow;
  db.query = originalQuery;
}
