import type { CatalogProduct, CatalogProductsResponse, ItemGroup, WebsiteCategory } from "../types";

export type CatalogBrowseIndex = {
  version: 1;
  products: (CatalogProduct & { stockDisplayOverride?: string })[];
  orders: Record<"featured" | "name_asc" | "name_desc", number[]>;
  groups: ItemGroup[];
  departments: WebsiteCategory[];
  groupMembers: Record<string, string[]>;
  groupCounts: Record<string, number>;
  departmentCounts: Record<string, number>;
};

type CachedIndex = { index: CatalogBrowseIndex; etag: string; expires: number };
let cached: CachedIndex | undefined;
let pending: Promise<CachedIndex> | undefined;

// A new document validates its saved public index before displaying it. Store the
// validator and its body together so that a 304 can never select another revision.
type StoredIndex = Pick<CachedIndex, "index" | "etag">;
const databaseName = "greenleaf-public-catalog";
const storeName = "browse";
let database: Promise<IDBDatabase | null> | undefined;

function openDatabase() {
  if (!database) database = new Promise(resolve => {
    try {
      const request = indexedDB.open(databaseName, 1);
      request.onupgradeneeded = () => { request.result.createObjectStore(storeName); };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); database = undefined; };
        resolve(db);
      };
      request.onblocked = request.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
  return database;
}

async function storedSnapshot(value?: StoredIndex): Promise<StoredIndex | undefined> {
  try {
    const db = await openDatabase();
    if (!db) return;
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(storeName, value ? "readwrite" : "readonly");
      const store = transaction.objectStore(storeName);
      const request = value ? store.put(value, "v1") : store.get("v1");
      transaction.oncomplete = () => {
        const entry = value || request.result;
        resolve(entry?.etag && entry?.index?.version === 1 ? entry : undefined);
      };
      transaction.onabort = transaction.onerror = () => reject(transaction.error);
    });
  } catch { return undefined; }
}

async function readIndex(): Promise<CachedIndex> {
  const path = "/api/catalog/browse-index";
  const prior = cached || await storedSnapshot();
  const started = performance.now();
  const response = await fetch(path, {
    mode: "same-origin", redirect: "error", cache: "no-cache",
    headers: prior?.etag ? { "If-None-Match": prior.etag } : {}
  });
  const remaining = Number(response.headers.get("X-Catalog-Max-Age-Ms"));
  const expires = started + (Number.isFinite(remaining) ? Math.max(0, Math.min(15_000, remaining)) : 0);
  if (response.status === 304 && prior) return { ...prior, expires };
  if (!response.ok) throw new Error("Catalog index unavailable");
  const etag = response.headers.get("ETag") || "";
  // A browser-managed conditional GET may expose the cached 200 response.
  if (prior && etag && prior.etag === etag) return { ...prior, expires };
  const index = await response.json() as CatalogBrowseIndex;
  if (index.version !== 1 || !Array.isArray(index.products) || !Array.isArray(index.groups) ||
      !Array.isArray(index.departments) || !index.orders || !index.groupMembers ||
      !index.groupCounts || !index.departmentCounts) throw new Error("Unexpected catalog format");
  if (etag) await storedSnapshot({ index, etag });
  return { index, etag, expires };
}

export function loadCatalogBrowseIndex() {
  if (cached && performance.now() < cached.expires) return Promise.resolve(cached);
  if (!pending) pending = readIndex().then(value => (cached = value)).finally(() => { pending = undefined; });
  return pending;
}

export function selectCatalogPage(index: CatalogBrowseIndex, path: string): CatalogProductsResponse | null {
  if (!path) return null;
  const query = new URLSearchParams(path.split("?")[1]);
  if (query.get("q")) return null; // ERP search includes fields outside the public browse index.
  const page = Math.max(1, Number(query.get("page")) || 1);
  const pageSize = Math.max(1, Number(query.get("pageSize")) || 12);
  const category = query.get("category") || "";
  const categories = query.get("categories") || "";
  const members = category ? new Set(Object.prototype.hasOwnProperty.call(index.groupMembers, category) ? index.groupMembers[category] : [])
    : categories ? new Set(categories.split(",").map(value => value.trim())) : null;
  const rule = category ? index.groups.find(group => group.name === category) : undefined;
  const sort = query.get("sort") || (members ? "featured" : "popular");
  const order = sort === "popular" ? null : index.orders[sort === "name_asc" || sort === "name_desc" ? sort : "featured"];
  const start = (page - 1) * pageSize;
  const products: CatalogProduct[] = [];
  let total = 0;
  for (let i = 0; i < index.products.length; i++) {
    const product = index.products[order ? order[i] : i];
    if (members && !members.has(product.category)) continue;
    if (total >= start && products.length < pageSize) {
      products.push(rule ? { ...product, stockDisplay: product.stockDisplayOverride || rule.stockDisplay } : product);
    }
    total++;
  }
  return { page, pageSize, total, products, categoryRule: rule };
}
