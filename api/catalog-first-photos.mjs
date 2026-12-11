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
      return { url: new URL("/files/" + encodeURIComponent(image.slice(7)), base), headers, local: true };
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

export function isPublicSupplierPhoto(image) {
  const source = sourceFor(image);
  return source?.url?.protocol === "https:" && supplierPaths.has(source.url.hostname);
}

async function sourceRaster(bytes) {
  if (!bytes.length || bytes.length > maxInput) return;
  const input = sharp(bytes, { limitInputPixels: 16_000_000 });
  const meta = await input.metadata();
  if (!["jpeg", "png", "webp", "heif", "avif"].includes(meta.format) || meta.pages > 1) return;
  return { input, hasAlpha: meta.hasAlpha };
}

export async function compactCatalogPhoto(bytes) {
  const raster = await sourceRaster(bytes);
  if (!raster) return;
  const { input } = raster;
  // Decode the original once. Retrying the byte budget against full-size PNGs
  // otherwise repeats the expensive decode and orientation at each output size.
  const { data, info } = await input.autoOrient().resize({ width: 320, height: 320, fit: "inside", withoutEnlargement: true })
    .toColourspace("srgb").raw().timeout({ seconds: 3 }).toBuffer({ resolveWithObject: true });
  const pixels = sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } });
  for (const [width, quality] of [[320, 65], [240, 55], [160, 50]]) {
    const body = await pixels.clone().resize({ width, height: width, fit: "inside", withoutEnlargement: true })
      .webp({ quality, effort: 3 }).timeout({ seconds: 3 }).toBuffer();
    if (body.length <= maxOutput) return "data:image/webp;base64," + body.toString("base64");
  }
}

export async function smallCatalogPhoto(data) {
  const bytes = Buffer.from(data.split(",")[1], "base64");
  for (const [width, quality] of [[160, 54], [112, 46], [80, 42]]) {
    const body = await sharp(bytes).resize({ width, height: width, fit: "inside", withoutEnlargement: true })
      .webp({ quality, effort: 2 }).toBuffer();
    if (body.length <= 2048) return "data:image/webp;base64," + body.toString("base64");
  }
}

// Local ERP and static media can be needed before the first HTML response. Use one
// pass over the validated original, preserving transparency. Responsive photos still
// replace these temporary card pixels when the browser has decoded them.
export async function earlyCatalogPhotos(bytes, size = "first") {
  const raster = await sourceRaster(bytes);
  if (!raster) return;
  // A request for 2KiB cards should not first build a larger version it cannot use.
  const width = size === "first" ? 128 : raster.hasAlpha ? 80 : 96;
  const encode = (image, width, quality) => image.resize({ width, height: width, fit: "inside",
    withoutEnlargement: true, kernel: "linear", fastShrinkOnLoad: true })
    .webp({ quality, alphaQuality: 75, effort: 0 }).timeout({ seconds: 3 }).toBuffer();
  const first = await encode(raster.input.autoOrient(), width, 39);
  // When needed, derive the smaller selling-unit image from the 128px result
  // instead of decoding the full original again.
  const medium = first.length <= 2048 ? first : await encode(sharp(first), width > 80 ? 80 : 40, 30);
  const tiny = medium.length <= 2048 ? medium : await encode(sharp(first), 40, 24);
  const asData = body => "data:image/webp;base64," + body.toString("base64");
  const small = tiny.length <= 2048 ? asData(tiny) : undefined;
  const larger = first.length <= maxOutput ? first : medium;
  const data = larger === tiny || larger.length > maxOutput ? small : asData(larger);
  return data ? { data, small } : undefined;
}

