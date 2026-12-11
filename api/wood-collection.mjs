import sharp from "sharp";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { getErpPool } from "./erpnext-db.mjs";
import { cachePublicRead } from "./public-read-cache.mjs";
import { EXCLUDED_STOREFRONT_GROUPS } from "./catalog-publication-rules.mjs";
import { withoutEmbeddedPrices } from "./catalog-verified-content.mjs";

// Only reviewed public OpenCart identities and their verified photographs are eligible.
// A historical SKU alone can identify a different product in the current ERP.
const collection = JSON.parse(readFileSync(new URL("./wood-collection.json", import.meta.url)));
const byId = new Map(collection.products.map(p => [p.id, p]));
const bySku = new Map(collection.products.map(p => [p.sku, p]));
const root = "/wooden-furniture";
const detail = id => root + "?id=" + id;
const media = (id, key) => "/api/wooden-furniture/media/" + id + "/" + key;
const paths = new Map();
const categories = new Map();
for (const [id, category] of Object.entries(collection.categories)) {
  const url = category.name ? root + "?category=" + encodeURIComponent(category.name) : root;
  categories.set(id, url);
  paths.set(category.path, url);
}
for (const product of collection.products) {
  if (product.path) paths.set(product.path, detail(product.id));
}

export function woodDestination(path, query) {
  const key = path.toLowerCase().replace(/\/+$/, "");
  if (key !== "/index.php") return paths.get(key);
  if (query.get("route") === "product/category") return categories.get(query.get("path")?.split("_").at(-1));
  const id = query.get("product_id");
  if (query.get("route") === "product/product" && byId.has(id)) return detail(id);
}

export function woodProductPath(id) {
  return byId.has(String(id)) ? detail(id) : null;
}

export function woodSkuPath(sku) {
  return bySku.has(sku) ? detail(bySku.get(sku).id) : null;
}

export function visibleWoodProduct(row) {
  const p = bySku.get(row.sku);
  return p && p.uom === row.stock_uom && !EXCLUDED_STOREFRONT_GROUPS.includes(row.item_group) ? p : null;
}

async function visible(records) {
  if (!records.length) return [];
  const [rows] = await getErpPool().query(
    `SELECT i.name AS sku, i.stock_uom, i.item_group
       FROM tabItem i JOIN \`tabItem Group\` g ON g.name=i.item_group
      WHERE i.name IN (?) AND i.disabled=0 AND i.is_sales_item=1 AND i.has_variants=0
        AND i.website_show_on_storefront=1 AND IFNULL(g.website_show_on_storefront,1)=1
        AND IFNULL(i.image,'') <> '' AND (i.end_of_life IS NULL OR i.end_of_life >= CURRENT_DATE)
        AND EXISTS (SELECT 1 FROM \`tabGreenLeaf Wood Specification\` w
                     WHERE w.parent=i.name AND w.parenttype='Item'
                       AND w.parentfield='custom_wood_specifications'
                       AND w.kind='Specification' AND w.label='Category' AND w.value_text <> '')`,
    [records.map(p => p.sku)]
  );
  return rows.map(visibleWoodProduct).filter(Boolean);
}

function summary({id, sku, legacySku, name, category, uom}) {
  return {id, sku, legacySku, name, category, uom, image: media(id, "preview")};
}

const visibilityTtl = 15_000;
const publishedWood = cachePublicRead(async () => {
  const checkedAt = Date.now();
  const products = (await visible(collection.products)).map(summary).sort((a,b) => a.name.localeCompare(b.name));
  return {products, expiresAt:checkedAt + visibilityTtl};
}, visibilityTtl);

export async function listWood() {
  return (await publishedWood()).products;
}

function previewFile(record) {
  const file = record.photos[0].slice("/files/".length).replace(/\.[^.]+$/, ".webp");
  return fileURLToPath(new URL("./wood-previews/" + file, import.meta.url));
}

function remainingSeconds(snapshot) {
  return Math.max(0, Math.floor((snapshot.expiresAt - Date.now()) / 1000));
}

// Only images from the first screen are embedded. The cache holds reviewed local
// artwork, never an ERP publication decision.
const cardPreviews = new Map();
function cardPreview(id) {
  if (!cardPreviews.has(id)) {
    if (cardPreviews.size >= 12) cardPreviews.delete(cardPreviews.keys().next().value);
    const result = sharp(previewFile(byId.get(id)))
      .resize({width:320, height:320, fit:"inside", withoutEnlargement:true})
      .webp({quality:63, effort:3}).toBuffer()
      .then(bytes => bytes.length <= 8192 ? "data:image/webp;base64," + bytes.toString("base64") : null)
      .catch(() => { cardPreviews.delete(id); return null; });
    cardPreviews.set(id, result);
  }
  return cardPreviews.get(id);
}

