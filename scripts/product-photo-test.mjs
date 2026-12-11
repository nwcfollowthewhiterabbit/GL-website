import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import express from "express";
import sharp from "sharp";
import { featuredPhotoData, publishedImageHandler } from "../api/product-photo.mjs";

test("product photos follow catalogue publication, delivery widths and origin changes", async t => {
  const pixels = {width: 1200, height: 600, channels: 3, background: "orange"};
  let source = await sharp({create: pixels}).png().toBuffer();
  let sourceType = "image/png", revision = '"original"', published = true, directive = "public";
  let lastModified = new Date("2025-12-10T08:00:00Z").toUTCString();
  const requests = [];
  const origin = createServer((req, res) => {
    requests.push(req.headers);
    res.setHeader("Cache-Control", directive);
    if (revision) res.setHeader("ETag", revision);
    if (lastModified) res.setHeader("Last-Modified", lastModified);
    if (req.headers["if-none-match"] === revision ||
        (!req.headers["if-none-match"] && req.headers["if-modified-since"] === lastModified)) {
      res.writeHead(304).end();
      return;
    }
    res.writeHead(200, {"Content-Type": sourceType, "Content-Length": source.length}).end(source);
  });
  const site = express();
  site.get("/api/files/:filename", publishedImageHandler(async filename => filename === "item.png" && published));
  origin.listen(0, "127.0.0.1");
  await once(origin, "listening");
  const proxy = site.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  const priorBase = process.env.ERPNEXT_BASE_URL;
  process.env.ERPNEXT_BASE_URL = "http://127.0.0.1:" + origin.address().port;
  t.after(() => {
    if (priorBase === undefined) delete process.env.ERPNEXT_BASE_URL;
    else process.env.ERPNEXT_BASE_URL = priorBase;
    proxy.close(); origin.close();
  });
  const url = "http://127.0.0.1:" + proxy.address().port + "/api/files/item.png";
  const get = (suffix, headers) => fetch(url + suffix, {headers});
  const bytes = async res => Buffer.from(await res.arrayBuffer());

  const card = { image: "/files/item.png" };
  const visible = filename => filename === "item.png" && published;
  const preview = await featuredPhotoData(card, visible);
  assert.ok(preview.startsWith("data:image/"));
  assert.deepEqual(Buffer.from(preview.split(",")[1], "base64"), await bytes(await get("?w=480")));
  assert.equal(await featuredPhotoData(card, () => false), undefined);
  assert.equal(await featuredPhotoData({image: "https://example.test/photo.jpg"}, visible), undefined);
  assert.deepEqual(await bytes(await get("")), source);
  assert.equal((await get("?w=161")).status, 400);
  for (const width of [160, 480, 960]) {
    const res = await get("?w=" + width);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "image/webp");
    const data = await bytes(res);
    assert.ok(data.length < source.length);
    assert.equal((await sharp(data).metadata()).width, width);
  }
  const photo = await get("?w=160");
  const tag = photo.headers.get("etag");
  const originalVariant = await bytes(photo);
  assert.equal(requests.at(-1)["if-none-match"], revision);
  assert.match(photo.headers.get("cache-control"), /private, no-cache/);
  // Undici adds "cache-control: no-cache" automatically to conditional fetches.
  const conditional = {"If-None-Match": tag, "Cache-Control": "max-age=0"};
  assert.equal((await get("?w=160", conditional)).status, 304);
  published = false;
  const count = requests.length;
  assert.equal((await get("?w=160", conditional)).status, 404);
  assert.equal(requests.length, count);
  published = true;
  source = await sharp({create: {...pixels, background: "blue"}}).png().toBuffer();
  revision = '"replacement"';
  const changed = await get("?w=160", conditional);
  assert.equal(changed.status, 200);
  assert.notEqual(changed.headers.get("etag"), tag);
  assert.notDeepEqual(await bytes(changed), originalVariant);
  revision = null;
  await bytes(await get("?w=480"));
  await bytes(await get("?w=480"));
  assert.equal(requests.at(-1)["if-modified-since"], lastModified);
  directive = "no-store";
  const privateFile = await get("?w=480");
  assert.equal(privateFile.headers.get("cache-control"), "no-store");
  await privateFile.arrayBuffer();
  await bytes(await get("?w=480"));
  assert.ok(!requests.at(-1)["if-modified-since"]);

  lastModified = null;
  sourceType = "image/png";
  // Two frames of a 16x12 APNG. Preserve animation even on decoders that report one page.
  source = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAABAAAAAMCAIAAADkharWAAAACGFjVEwAAAACAAAAAPONk3AAAAAaZmNUTAAAAAAAAAAQAAAADAAAAAAAAAAAADwD6AAAg7MumQAAABhJREFUeJxj/M9AGmAiUT3DqAZiwHDQAABmrwEXoQ1BbAAAABpmY1RMAAAAAQAAABAAAAAMAAAAAAAAAAAAPAPoAAAYwMRNAAAAHmZkQVQAAAACeJxjZGD4z0AKYCJJNcOoBuLAcNAAAGSxAReXHAN2AAAAAElFTkSuQmCC","base64");
  assert.deepEqual(await bytes(await get("?w=160")), source);
  source = await sharp({create: {...pixels, width: 4001, height: 4000}}).png().toBuffer();
  assert.deepEqual(await bytes(await get("?w=160")), source);
});
