import { useEffect, useReducer, useRef } from "react";
import { prepareNativeCatalogPhoto } from "../lib/catalogPhotoViewport";
import { productPhotoUrl, productPlaceholder } from "../lib/productPhoto.js";
import type { CatalogProduct } from "../types";

type PhotoOffer = Pick<CatalogProduct, "sku" | "uom" | "image">;
type Target = [sku: string, uom: string, image: string];
type Saved = { data?: string; expires: number };
const photoLifetime = 120_000;
const keyFor = (sku: string, image: string | undefined | null) => JSON.stringify([sku, image]);

async function readPhotoBatch(wanted: Target[], cache: Map<string, Saved>) {
  const response = await fetch("/api/catalog/card-previews", {
    method: "POST", mode: "same-origin", redirect: "error", signal: AbortSignal.timeout(6000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ offers: wanted.map(([sku, uom]) => [sku, uom]) })
  });
  if (!response.ok) return response.status === 503 || response.status === 429;
  const result = await response.json();
  const allowed = new Set(wanted.map(row => JSON.stringify(row)));
  function save(row: { sku: string; uom: string; image: string }, data?: string) {
    if (!row || !allowed.has(JSON.stringify([row.sku, row.uom, row.image]))) return;
    const key = keyFor(row.sku, row.image);
    cache.delete(key);
    cache.set(key, { data, expires: performance.now() + photoLifetime });
    if (cache.size > 120) cache.delete(cache.keys().next().value!);
  }
  for (const row of result.photos || []) {
    if (typeof row?.data !== "string" || row.data.length > 2800 || !/^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(row.data)) continue;
    save(row, row.data);
  }
  for (const row of result.native || []) save(row);
  return result.pending === true;
}

export function useCatalogCardPhotos(current: PhotoOffer[], ahead: PhotoOffer[], seed?: Map<string, string>) {
  const cache = useRef(new Map<string, Saved>());
  const flight = useRef<Promise<boolean> | null>(null);
  const seedExpires = useRef(performance.now() + photoLifetime);
  const [, update] = useReducer(value => value + 1, 0);
  const targets = new Map<string, Target>();
  for (const product of [...current, ...ahead]) {
    if (product.image && product.uom) {
      const key = keyFor(product.sku, product.image);
      if (!targets.has(key)) targets.set(key, [product.sku, product.uom, product.image]);
    }
  }
  const selection = JSON.stringify([...targets.values()].slice(0, 24));
  const nextSelection = JSON.stringify(ahead.map(p => [p.sku, p.uom, p.image]));
  useEffect(() => {
    const list = JSON.parse(selection) as Target[];
    if (!list.length) return;
    let active = true;
    let timer: number | undefined;
    const prepared = new Map<string, () => void>();
    const delays = [180, 350, 650, 1200, 2500, 5000];
    let attempt = 0;

    function prepareNative() {
      // Up to two upcoming supplier-only offers, serially, behind visible photos.
      for (const [sku, , image] of JSON.parse(nextSelection) as Target[]) {
        if (prepared.size >= 2) break;
        const row = cache.current.get(keyFor(sku, image));
        if (!row || row.data || row.expires <= performance.now()) continue;
        const url = productPhotoUrl({ image }, 480);
        if (url !== productPlaceholder && !prepared.has(url)) prepared.set(url, prepareNativeCatalogPhoto(url));
      }
    }
    async function read() {
      // A page change often promotes the in-flight next page to the visible page.
      // Retain that response; source identities determine which photos are usable.
      if (flight.current) {
        await flight.current;
        if (!active) return;
      }
      const time = performance.now();
      const expires = ([sku, , image]: Target) => {
        const key = keyFor(sku, image);
        return seed?.has(key) && time < seedExpires.current ? seedExpires.current : cache.current.get(key)?.expires || 0;
      };
      const wanted = list.filter(row => expires(row) <= time);
      prepareNative();
      if (!wanted.length) {
        timer = window.setTimeout(read, Math.max(1, Math.min(...list.map(expires)) - time + 1));
        return;
      }
      const loading = readPhotoBatch(wanted, cache.current).catch(() => true);
      flight.current = loading;
      const retry = await loading;
      if (flight.current === loading) flight.current = null;
      update();
      if (!active) return;
      prepareNative();
      if (retry && attempt < delays.length) timer = window.setTimeout(read, delays[attempt++]);
      else { attempt = 0; timer = window.setTimeout(read, photoLifetime); }
    }
    timer = window.setTimeout(read, 100);
    return () => {
      active = false;
      window.clearTimeout(timer);
      for (const cancel of prepared.values()) cancel();
    };
  }, [selection, nextSelection, seed]);
  return (product: PhotoOffer) => {
    const key = keyFor(product.sku, product.image);
    const saved = cache.current.get(key);
    const time = performance.now();
    return (time < seedExpires.current ? seed?.get(key) : undefined) ||
      (saved && saved.expires > time ? saved.data ?? null : undefined);
  };
}
