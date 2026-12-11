import { useEffect, useRef, useState } from "react";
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

// Only the most recent intent can supply a completed result to a subsequent click.
// Each later visit reads from the API again. An active request can be joined.
export function useCatalogPage(path: string, seed: CatalogSeed | null, waitForTyping: boolean, attempt: number) {
  const [displayed, setDisplayed] = useState<CatalogPage | null>(seed);
  const [failed, setFailed] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(() => seed && seed.expires > performance.now() ? seed.path : "");
  const initial = useRef(seed);
  const pending = useRef(new Map<string, Promise<CatalogProductsResponse>>());
  const intent = useRef<{
    path: string; promise: Promise<CatalogProductsResponse>; started: number; data?: CatalogProductsResponse;
  } | null>(null);

  function request(url: string) {
    const existing = pending.current.get(url);
    if (existing) return existing;
    const promise = fetchCatalogProducts(url).finally(() => pending.current.delete(url));
    pending.current.set(url, promise);
    return promise;
  }

  function prefetch(url: string) {
    if (!url || url === path) return;
    const previous = intent.current;
    if (previous?.path === url && performance.now() - previous.started < 1500) return;
    const promise = request(url);
    const entry = { path: url, promise, started: performance.now() };
    intent.current = entry;
    void promise.then(data => {
      if (intent.current === entry) intent.current.data = data;
    }, () => { if (intent.current === entry) intent.current = null; });
  }

  useEffect(() => {
    setFailed(null);
    const first = initial.current;
    initial.current = null;
    if (first?.path === path && performance.now() < first.expires) return;
    setConfirmed("");
    if (!path) return;
    let current = true;
    const load = () => {
      const prepared = intent.current;
      intent.current = null;
      const response = prepared?.path === path && performance.now() - prepared.started < 1500
        ? prepared.promise : request(path);
      response.then(data => {
        if (!current) return;
        setDisplayed({ path, data });
        setConfirmed(path);
      }, () => { if (current) setFailed(path); });
    };
    let timer: number | undefined;
    if (waitForTyping && !first) timer = window.setTimeout(load, 100);
    else load();
    return () => { current = false; window.clearTimeout(timer); };
  }, [path, waitForTyping, attempt]);

  const prepared = intent.current;
  if (prepared?.data && prepared.path === path && performance.now() - prepared.started < 1500) {
    return { displayed: { path, data: prepared.data }, state: "ready", prefetch } as const;
  }
  const state = path && confirmed === path && displayed?.path === path ? "ready"
    : path && failed === path ? "unavailable" : "loading";
  return { displayed, state, prefetch } as const;
}
