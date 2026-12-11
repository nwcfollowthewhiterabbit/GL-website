import { readFile, stat } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const packaged = JSON.parse(readFileSync(new URL("./catalog-first-photos.json", import.meta.url), "utf8"));
const maxInput = 6 * 1024 * 1024;
const maxOutput = 6 * 1024;
const minute = 60_000;
const lifetime = 10 * minute;
const supplierPaths = new Map([
  ["www.rewardhospitality.com.au", /^\/images\/productimages\//i],
  ["s1.kaercher-media.com", /^\/products\//],
  ["s.alicdn.com", /^\/@sc04\/kf\//],
  ["sc04.alicdn.com", /^\/kf\//],
  ["cdn.shopify.com", /^\/s\/files\/1\/1368\/9029\//]
]);

function sourceFor(image) {
  if (typeof image !== "string") return null;
  if (/^\/files\/[^/\\%?#\x00-\x1f]{1,180}\.(?:png|jpe?g|webp|avif)$/i.test(image)) {
    const base = process.env.ERPNEXT_BASE_URL || "http://erp-greenleafpacific-local-frontend-1:8080";
    const headers = process.env.ERPNEXT_SITE_NAME ? { "X-Frappe-Site-Name": process.env.ERPNEXT_SITE_NAME } : {};
    try {
      return { url: new URL("/files/" + encodeURIComponent(image.slice(7)), base), headers };
    } catch { return null; }
  }
  if (/^\/(?:catalog-reviewed|image)\/[A-Za-z0-9_./-]+\.(?:png|jpe?g|webp|avif)$/i.test(image) && !image.split("/").includes("..")) {
    return { file: fileURLToPath(new URL("../public" + image, import.meta.url)) };
  }
  try {
    const url = new URL(image);
    if (url.protocol === "https:" && !url.username && !url.password && !url.port &&
        supplierPaths.get(url.hostname)?.test(url.pathname)) return { url, headers: {} };
  } catch { /* Unrecognized photo sources retain the ordinary image path. */ }
  return null;
}

export async function compactCatalogPhoto(bytes) {
  if (!bytes.length || bytes.length > maxInput) return;
  const input = sharp(bytes, { limitInputPixels: 16_000_000 });
  const meta = await input.metadata();
  if (!["jpeg", "png", "webp", "heif", "avif"].includes(meta.format) || meta.pages > 1) return;
  for (const [width, quality] of [[320, 65], [240, 55], [160, 50]]) {
    const body = await input.clone().autoOrient().resize({ width, height: width, fit: "inside", withoutEnlargement: true })
      .webp({ quality, effort: 3 }).timeout({ seconds: 3 }).toBuffer();
    if (body.length <= maxOutput) return "data:image/webp;base64," + body.toString("base64");
  }
}

async function readSource(source, prior) {
  if (source.file) {
    const info = await stat(source.file).catch(error => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (!info?.isFile() || info.size > maxInput) return;
    const etag = String(info.mtimeMs) + ":" + info.size;
    if (prior?.etag === etag) return { ...prior };
    const bytes = await readFile(source.file);
    return { data: await compactCatalogPhoto(bytes).catch(() => undefined), etag };
  }
  const headers = { Accept: "image/avif,image/webp,image/jpeg,image/png,image/*", ...source.headers };
  if (prior?.etag) headers["If-None-Match"] = prior.etag;
  else if (prior?.modified) headers["If-Modified-Since"] = prior.modified;
  const response = await fetch(source.url, { headers, redirect: "manual", signal: AbortSignal.timeout(5000) });
  const storageDenied = /(?:^|,)\s*no-store\b/i.test(response.headers.get("cache-control") || "");
  if (response.status === 304 && prior?.data && !storageDenied) return prior;
  if (!storageDenied && (response.status === 408 || response.status === 429 || response.status >= 500)) {
    await response.body?.cancel();
    throw new Error("temporary_catalog_photo_failure");
  }
  if (response.status !== 200 || storageDenied || !response.headers.get("content-type")?.startsWith("image/") ||
      Number(response.headers.get("content-length")) > maxInput) {
    await response.body?.cancel();
    return;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > maxInput) return;
    chunks.push(chunk);
  }
  return { data: await compactCatalogPhoto(Buffer.concat(chunks, size)).catch(() => undefined), etag: response.headers.get("etag"),
    modified: response.headers.get("last-modified") };
}

// Request handling only performs a map lookup. Two background readers share a bounded queue;
// failure or expiry leaves the normal product image in place.
export function createFirstPhotoCache({ load = readSource, now = Date.now, seeds = packaged } = {}) {
  const entries = new Map();
  const initial = new Map(seeds.map(row => [JSON.stringify([row.sku, row.image]), row]));
  const queue = [];
  let active = 0;
  function pump() {
    while (active < 2 && queue.length) {
      const { entry, source, key } = queue.shift();
      active++;
      Promise.resolve().then(() => load(source, entry.photo)).then(value => {
        initial.delete(key); // A changed or withdrawn file must not reappear after eviction.
        if (!value?.data) { entry.photo = undefined; entry.expires = 0; return; }
        entry.photo = value;
        entry.expires = now() + lifetime;
        entry.check = now() + lifetime / 2;
      }).catch(() => { /* A previously validated image lives only until its expiry. */ }).finally(() => {
        active--;
        entry.pending = false;
        pump();
      });
    }
  }
  return product => {
    if (!product?.sku || !product.image) return;
    const source = sourceFor(product.image);
    if (!source) return;
    const key = JSON.stringify([product.sku, product.image]);
    let entry = entries.get(key);
    if (!entry) {
      if (entries.size >= 128) {
        const oldest = Array.from(entries).find(([, row]) => !row.pending);
        if (!oldest) return;
        entries.delete(oldest[0]);
      }
      const seed = initial.get(key);
      // Supplier URLs are global. A relative ERP filename belongs to its own ERP instance;
      // it is validated locally before this process serves any packaged bytes.
      const globalSeed = source.url?.protocol === "https:" && supplierPaths.has(source.url.hostname) ? seed : null;
      entry = { photo: globalSeed, expires: globalSeed?.validUntil || 0, check: 0, pending: false };
      entries.set(key, entry);
    }
    if (!entry.pending && now() >= entry.check && queue.length < 24) {
      entry.pending = true;
      entry.check = now() + minute;
      queue.push({ entry, source, key });
      pump();
    }
    return now() < entry.expires ? entry.photo?.data : undefined;
  };
}

export const firstCatalogPhoto = createFirstPhotoCache();

export function warmFirstCatalogPhotos(index) {
  firstCatalogPhoto(index.products[0]);
  for (const department of index.departments) {
    const groups = new Set(department.itemGroups);
    const first = index.orders.featured.find(i => groups.has(index.products[i].category));
    if (first !== undefined) firstCatalogPhoto(index.products[first]);
  }
}
