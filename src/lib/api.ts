import { trackQuoteConversion } from "./googleAds.mjs";
import { trackMetaLead } from "./metaPixel.mjs";
import type {
  AccountLoginResponse,
  AccountConfig,
  AccountActionResult,
  AccountHistoryKind,
  CustomerOrder,
  CustomerInvoice,
  AccountInvoiceDetail,
  AccountOrderDetail,
  AccountQuoteDetail,
  AccountSession,
  CatalogDiagnostics,
  CatalogFacets,
  CatalogProduct,
  CatalogProductsResponse,
  CatalogSuggestion,
  ItemGroup,
  QuoteRequestPayload,
  QuoteRequestResponse,
  RecentQuote,
  WebsiteBanner,
  WebsiteCatalogDownload,
  WebsiteCategory,
  CustomerCornerSettings,
  WebsiteManufacturer,
  WoodProduct,
  WoodDetail
} from "../types";

export class ResourceNotFound extends Error {}

// These document URLs carry matching HTTP Link headers from nginx.
const publicLists = new Map([
  ["/", "/api/catalog/home-featured"],
  ["/wooden-furniture", "/api/wooden-furniture?cards=1"]
]);
const initialPage = typeof location === "undefined" ? "" : location.pathname + location.search;
let initialList = publicLists.get(initialPage);

async function fetchInitialList(path: string, signal?: AbortSignal) {
  // Effects mounted twice in the same commit can both attach to the browser's preload.
  queueMicrotask(() => { initialList = undefined; });
  const refresh = () => fetch(path, { signal, cache: "no-cache", mode: "same-origin", redirect: "error" });
  const url = new URL(path, location.origin).href;
  const resources = performance.getEntriesByName(url) as PerformanceResourceTiming[];
  const preload = resources.find(entry => entry.initiatorType === "link");
  const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
  const requestedAt = performance.now();
  // The ERP-backed first-page and featured snapshots have a 15-second validity window.
  const since = preload?.responseStart || navigation?.responseStart;
  // WebKit can replay a previous document's preload from memory, even after a 503.
  if ((preload && !preload.transferSize) || !since || requestedAt - since >= 15_000) return refresh();
  // Match native preload credentials and mode in both Safari and Chrome. All URLs above are same-origin.
  const response = await fetch(path, { signal, mode: "no-cors", credentials: "include", redirect: "error" });
  if (response.url !== url || response.redirected) throw new Error("Unexpected catalogue response URL");

  // Furniture's publication snapshot can expire sooner than the other lists.
  // If it had already arrived by the time the application asked, respect that shorter lifetime.
  const maxAge = response.headers.get("Cache-Control")?.match(/\bmax-age=(\d+)/i);
  if (preload && maxAge) {
    const remainingMs = (Number(maxAge[1]) - Number(response.headers.get("Age") || 0)) * 1000;
    if (requestedAt - preload.responseStart >= remainingMs) return refresh();
  }
  return response;
}

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = path === initialList && location.pathname + location.search === initialPage
    ? await fetchInitialList(path, signal)
    : await fetch(path, { signal });
  return parseJson<T>(path, response);
}

async function parseJson<T>(path: string, response: Response): Promise<T> {
  if (response.status === 404) throw new ResourceNotFound();
  if (!response.ok) throw Object.assign(new Error(`${path} failed`), { status: response.status });
  return response.json();
}

export function fetchWoodCollection(options: { cardPreviews?: boolean; signal?: AbortSignal } = {}) {
  return getJson<{ products: WoodProduct[] }>(options.cardPreviews ? "/api/wooden-furniture?cards=1" : "/api/wooden-furniture", options.signal);
}

export function fetchWoodProduct(id: string, signal?: AbortSignal) {
  return getJson<{ product: WoodDetail }>(`/api/wooden-furniture?${new URLSearchParams({ id })}`, signal);
}

export function catalogProductsPath(params: {
  page: number;
  pageSize: number;
  q?: string;
  category?: string;
  categories?: string;
  sort?: string;
}) {
  const search = new URLSearchParams({
    page: String(params.page),
    pageSize: String(params.pageSize)
  });
  if (params.q) search.set("q", params.q);
  if (params.category) search.set("category", params.category);
  if (params.categories?.length) search.set("categories", params.categories);
  if (params.sort) search.set("sort", params.sort);
  return `/api/catalog/products?${search.toString()}`;
}

export function fetchCatalogProducts(path: string) {
  return getJson<CatalogProductsResponse>(path);
}

export async function fetchCatalogProduct(sku: string, uom?: string) {
  const search = new URLSearchParams({ sku });
  if (uom) search.set("uom", uom);
  const data = await getJson<{ product: CatalogProduct }>(`/api/catalog/product?${search.toString()}`);
  return data.product;
}