async function readSource(source, prior, wantedSize) {
  if (source.file) {
    const info = await stat(source.file).catch(error => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (!info?.isFile() || info.size > maxInput) return;
    const etag = String(info.mtimeMs) + ":" + info.size;
    if (prior?.etag === etag) return { ...prior };
    const bytes = await readFile(source.file);
    return { ...await earlyCatalogPhotos(bytes, wantedSize()).catch(() => undefined), etag };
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
  const bytes = Buffer.concat(chunks, size);
  const photo = source.local ? await earlyCatalogPhotos(bytes, wantedSize()).catch(() => undefined)
    : { data: await compactCatalogPhoto(bytes).catch(() => undefined) };
  return { ...photo, etag: response.headers.get("etag"), modified: response.headers.get("last-modified") };
}

// Request handling only performs a map lookup. Two background readers share a bounded queue;
// failure or expiry leaves the normal product image in place.
export function createFirstPhotoCache({ load = readSource, now = Date.now, seeds = packaged } = {}) {
  const entries = new Map();
  const initial = new Map(seeds.map(row => [JSON.stringify([row.sku, row.image]), row]));
  // Keep the first two requested images ahead of queued page and speculative work.
  const screen = [], visible = [], ahead = [];
  const queues = [screen, visible, ahead];
  const capacities = [8, 24, 36];
  let active = 0;
  let external = 0;
  let preparingAhead = false;
  const listeners = new Set();
  function pump() {
    while (active < 2) {
      // An isolated API may spend its entire timeout on a supplier. Keep the second
      // reader available for local files and media on its own ERP network.
      const eligible = job => !job.external || external === 0;
      // Speculation may already be in flight when a real visitor arrives. Keep
      // one reader free and start promoted offers immediately in the other slot.
      const queue = queues.find(candidate => (candidate !== ahead || !preparingAhead) && candidate.some(eligible));
      if (!queue) break;
      const offset = queue.findIndex(eligible);
      const [job] = queue.splice(offset, 1);
      const { entry, source, key } = job;
      const speculative = queue === ahead;
      if (speculative) preparingAhead = true;
      if (job.external) external++;
      active++;
      Promise.resolve().then(() => load(source, entry.photo, () => entry.wantsFirst ? "first" : "small")).then(async value => {
        initial.delete(key); // A changed or withdrawn file must not reappear after eviction.
        if (!value?.data) { entry.photo = undefined; entry.expires = 0; return; }
        const small = Object.hasOwn(value, "small") ? value.small :
          (entry.photo?.data === value.data && entry.photo.small) || await smallCatalogPhoto(value.data).catch(() => undefined);
        entry.photo = { ...value, small };
        entry.expires = now() + lifetime;
        entry.check = now() + lifetime / 2;
      }).catch(() => { /* A previously validated image lives only until its expiry. */ }).finally(() => {
        active--;
        if (job.external) external--;
        if (speculative) preparingAhead = false;
        entry.pending = false;
        for (const wake of listeners) wake();
        pump();
      });
    }
  }
  function lookup(product, size = "first", priority = "visible") {
    if (!product?.sku || !product.image) return;
    const source = sourceFor(product.image);
    if (!source) return;
    const key = JSON.stringify([product.sku, product.image]);
    let entry = entries.get(key);
    if (!entry) {
      if (entries.size >= 256) {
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
    if (size === "first") entry.wantsFirst = true;
    const index = priority === "screen" && screen.length < capacities[0] ? 0 : priority === "ahead" ? 2 : 1;
    const queue = queues[index];
    const capacity = capacities[index];
    if (entry.pending && queue.length < capacity) {
      for (const lower of queues.slice(index + 1)) {
        const pos = lower.findIndex(job => job.key === key);
        if (pos >= 0) { queue.push(...lower.splice(pos, 1)); pump(); break; }
      }
    }
    if (!entry.pending && now() >= entry.check && queue.length < capacity) {
      entry.pending = true;
      entry.check = now() + minute;
      queue.push({ entry, source, key, external: isPublicSupplierPhoto(product.image) });
      pump();
    }
    return now() < entry.expires ? (size === "small" ? entry.photo?.small : entry.photo?.data) : undefined;
  }
  lookup.pending = product => {
    const entry = entries.get(JSON.stringify([product.sku, product.image]));
    return Boolean(entry && (entry.pending || now() >= entry.check));
  };
  lookup.isLocal = product => Boolean(product?.image?.startsWith("/") && sourceFor(product.image));
  lookup.waitFor = (products, timeout, { partial = false } = {}) => new Promise(resolve => {
    if (listeners.size >= 24) { resolve(); return; }
    const keys = products.map(product => JSON.stringify([product.sku, product.image]));
    let partialTimer;
    function done() { clearTimeout(timer); clearTimeout(partialTimer); listeners.delete(wake); resolve(); }
    function wake() {
      const selected = keys.map(key => entries.get(key));
      if (!selected.some(row => row?.pending)) { done(); return; }
      // Allow several local images to finish together, without holding the first
      // usable result for the slowest provider in the batch.
      if (partial && !partialTimer && selected.some(row => row?.photo?.small && row.expires > now())) {
        partialTimer = setTimeout(done, 35);
      }
    }
    const timer = setTimeout(done, timeout);
    listeners.add(wake);
    wake();
  });
  return lookup;
}

export const firstCatalogPhoto = createFirstPhotoCache();

export function firstCatalogWindow(index) {
  const departments = index.departments.map(department => new Set(department.itemGroups));
  const pages = departments.map(() => []);
  const targets = index.departments.map(department => Math.min(12, index.departmentCounts[department.id] ?? 12));
  for (const offset of index.orders.featured) {
    const product = index.products[offset];
    departments.forEach((members, i) => {
      if (pages[i].length < targets[i] && members.has(product.category)) pages[i].push(product);
    });
    if (pages.every((page, i) => page.length === targets[i])) break;
  }
  // Preserve first-open performance, then fill the first two popular pages and each department's first page.
  return [...new Set([index.products[0], ...pages.map(page => page[0]), ...index.products.slice(0, 24), ...pages.flat()])].filter(Boolean);
}

export function warmFirstCatalogPhotos(index) {
  const products = firstCatalogWindow(index);
  for (const local of [true, false]) {
    for (const product of products) {
      if (Boolean(product.image?.startsWith("/")) === local) firstCatalogPhoto(product, "small", "ahead");
    }
  }
}
