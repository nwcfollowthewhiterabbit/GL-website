import { loadCatalogBrowseIndex, selectCatalogPage, type CatalogBrowseIndex } from "../lib/catalogBrowse";
import { useEffect, useMemo, useState } from "react";
import { fetchCatalogProducts } from "../lib/api";
import type { CatalogProduct, CatalogProductsResponse, ItemGroup, WebsiteCategory } from "../types";

type CatalogPage = { path: string; data: CatalogProductsResponse };
export type CatalogSeed = CatalogPage & {
  documentPath: string;
  departmentId: string;
  category: string;
  categories: string;
  expires: number;
  photoPreviews?: Map<string, string>;
  nextPhotoOffers?: Pick<CatalogProduct, "sku" | "uom" | "image">[];
  starters?: {
    counts: { departmentCounts: Record<string, number>; groupCounts: Record<string, number> };
    departments: WebsiteCategory[];
    groups: ItemGroup[];
    pages: Map<string, CatalogPage>;
  };
};

type StarterPayload = { offers: CatalogProduct[]; pages: { path: string; items: number[]; total: number }[];
  groups: ItemGroup[]; departments: WebsiteCategory[]; departmentCounts?: Record<string, number> };

function readStarters(payload?: StarterPayload): CatalogSeed["starters"] {
  if (!payload || ![payload.departments, payload.groups, payload.pages, payload.offers].every(Array.isArray)) return;
  const pages = new Map<string, CatalogPage>();
  for (const { path, items, total } of payload.pages) {
    if (!path.startsWith("/api/catalog/products?") || !Number.isSafeInteger(total) || total < 0 ||
      !Array.isArray(items) || items.length !== Math.min(12, total) ||
      !items.every(i => Number.isInteger(i) && payload.offers[i]?.sku && payload.offers[i]?.uom)) return;
    pages.set(path, { path, data: { page: 1, pageSize: 12, total, products: items.map(i => payload.offers[i]) } });
  }
  const counts = { departmentCounts: payload.departmentCounts || {},
    groupCounts: Object.fromEntries(payload.groups.map(group => [group.name, group.itemCount])) };
  return { pages, counts, departments: payload.departments, groups: payload.groups };
}

export function useFreshCatalogSeed(seed: CatalogSeed | null) {
  const [expired, setExpired] = useState<CatalogSeed | null>(null);
  useEffect(() => {
    if (!seed) return;
    const timer = window.setTimeout(() => setExpired(seed), Math.max(0, seed.expires - performance.now()));
    return () => window.clearTimeout(timer);
  }, [seed]);
  return seed && expired !== seed && performance.now() < seed.expires ? seed : null;
}

export function readCatalogSeed(): CatalogSeed | null {
  if (typeof document === "undefined") return null;
  const template = document.querySelector<HTMLTemplateElement>("template#catalog-initial-data");
  if (!template) return null;
  try {
    const seed = JSON.parse(template.content.textContent || "");
    if (seed.documentPath !== location.pathname + location.search ||
      typeof seed.apiPath !== "string" || !seed.apiPath.startsWith("/api/catalog/products?") ||
      typeof seed.category !== "string" || typeof seed.departmentId !== "string" ||
      typeof seed.categories !== "string" || !Array.isArray(seed.result?.products) ||
      !Number.isFinite(seed.result.total) || !Number.isFinite(seed.maxAgeMs)) return null;
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    const photoPreviews = new Map<string, string>();
    const images = document.querySelectorAll<HTMLImageElement>("[data-catalog-preview] .product-card img");
    for (const row of Array.isArray(seed.photoPreviews) ? seed.photoPreviews : []) {
      if (!row || typeof row.sku !== "string" || typeof row.image !== "string") continue;
      const i = Number.isSafeInteger(row.card) ? row.card : 0;
      const offer = seed.result.products[i];
      const inline = offer?.sku === row.sku && offer.image === row.image ? images[i]?.getAttribute("src") : null;
      const data = row.data ?? inline;
      if (typeof data === "string" && data.length <= 8_220 && /^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(data))
        photoPreviews.set(JSON.stringify([row.sku, row.image]), data);
    }
    return {
      photoPreviews,
      nextPhotoOffers: Array.isArray(seed.nextPhotoOffers) ? seed.nextPhotoOffers.slice(0, 12).filter(
        (row: CatalogProduct | null) => row && typeof row.sku === "string" && typeof row.uom === "string" && typeof row.image === "string") : [],
      path: seed.apiPath, data: seed.result, documentPath: seed.documentPath, starters: readStarters(seed.starters),
      category: seed.category, departmentId: seed.departmentId, categories: seed.categories,
      expires: (nav?.responseStart ?? 0) + Math.max(0, Math.min(15_000, seed.maxAgeMs))
    };
  } catch {
    return null;
  }
}