export async function fetchCatalogSuggestions(q: string, limit = 8) {
  const search = new URLSearchParams({ q, limit: String(limit) });
  const data = await getJson<{ suggestions: CatalogSuggestion[] }>(`/api/catalog/suggestions?${search.toString()}`);
  return data.suggestions || [];
}

export async function fetchRelatedCatalogProducts(sku: string, limit = 4) {
  const search = new URLSearchParams({ sku, limit: String(limit) });
  const data = await getJson<{ products: CatalogProduct[] }>(`/api/catalog/related?${search.toString()}`);
  return data.products || [];
}

export async function fetchCartRecommendations(body: string, signal: AbortSignal) {
  const path = "/api/catalog/cart-related";
  const response = await fetch(path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body, signal
  });
  const data = await parseJson<{ products: CatalogProduct[] }>(path, response);
  return data.products;
}

export function fetchHomeFeaturedProducts() {
  return getJson<{ source: string; products: CatalogProduct[] }>("/api/catalog/home-featured");
}

export async function fetchFeaturedCatalogProducts(limit = 8) {
  const search = new URLSearchParams({ limit: String(limit) });
  return getJson<{ source: string; products: CatalogProduct[] }>(`/api/catalog/featured?${search.toString()}`);
}

export async function fetchItemGroups() {
  const data = await getJson<{ itemGroups: ItemGroup[] }>("/api/catalog/item-groups");
  return data.itemGroups || [];
}

export function fetchCatalogDiagnostics() {
  return getJson<CatalogDiagnostics>("/api/catalog/diagnostics");
}

export function fetchCatalogFacets() {
  return getJson<CatalogFacets>("/api/catalog/facets");
}

export function fetchWebsiteDepartmentsResource() {
  return getJson<{ source: string; departments: WebsiteCategory[] }>("/api/storefront/departments");
}

export function fetchWebsiteBannersResource() {
  return getJson<{ source: string; banners: WebsiteBanner[] }>("/api/storefront/banners");
}

export function fetchWebsiteCatalogsResource() {
  return getJson<{ source: string; catalogs: WebsiteCatalogDownload[] }>("/api/storefront/catalogs");
}

export function fetchWebsiteManufacturersResource() {
  return getJson<{ source: string; manufacturers: WebsiteManufacturer[] }>("/api/storefront/manufacturers");
}

export function fetchCustomerCornerSettingsResource() {
  return getJson<{ source: string; settings: CustomerCornerSettings }>("/api/storefront/customer-corner");
}

export async function loginAccount(email: string, password: string): Promise<AccountLoginResponse> {
  const response = await fetch("/api/account/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password })
  });
  return response.json();
}

export async function fetchAccountSession() {
  const path = "/api/account/session";
  const response = await fetch(path);
  const { account } = await parseJson<{ account: AccountSession }>(path, response);
  const scope = response.headers.get("X-Account-Scope");
  if (!scope) throw Object.assign(new Error("Missing account scope"), { status: 401 });
  return { ...account, scope };
}

export async function getAccountJson<T>(path: string, scope: string): Promise<T> {
  const response = await fetch(path);
  if ((response.ok || response.status === 404) && (!scope || response.headers.get("X-Account-Scope") !== scope)) {
    throw Object.assign(new Error("Account changed"), { status: 401 });
  }
  return parseJson<T>(path, response);
}

export async function fetchAccountQuoteDetail(name: string, scope: string) {
  return (await getAccountJson<{ quote: AccountQuoteDetail }>(`/api/account/quotes/${encodeURIComponent(name)}`, scope)).quote;
}

export async function fetchAccountOrderDetail(name: string, scope: string) {
  return (await getAccountJson<{ order: AccountOrderDetail }>(`/api/account/orders/${encodeURIComponent(name)}`, scope)).order;
}

export async function fetchAccountInvoiceDetail(name: string, scope: string) {
  return (await getAccountJson<{ invoice: AccountInvoiceDetail }>(`/api/account/invoices/${encodeURIComponent(name)}`, scope)).invoice;
}

export async function logoutAccount() {
  const response = await fetch("/api/account/logout", { method: "POST" });
  if (!response.ok) throw new Error("account_logout_failed");
}

const quoteRequestStorageKey = "greenleaf.lastQuoteRequest";
const quoteRetryWindowMs = 24 * 60 * 60 * 1000;
type PendingQuote = { fingerprint: string; id: string; createdAt: number };
let pageQuote: PendingQuote | undefined;
let pageQuotePersisted = false;

