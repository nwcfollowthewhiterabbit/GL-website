import { createHash } from "node:crypto";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import sharp from "sharp";

const sizes = new Set(["160", "480", "960"]);
const maxFile = 25 * 1024 * 1024;
const maxInput = 8 * 1024 * 1024;
const maxPixels = 16_000_000;
const maxCache = 16 * 1024 * 1024;
const cache = new Map();
let cacheBytes = 0;
let active = 0;
const waiting = [];
sharp.cache(false);
sharp.concurrency(1);

async function withEncoder(work) {
  if (active >= 2) {
    if (waiting.length >= 24) return false;
    await new Promise(resolve => waiting.push(resolve));
  } else {
    active++;
  }
  try {
    await work();
    return true;
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}

function remove(key) {
  const found = cache.get(key);
  if (found) {
    cacheBytes -= found.body.length;
    cache.delete(key);
  }
}

function remember(key, item) {
  remove(key);
  if ((!item.etag && !item.modified) || item.body.length > 1024 * 1024) return;
  while (cache.size >= 256 || cacheBytes + item.body.length > maxCache) {
    remove(cache.keys().next().value);
  }
  cacheBytes += item.body.length;
  cache.set(key, item);
}

function requestSource(filename, saved) {
  const base = (process.env.ERPNEXT_BASE_URL || "http://erp-greenleafpacific-local-frontend-1:8080").replace(/\/+$/, "");
  const headers = { "Accept-Encoding": "identity" };
  if (process.env.ERPNEXT_SITE_NAME) headers["X-Frappe-Site-Name"] = process.env.ERPNEXT_SITE_NAME;
  if (saved?.etag) headers["If-None-Match"] = saved.etag;
  else if (saved?.modified) headers["If-Modified-Since"] = saved.modified;
  return fetch(`${base}/files/${encodeURIComponent(filename)}`, {
    headers, redirect: "manual", signal: AbortSignal.timeout(10_000)
  });
}

function noStore(response) {
  return /(?:^|,)\s*no-store\s*(?:,|$)/i.test(response.headers.get("cache-control") || "");
}

function sendVariant(res, item, storable) {
  res.type(item.type);
  res.set("Cache-Control", storable ? "private, no-cache, must-revalidate" : "no-store");
  res.set("ETag", item.outputTag);
  // Express evaluates the browser validator after catalogue and upstream checks.
  return res.send(item.body);
}

const pngHeader = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
function staticRaster(body, type) {
  if (type === "image/jpeg") return body[0] === 255 && body[1] === 216 && body[2] === 255;
  if (type === "image/webp") {
    return body.toString("ascii", 0, 4) === "RIFF" && body.toString("ascii", 8, 12) === "WEBP"
      && !(body.toString("ascii", 12, 16) === "VP8X" && (body[20] & 2));
  }
  if (type !== "image/png" || !body.subarray(0, 8).equals(pngHeader)) return false;
  for (let start = 8; start + 12 <= body.length; start += 12 + body.readUInt32BE(start)) {
    const chunk = body.toString("ascii", start + 4, start + 8);
    if (chunk === "acTL") return false;
    if (chunk === "IDAT") return true;
  }
  return false;
}

async function makeVariant(body, type, width) {
  if (!staticRaster(body, type)) return { body, type };
  try {
    const image = sharp(body, { limitInputPixels: maxPixels });
    const meta = await image.metadata();
    if (meta.pages > 1 || !meta.width || !meta.height || meta.width * meta.height > maxPixels) return { body, type };
    const result = await image.autoOrient().resize({
      width, height: width * 2, fit: "inside", withoutEnlargement: true
    }).webp({quality: 80, effort: 3}).timeout({seconds: 4}).toBuffer();
    if (result.length < body.length) return {body: result, type: "image/webp"};
  } catch {
    // Keep the original when its codec, dimensions or transform exceed our limits.
  }
  return { body, type };
}

async function streamOriginal(upstream, res, type) {
  let bytes = 0;
  res.type(type);
  const limiter = new Transform({
    transform(chunk, _encoding, callback) {
      bytes += chunk.length;
      callback(bytes <= maxFile ? null : new Error("upstream_file_exceeds_limit"), chunk);
    }
  });
  return pipeline(Readable.fromWeb(upstream.body), limiter, res);
}

async function readPhoto(filename, width) {
  const key = JSON.stringify([filename, width]);
  const saved = width && cache.get(key);
  const upstream = await requestSource(filename, saved);
  if (saved && upstream.status === 304) {
    const storable = !noStore(upstream);
    if (storable) remember(key, saved);
    else remove(key);
    return { item: saved, storable };
  }
  if (saved) remove(key);
  const type = upstream.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (upstream.status !== 200 || !upstream.body || !/^image\/(?:jpeg|png|gif|webp|avif)$/.test(type)) {
    await upstream.body?.cancel();
    return { status: 404 };
  }
  const length = Number(upstream.headers.get("content-length"));
  if (length > maxFile) {
    await upstream.body.cancel();
    return { status: 413 };
  }
  if (!width || !length || length > maxInput) return { upstream, type };

  const chunks = [];
  let received = 0;
  for await (const chunk of upstream.body) {
    received += chunk.length;
    if (received > maxInput) return { status: 413 };
    chunks.push(chunk);
  }
  const item = await makeVariant(Buffer.concat(chunks, received), type, width);
  item.etag = upstream.headers.get("etag");
  item.modified = upstream.headers.get("last-modified");
  item.outputTag = '"' + createHash("sha256").update(item.body).digest("base64url") + '"';
  const storable = !noStore(upstream);
  if (storable) remember(key, item);
  return { item, storable };
}


export async function serveImage(filename, res, width) {
  res.set({"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"});
  const photo = await readPhoto(filename, width);
  if (photo.status) return res.status(photo.status).end();
  if (photo.upstream) return streamOriginal(photo.upstream, res, photo.type);
  return sendVariant(res, photo.item, photo.storable);
}

export function serveImageVariant(filename, res, width) {
  return withEncoder(() => serveImage(filename, res, width));
}

// Called only for ERP-managed homepage cards. Keep external URLs and large or
// unavailable originals on their usual path. Never include a private ERP file.
export async function featuredPhotoData(product, isPublished) {
  if (!product.image?.startsWith("/files/")) return undefined;
  const filename = product.image.slice("/files/".length);
  if (!await isPublished(filename)) return undefined;
  let data;
  await withEncoder(async () => {
    const photo = await readPhoto(filename, 480);
    if (photo.upstream) await photo.upstream.body.cancel();
    if (!photo.storable || !photo.item || photo.item.body.length > 24 * 1024) return;
    data = "data:" + photo.item.type + ";base64," + photo.item.body.toString("base64");
  });
  return data;
}

export function publishedImageHandler(isPublished) {
  return async (req, res) => {
    const { filename } = req.params;
    res.set("Cache-Control", "no-store");
    if (!await isPublished(filename)) return res.status(404).end();
    if (req.query.w === undefined) return serveImage(filename, res);
    if (!sizes.has(req.query.w)) return res.status(400).end();
    if (!await serveImageVariant(filename, res, Number(req.query.w))) {
      return res.redirect(307, `/api/files/${encodeURIComponent(filename)}`);
    }
  };
}