export function useCatalogBrowseIndex(visible: boolean, attempt: number) {
  const [index, setIndex] = useState<CatalogBrowseIndex | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!visible) return;
    let active = true;
    let timer: number | undefined;
    async function refresh() {
      window.clearTimeout(timer);
      if (document.visibilityState === "hidden") return;
      let delay = 15_000;
      try {
        const snapshot = await loadCatalogBrowseIndex();
        if (!active) return;
        setIndex(snapshot.index);
        setError(false);
        delay = Math.max(1000, snapshot.expires - performance.now());
      } catch {
        if (active) setError(true);
      }
      if (active && !document.hidden) {
        window.clearTimeout(timer);
        timer = window.setTimeout(refresh, delay);
      }
    }
    void refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("pageshow", refresh);
    window.addEventListener("online", refresh);
    return () => {
      active = false;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("pageshow", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [visible, attempt]);
  return { index, error };
}

export function useCatalogPage(path: string, seed: CatalogSeed | null, attempt: number,
  browse: ReturnType<typeof useCatalogBrowseIndex>) {
  const [lastPage, setLastPage] = useState<CatalogPage | null>(seed);
  const [failed, setFailed] = useState("");
  const { index, error } = browse;
  const [remote, setRemote] = useState<CatalogPage | null>(null);
  const search = Boolean(path && new URLSearchParams(path.split("?")[1]).get("q"));
  const local = useMemo(() => index && (!error || search) ? selectCatalogPage(index, path) : null, [index, error, search, path]);
  const first = !index && !error && seed
    ? (seed.path === path ? seed : seed.starters?.pages.get(path)) : null;
  const [initialPath, setInitialPath] = useState("");
  useEffect(() => {
    if (!path || index || search || error || first) return;
    // A slow index must not hold up the first twelve cards when HTML had no preview.
    const timer = window.setTimeout(() => setInitialPath(path), 1500);
    return () => window.clearTimeout(timer);
  }, [path, index, search, error, first]);
  const needsRemote = Boolean(path && !search && (error || (!index && path === initialPath)));
  useEffect(() => {
    if (!needsRemote) return;
    setRemote(null);
    setFailed("");
    let current = true;
    fetchCatalogProducts(path).then(data => {
      if (current) setRemote({ path, data });
    }, () => { if (current) setFailed(path); });
    return () => { current = false; };
  }, [path, needsRemote, attempt]);

  const page = useMemo(() => local ? { path, data: local }
    : needsRemote && remote?.path === path ? remote : first || null, [local, path, needsRemote, remote, first]);
  useEffect(() => { if (page) setLastPage(page); }, [page]);
  const state = search && error && local ? "cached"
    : page ? "ready"
    : (search && error) || (needsRemote && failed === path) ? "unavailable" : "loading";
  const counts = error ? null : index ? { groupCounts: index.groupCounts, departmentCounts: index.departmentCounts }
    : seed?.starters?.counts ?? null;
  return { displayed: page || lastPage, state, counts } as const;
}