async function requestDigest(serialized: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(serialized));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function purgeLegacyQuoteDetails() {
  try {
    const storage = window.localStorage;
    for (let i = storage.length - 1; i >= 0; i--) {
      const key = storage.key(i);
      if (key?.startsWith("greenleaf.quoteDetails.")) storage.removeItem(key);
    }

    // Preserve the retry ID for a pre-upgrade request with an uncertain outcome.
    const previous = storage.getItem(quoteRequestStorageKey);
    if (!previous) return;
    let cached;
    try { cached = JSON.parse(previous); } catch { /* Discard obsolete or corrupt entries. */ }
    if (!cached?.id || !cached.createdAt || Date.now() - cached.createdAt >= quoteRetryWindowMs) {
      storage.removeItem(quoteRequestStorageKey);
    } else if (typeof cached.fingerprint === "string" && cached.fingerprint.startsWith("{")) {
      let sanitized: string | null = null;
      try {
        const fingerprint = await requestDigest(cached.fingerprint);
        sanitized = JSON.stringify({ id: cached.id, createdAt: cached.createdAt, fingerprint });
      } finally {
        // Another tab may have confirmed this request or started a different one.
        if (storage.getItem(quoteRequestStorageKey) === previous) {
          if (sanitized) storage.setItem(quoteRequestStorageKey, sanitized);
          else storage.removeItem(quoteRequestStorageKey);
        }
      }
    }
  } catch { /* Private browsing may disable persistent storage. */ }
}

export async function createQuoteRequest(payload: QuoteRequestPayload): Promise<QuoteRequestResponse> {
  const storageKey = quoteRequestStorageKey;
  let id = payload.id;
  if (!id && typeof window !== "undefined") {
    // Keep compatibility with retry keys from before delivery confirmation was added.
    const { deliveryCountry: _country, ...retryPayload } = payload;
    const serialized = JSON.stringify(retryPayload);
    const digest = await requestDigest(serialized).catch(() => null);
    const fingerprint = digest ?? serialized;
    let stored: PendingQuote | null = null;
    let fallback = pageQuote;
    try {
      stored = JSON.parse(window.localStorage.getItem(storageKey) || "null");
      // A different tab can clear a completed request or replace it with a new one.
      if (pageQuotePersisted) fallback = undefined;
    } catch { /* The page can still retry if storage is blocked or corrupt. */ }
    const now = Date.now();
    const previous = [fallback, stored].find(entry => entry?.id &&
      (entry.fingerprint === fingerprint || entry.fingerprint === serialized) && now - entry.createdAt < quoteRetryWindowMs);
    id = previous?.id;
    if (!id) {
      const suffix = globalThis.crypto?.randomUUID?.() ?? `${now}-${Math.random().toString(36).slice(2)}`;
      id = `GLQ-${suffix}`;
    }
    pageQuote = { fingerprint, id, createdAt: now };
    pageQuotePersisted = false;
    if (digest) {
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(pageQuote));
        pageQuotePersisted = true;
      } catch { /* Keep the pending ID in memory for this page. */ }
    }
  }

  const response = await fetch("/api/quote-requests", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...payload, id })
  });
  const result = await response.json() as QuoteRequestResponse;
  const reference = typeof result.quotation === "string" ? result.quotation : result.quotation?.name;
  if (response.ok && typeof reference === "string" && reference.trim() && (result.mode === "created" || result.mode === "idempotent") && typeof window !== "undefined") {
    if (result.id === id) {
      trackQuoteConversion(id);
      trackMetaLead(id);
    }
    if (pageQuote?.id === id) pageQuote = undefined;
    try {
      const cached = JSON.parse(window.localStorage.getItem(storageKey) || "null");
      // A confirmed request is complete. Retain a newer request cached by another tab.
      if (cached?.id === id) window.localStorage.removeItem(storageKey);
    } catch { /* Browser storage is optional; uncertain requests retain their retry identity. */ }
  }
  return result;
}

export function fetchAccountConfig() {
  return getJson<AccountConfig>("/api/account/config");
}

export async function accountAction(path: string, body: Record<string, string>): Promise<AccountActionResult> {
  const response = await fetch(`/api/account/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  if (response.status === 429) return { ok: false, error: "too_many_requests" };
  return response.json();
}

export function fetchAccountHistory(kind: AccountHistoryKind, offset: number, scope: string) {
  return getAccountJson<{
    quotes?: RecentQuote[];
    orders?: CustomerOrder[];
    invoices?: CustomerInvoice[];
    hasMore: boolean;
    nextOffset: number | null;
  }>(`/api/account/${kind}?limit=20&offset=${offset}`, scope);
}
