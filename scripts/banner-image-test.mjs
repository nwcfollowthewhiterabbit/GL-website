import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import express from "express";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import { createServer as createVite } from "vite";
import { bannerFilename, bannerImageHandler, bannerImages } from "../api/banner-image.mjs";
import { whenBannerDecoded } from "../src/lib/bannerTransition.mjs";
import { heroBanners } from "../src/data/heroBannersSeed.mjs";

test("recognize ERP public uploads without accepting private paths, redirects or external hosts", () => {
  assert.equal(bannerFilename("https://erp.greenleafpacific.com/files/Test%20banner.webp", "erp.greenleafpacific.com"), "Test banner.webp");
  assert.equal(bannerFilename("/files/Summer sale.JPG"), "Summer sale.JPG");
  const urlWithUser = new URL("https://erp.greenleafpacific.com/files/a.jpg");
  urlWithUser.username = "synthetic";
  for (const path of ["/private/files/a.png", "/files/a%2fb.jpg", "/files/%252f.jpg", "/files/%5c.jpg",
    "https://erp.greenleafpacific.com.evil.invalid/files/a.jpg", "//erp.greenleafpacific.com/files/a.png",
    urlWithUser.href, "/files/a.jpg?target=a.jpg", "/files/a.svg"]) {
    assert.equal(bannerFilename(path, "erp.greenleafpacific.com"), null, path);
  }
  for (const { id, image } of heroBanners) assert.deepEqual(bannerImages(id, image), { image });
});

test("only enabled banner artwork is resized, keeping its edges and following edits and unpublishing", async t => {
  const filename = "Summer banner.png";
  const art = await sharp({ create: { width: 1920, height: 500, channels: 3, background: "red" } })
    .composite([{ input: { create: { width: 240, height: 500, channels: 3, background: "blue" } }, left: 1680, top: 0 }])
    .png().toBuffer();
  const requests = [];
  const origin = createServer((req, res) => {
    requests.push(req.url);
    if (req.url === "/files/redirect.png") {
      return res.writeHead(302, { Location: "/must-not-follow" }).end();
    }
    if (req.url !== "/files/Summer%20banner.png") return res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": "image/png", "Content-Length": art.length, ETag: '"summer"' }).end(art);
  });
  origin.listen(0, "127.0.0.1");
  await once(origin, "listening");
  t.after(() => origin.close());
  const previousBase = process.env.ERPNEXT_BASE_URL;
  process.env.ERPNEXT_BASE_URL = "http://127.0.0.1:" + origin.address().port;
  t.after(() => {
    if (previousBase === undefined) delete process.env.ERPNEXT_BASE_URL;
    else process.env.ERPNEXT_BASE_URL = previousBase;
  });
  const key = "summer";
  const data = new Map([[key, "/files/" + filename]]);
  const app = express();
  app.get("/api/storefront/banners/:id/image", bannerImageHandler(id => data.get(id)));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const base = "http://127.0.0.1:" + server.address().port;
  const { mobileImage } = bannerImages(key, data.get(key));
  const url = base + mobileImage;
  assert.equal((await fetch(url + "?w=1")).status, 400);
  assert.equal((await fetch(base + "/api/storefront/banners/other/image?w=480")).status, 404);
  assert.deepEqual(requests, []);
  for (const [suffix, width] of [["", 480], ["?w=480", 480], ["?w=960", 960]]) {
    const res = await fetch(url + suffix);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("Content-Type"), "image/webp");
    const bytes = Buffer.from(await res.arrayBuffer());
    assert.ok(bytes.length < art.length);
    const { data: pixels, info } = await sharp(bytes).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    assert.equal(info.width, width);
    assert.equal(info.height, width * 500 / 1920);
    assert.ok(pixels[0] > 200 && pixels[2] < 50);
    assert.ok(pixels.at(-1) > 200 && pixels.at(-3) < 50);
  }
  data.set(key, "/files/redirect.png");
  assert.equal((await fetch(url + "?w=480")).status, 404);
  assert.equal(requests.at(-1), "/files/redirect.png");
  const count = requests.length;
  for (const replacement of ["https://other.invalid/files/banner.webp", "/private/files/banner.webp", undefined]) {
    data.set(key, replacement);
    assert.equal((await fetch(url + "?w=480")).status, 404);
  }
  assert.equal(requests.length, count);
});

test("render device-size sources, desktop artwork and the four bundled legacy alternatives", async t => {
  const vite = await createVite({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: "custom"
  });
  t.after(() => vite.close());
  const { HeroSection } = await vite.ssrLoadModule("/src/components/HeroSection.tsx");
  const render = banner => renderToStaticMarkup(createElement(HeroSection, { banners: [banner] }));
  const banner = { ...heroBanners[0], ...bannerImages("new-art", "/files/New%20art.png") };
  const html = render(banner);
  assert.ok(html.includes('media="(max-width: 980px)"'));
  assert.ok(html.includes(banner.mobileImage + "?w=480 480w, " + banner.mobileImage + "?w=960 960w"));
  assert.ok(html.includes('src="' + banner.image + '"'));
  for (const legacy of heroBanners) {
    const original = legacy.image;
    assert.ok(render(legacy).includes(original.replace(/\.jpg$/, "-small.webp")));
    assert.ok(render(legacy).includes('src="' + original + '"'));
  }
});

test("keep the displayed banner until the requested artwork decodes, including a fallback source", async () => {
  const image = Object.assign(new EventTarget(), {
    currentSrc: "mobile.webp", complete: false, naturalWidth: 0,
    decode: () => Promise.reject(new Error("unavailable"))
  });
  const shown = [];
  const stop = whenBannerDecoded(image, () => shown.push(image.currentSrc));
  assert.deepEqual(shown, []);
  image.complete = true;
  image.naturalWidth = 480;
  image.dispatchEvent(new Event("load"));
  await Promise.resolve();
  assert.deepEqual(shown, [], "a failed decode cannot replace visible artwork");
  let finish;
  image.currentSrc = "original.jpg";
  image.decode = () => new Promise(resolve => { finish = resolve; });
  image.dispatchEvent(new Event("load"));
  assert.deepEqual(shown, []);
  finish();
  await Promise.resolve();
  assert.deepEqual(shown, ["original.jpg"]);
  stop();
});

test("cached artwork is ready immediately and a superseded decode cannot restore a previous slide", async () => {
  let finish;
  const image = Object.assign(new EventTarget(), {
    currentSrc: "first.webp", complete: true, naturalWidth: 480,
    decode: () => new Promise(resolve => { finish = resolve; })
  });
  const shown = [];
  const stop = whenBannerDecoded(image, () => shown.push("superseded"));
  stop();
  finish();
  await Promise.resolve();
  image.currentSrc = "current.webp";
  image.decode = () => Promise.resolve();
  const cleanup = whenBannerDecoded(image, () => shown.push("current"));
  await Promise.resolve();
  image.dispatchEvent(new Event("load"));
  await Promise.resolve();
  assert.deepEqual(shown, ["current"]);
  cleanup();
});
