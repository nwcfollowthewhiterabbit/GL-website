// Build a bounded bootstrap for public supplier media from independently downloaded
// files. Each manifest row names its final URL, verified timestamp, storage policy and SHA-256.
// node scripts/build-catalog-photo-seeds.mjs MANIFEST.json OUTPUT.json PUBLIC_INDEX.json [...]
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { compactCatalogPhoto, firstCatalogWindow, isPublicSupplierPhoto, smallCatalogPhoto } from "../api/catalog-first-photos.mjs";

const day = 86_400_000;
const key = row => JSON.stringify([row.sku, row.image]);
export async function buildPhotoSeeds(manifest, indexes, now = Date.now()) {
  const reviewed = new Map(manifest.map(row => [key(row), row]));
  const selection = new Set(indexes.flatMap(index => firstCatalogWindow(index).map(key)));
  const result = [];
  for (const id of selection) {
    const row = reviewed.get(id);
    if (!row || result.length >= 64 || !isPublicSupplierPhoto(row.image) || row.finalUrl !== row.image) continue;
    const control = row.cacheControl || "";
    if (/(?:^|,)\s*(?:no-cache|no-store|private)\b/i.test(control)) continue;
    const age = /(?:^|,)\s*max-age=(\d+)/i.exec(control);
    const checked = Date.parse(row.verifiedAt);
    const validUntil = checked + Math.min(day, Number(age?.[1] || 0) * 1000);
    if (!Number.isFinite(validUntil) || checked > now + 60_000 || validUntil <= now) continue;
    const bytes = await readFile(row.file);
    if (createHash("sha256").update(bytes).digest("hex") !== row.sha256) throw new Error("Source checksum mismatch for " + row.sku);
    const data = await compactCatalogPhoto(bytes);
    if (!data) continue;
    const small = await smallCatalogPhoto(data);
    if (small) result.push({ sku: row.sku, image: row.image, sha256: row.sha256,
      etag: row.etag || null, modified: row.modified || null, verifiedAt: row.verifiedAt, validUntil, data, small });
  }
  return result;
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [input, output, ...paths] = process.argv.slice(2);
  if (!input || !output || !paths.length) throw new Error("Usage: build-catalog-photo-seeds.mjs MANIFEST OUTPUT PUBLIC_INDEX [...]");
  const readJson = async path => JSON.parse(await readFile(path, "utf8"));
  const rows = await buildPhotoSeeds(await readJson(input), await Promise.all(paths.map(readJson)));
  if (!rows.length) throw new Error("No current eligible supplier photo seeds");
  await writeFile(output, JSON.stringify(rows, null, 2) + "\n");
  console.log("Packaged " + rows.length + " verified supplier pictures");
}