export async function woodCollectionResponse(includePreviews) {
  const snapshot = await publishedWood();
  let products = snapshot.products;
  if (includePreviews) {
    const first = await Promise.all(products.slice(0,3).map(async product => {
      const cardImage = await cardPreview(product.id);
      return cardImage ? {...product, cardImage} : product;
    }));
    products = [...first, ...products.slice(first.length)];
  }
  return {products, maxAge:remainingSeconds(snapshot)};
}

export async function woodMedia(id, key) {
  const record = byId.get(id);
  if (!record) return null;
  const snapshot = await publishedWood();
  if (!snapshot.products.some(p => p.id === id)) return null;
  if (key === "preview") return {preview:previewFile(record), maxAge:remainingSeconds(snapshot)};
  if (!/^(0|[1-9]\d{0,2})$/.test(key)) return null;
  const path = [...record.photos, ...record.swatches][Number(key)];
  return /^\/files\/wood-[0-9a-f]{24}\.(jpg|png|gif)$/.test(path) ? {filename:path.slice(7)} : null;
}

const text = v => withoutEmbeddedPrices(String(v || "").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
export function woodDetail(record, rows) {
  const specifications = [];
  const groups = new Map();
  for (const row of rows) {
    const label = text(row.label), value = text(row.value_text);
    if (!label || !value) continue;
    if (row.kind === "Specification") {
      specifications.push({label, value});
    } else if (row.kind === "Option") {
      const multiple = row.selection === "Multiple";
      const required = Boolean(Number(row.is_required));
      if (!["Single", "Multiple"].includes(row.selection)) throw new Error("invalid_wood_option");
      const group = groups.get(label) || {label, required, multiple, values:[]};
      if (group.required !== required || group.multiple !== multiple) throw new Error("inconsistent_wood_options");
      const index = record.swatches.indexOf(row.swatch_url);
      if (!group.values.some(v => v.value === value)) {
        group.values.push({value, image:index < 0 ? "" : media(record.id, record.photos.length + index)});
      }
      groups.set(label, group);
    }
  }
  return {...summary(record), description:record.description, images:record.photos.map((_,i) => media(record.id,i)),
    specifications, options:[...groups.values()]};
}

// Read only customer-facing columns. Never parse private ERP notes or historical adjustments.
export async function woodDetails(ids) {
  const records = await visible([...new Set(ids)].map(id => byId.get(id)).filter(Boolean));
  if (!records.length) return new Map();
  const [rows] = await getErpPool().query(
    `SELECT parent,kind,label,value_text,selection,is_required,swatch_url
       FROM \`tabGreenLeaf Wood Specification\`
      WHERE parenttype='Item' AND parentfield='custom_wood_specifications'
        AND parent IN (?) AND kind IN ('Specification','Option') ORDER BY parent,idx`,
    [records.map(p => p.sku)]
  );
  return new Map(records.map(p => [p.id,woodDetail(p,rows.filter(r => r.parent === p.sku))]));
}

export function normalizeWood(value) {
  if (!value || typeof value.id !== "string" || !byId.has(value.id) ||
      !value.choices || typeof value.choices !== "object" || Array.isArray(value.choices)) return null;
  const entries = Object.entries(value.choices).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0);
  if (entries.length > 16 || entries.some(([label,values]) =>
    !label || label.length > 140 || !Array.isArray(values) || !values.length || values.length > 32 ||
    values.some(v => typeof v !== "string" || !v || v.length > 300) || new Set(values).size !== values.length)) return null;
  return {id:value.id, choices:Object.fromEntries(entries.map(([k,vs]) => [k,[...vs].sort()]))};
}

export function woodSelection(line, product) {
  const request = normalizeWood(line.wood);
  if (!request || product?.id !== request.id || product.sku !== line.sku || product.uom !== line.uom ||
      !Number.isInteger(line.qty) || line.qty < 1 || Object.keys(request.choices).some(k => !product.options.some(g => g.label === k))) return null;
  const parts = [];
  for (const group of product.options) {
    const selected = Object.hasOwn(request.choices,group.label) ? request.choices[group.label] : [];
    if ((group.required && !selected.length) || (!group.multiple && selected.length > 1) ||
        selected.some(v => !group.values.some(choice => choice.value === v))) return null;
    if (selected.length) parts.push(group.label + " — " + selected.join(", "));
  }
  if (product.uom === "Case") parts.push("Confirm pieces per case and price per case.");
  for (const field of product.specifications) {
    if (field.label === "Confirm before quoting") parts.push(field.label + " — " + field.value);
  }
  return ["Wooden furniture " + product.id, ...parts, "Sales to confirm specification and price before issue."].join(" · ");
}
