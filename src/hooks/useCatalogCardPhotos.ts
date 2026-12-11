import { useEffect, useReducer, useRef } from "react";
import { prepareNativeCatalogPhoto } from "../lib/catalogPhotoViewport";
import { productPhotoUrl, productPlaceholder } from "../lib/productPhoto.js";
import type { CatalogProduct } from "../types";

type Target = [sku: string, uom: string, image: string];
type Saved = { data: string; expires: number };
const photoLifetime = 120_000;

export function useCatalogCardPhotos(current: CatalogProduct[], ahead: CatalogProduct[], seed?: Map<string, string>) {
  const cache = useRef(new Map<string, Saved>());
  const seedExpires = useRef(performance.now() + photoLifetime);
  const [, update] = useReducer(value => value + 1, 0);
  const targets = new Map<string, Target>();
  for (const product of [...current, ...ahead]) {
    if (product.image && product.uom) {
      const key = JSON.stringify([product.sku, product.image]);
      if (!targets.has(key)) targets.set(key, [product.sku, product.uom, product.image]);
    }
  }
  const selection = JSON.stringify([...targets.values()].slice(0, 24));
  // A single original from the upcoming page can be warmed when its source supports only native loading.
  const nextSelection = JSON.stringify(ahead.slice(0, 3).map(p => [p.sku, p.uom, p.image]));
  useEffect(() => {
    const list = JSON.parse(selection) as Target[];
    if (!list.length) return;
    const controller = new AbortController();
    let timer: number | undefined;
    let stopNative: (() => void) | undefined;
    const isSeeded = (key: string) => performance.now() < seedExpires.current && seed?.has(key);
    const delays = [350, 800, 1600, 3000, 5500, 9000];
    let attempt = 0;
    async function read() {
      const wanted = list.filter(([sku, , image]) => {
        const key = JSON.stringify([sku, image]);
        return !isSeeded(key) && (cache.current.get(key)?.expires ?? 0) <= performance.now();
      });
      if (!wanted.length) {
        // The published photo may change in place. Recheck after the oldest selected thumbnail expires.
        const expiries = list.map(([sku, , image]) => {
          const key = JSON.stringify([sku, image]);
          return isSeeded(key) ? seedExpires.current : cache.current.get(key)!.expires;
        });
        timer = window.setTimeout(read, Math.max(1, Math.min(...expiries) - performance.now() + 1));
        return;
      }
      let retry = false;
      try {
        const response = await fetch("/api/catalog/card-previews", {
          method: "POST", mode: "same-origin", redirect: "error", signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ offers: wanted.map(([sku, uom]) => [sku, uom]) })
        });
        retry = response.status === 503 || response.status === 429;
        if (response.ok) {
          const result = await response.json();
          if (controller.signal.aborted) return;
          retry = result.pending === true;
          const allowed = new Set(wanted.map(offer => JSON.stringify(offer)));
          let changed = false;
          for (const row of result.photos || []) {
            if (!allowed.has(JSON.stringify([row.sku, row.uom, row.image])) || typeof row.data !== "string" ||
              row.data.length > 2800 || !/^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(row.data)) continue;
            const key = JSON.stringify([row.sku, row.image]);
            cache.current.delete(key);
            cache.current.set(key, { data: row.data, expires: performance.now() + photoLifetime });
            if (cache.current.size > 120) cache.current.delete(cache.current.keys().next().value!);
            changed = true;
          }
          if (!stopNative && Array.isArray(result.native)) {
            const nativeKeys = new Set(result.native.map((p: CatalogProduct) => JSON.stringify([p.sku, p.uom, p.image])));
            const candidate = (JSON.parse(nextSelection) as Target[]).find(row =>
              allowed.has(JSON.stringify(row)) && nativeKeys.has(JSON.stringify(row)));
            if (candidate) {
              const url = productPhotoUrl({ image: candidate[2] }, 480);
              if (url !== productPlaceholder) stopNative = prepareNativeCatalogPhoto(url);
            }
          }
          if (changed) update();
        }
      } catch { retry = true; }
      if (!controller.signal.aborted) {
        if (retry && attempt < delays.length) timer = window.setTimeout(read, delays[attempt++]);
        else {
          attempt = 0;
          timer = window.setTimeout(read, photoLifetime);
        }
      }
    }
    // Rapid typing or crossing a department link should not start a request for each intermediate selection.
    timer = window.setTimeout(read, 100);
    return () => { controller.abort(); stopNative?.(); window.clearTimeout(timer); };
  }, [selection, nextSelection, seed]);
  return (product: CatalogProduct) => {
    const key = JSON.stringify([product.sku, product.image]);
    const saved = cache.current.get(key);
    const time = performance.now();
    return (time < seedExpires.current ? seed?.get(key) : undefined) ||
      (saved && saved.expires > time ? saved.data : undefined);
  };
}
