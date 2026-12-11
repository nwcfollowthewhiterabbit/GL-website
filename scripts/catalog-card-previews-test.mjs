import assert from "node:assert/strict";
import test from "node:test";
import { cardPreviewsHandler } from "../api/catalog-card-previews.mjs";
import { createBrowseSnapshot } from "../api/browse-index.mjs";

const first = { sku: "杯-001", uom: "50/Case", image: "/files/Cup 212, blue.jpg" };
const second = { ...first, uom: "1000/Case" };
const native = { sku: "K-7", uom: "Each", image: "https://supplier.test/dish.jpg" };
const waiting = { sku: "T-6", uom: "Case", image: "/files/t.jpg" };
const compact = "data:image/webp;base64,AA==";
const identity = p => [p.sku, p.uom];
function request(handler, offers) {
  const response = { statusCode: 200, headers: {}, status(n) { this.statusCode = n; return this; },
    set(key, value) { this.headers[key] = value; return this; }, json(data) { this.data = data; return this; } };
  return handler({ body: { offers } }, response);
}

test("Photo batch resolves only exact offers in an already-current snapshot, and shares identical media across units", async () => {
  let builds = 0, time = 1000;
  let products = [first, second, native, waiting];
  const snapshot = createBrowseSnapshot(async () => { builds++; return { products }; }, () => time);
  const reads = [];
  function photo(product, size) {
    reads.push([product.sku, product.uom, size]);
    return product.image === first.image ? compact : undefined;
  }
  photo.pending = p => p === waiting;
  const handler = cardPreviewsHandler(snapshot.peek, photo);
  const offers = [first, second, native, waiting].map(identity);
  assert.equal(request(handler, offers).statusCode, 503); assert.equal(builds, 0);
  await snapshot();
  const result = request(handler, [...offers, identity(first), ["杯-001", "Invalid"], ["other", "Each"]]);
  assert.equal(result.statusCode, 200);
  assert.equal(result.headers["Cache-Control"], "no-store");
  assert.deepEqual(result.data, { photos: [first, second].map(p => ({ ...p, data: compact })), native: [native], pending: true });
  assert.equal(reads.length, 4); assert(reads.every(row => row[2] === "small"));
  time += 15_001;
  assert.equal(request(handler, offers).statusCode, 503); assert.equal(builds, 1);
  products = [{ ...first, image: "/files/new.jpg" }, native];
  await snapshot();
  assert.deepEqual(request(handler, offers).data, { photos: [], pending: false, native: products });
  assert.equal(builds, 2);
});

test("Only SKU and selling unit may be submitted, with a hard cap on batch size", () => {
  const handler = cardPreviewsHandler(() => assert.fail("Invalid input must not read a snapshot"));
  for (const input of [undefined, "each", Array(25).fill(identity(first)), [["x", "Each", "url"]], [["x", ""]], [["", "Case"]], [[1,"Each"]], [["x".repeat(181),"Each"]]]) {
    assert.equal(request(handler, input).statusCode, 400);
  }
});

test("An empty cold batch can finish ongoing preparation before sending; publication is checked again after waiting", async () => {
  let products = [first, second], ready = false;
  const peek = () => ({ index: { products } });
  const photo = () => ready ? compact : undefined;
  photo.pending = () => !ready;
  let waited = 0;
  photo.waitFor = async (offers, timeout) => {
    waited++;
    assert.equal(timeout, 900);
    assert.equal(offers.length, 2);
    products = [second];
    ready = true;
  };
  const result = await request(cardPreviewsHandler(peek, photo), [identity(first), identity(second)]);
  assert.equal(waited, 1);
  assert.deepEqual(result.data, { photos: [{ ...second, data: compact }], native: [], pending: false });
});
