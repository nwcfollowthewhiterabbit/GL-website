import { loadCatalogBrowseIndex, selectCatalogPage, type CatalogBrowseIndex } from "../lib/catalogBrowse";
import { useEffect, useMemo, useRef, useState } from "react";
import { fetchCatalogProducts } from "../lib/api";
import type { CatalogProductsResponse } from "../types";

type CatalogPage = { path: string; data: CatalogProductsResponse };
export type CatalogSeed = CatalogPage & {
  documentPath: string;
  departmentId: string;
  category: string;
  categories: string;
  expires: number;
};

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
    return {
      path: seed.apiPath, data: seed.result, documentPath: seed.documentPath,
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

export function useCatalogPage(path: string, seed: CatalogSeed | null, waitForTyping: boolean, attempt: number,
  browse: ReturnType<typeof useCatalogBrowseIndex>) {
  const [lastPage, setLastPage] = useState<CatalogPage | null>(seed);
  const [failed, setFailed] = useState("");
  const { index, error } = browse;
  const local = useMemo(() => index && !error ? selectCatalogPage(index, path) : null, [index, error, path]);
  const [remote, setRemote] = useState<CatalogPage | null>(null);
  const search = Boolean(path && new URLSearchParams(path.split("?")[1]).get("q"));
  const initialPageRequested = useRef(Boolean(seed));
  const [initialPath, setInitialPath] = useState("");
  useEffect(() => {
    if (!path || index || search || error || initialPageRequested.current) return;
    // A slow index must not hold up the first twelve cards when HTML had no preview.
    const timer = window.setTimeout(() => {
      initialPageRequested.current = true;
      setInitialPath(path);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [path, index, search, error]);
  const needsRemote = Boolean(path && (search || error || (!index && path === initialPath)));
  useEffect(() => {
    if (!needsRemote) return;
    setRemote(null);
    setFailed("");
    let current = true;
    let timer: number | undefined;
    const load = () => {
      fetchCatalogProducts(path).then(data => {
        if (current) setRemote({ path, data });
      }, () => { if (current) setFailed(path); });
    };
    // Keep the server-rendered results throughout the first search.
    if (waitForTyping) timer = window.setTimeout(load, 100);
    else load();
    return () => { current = false; window.clearTimeout(timer); };
  }, [path, needsRemote, waitForTyping, attempt]);

  const page = useMemo(() => local ? { path, data: local }
    : needsRemote && remote?.path === path ? remote : null, [local, path, needsRemote, remote]);
  useEffect(() => { if (page) setLastPage(page); }, [page]);
  const first = seed?.path === path && lastPage === seed && performance.now() < seed.expires ? seed : null;
  const state = page || (first && !(needsRemote && failed === path)) ? "ready"
    : needsRemote && failed === path ? "unavailable" : "loading";
  const counts = index && !error ? { groupCounts: index.groupCounts, departmentCounts: index.departmentCounts } : null;
  return { displayed: page || first || lastPage, state, counts } as const;
}
