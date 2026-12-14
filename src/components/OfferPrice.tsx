import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { offerKey } from "../lib/catalog";
import { getAccountJson } from "../lib/api";
import type { CatalogProduct } from "../types";
import "../styles/offer-price.css";

type Prices = {
  assigned: boolean;
  vat?: number;
  currency?: string;
  prices: {sku: string; uom: string; net: number}[];
};
type PriceBook = { scope: string; vat: number; rates: Map<string, number>; assigned: boolean };
const PricesContext = createContext<{ book?: PriceBook; contact?: string; guest?: boolean }>({});

// Customer rates live in memory only. Never merge them into the shared catalog,
// search snapshots, quote retries or saved cart.
export function OfferPrices({ scope, salesEmail, children }: { scope: string; salesEmail: string; children: ReactNode }) {
  const [result, setResult] = useState<PriceBook>();
  useEffect(() => {
    setResult(undefined);
    let current = true;
    let generation = 0;
    async function refresh() {
      const request = ++generation;
      try {
        const data = scope ? await getAccountJson<Prices>("/api/account/prices", scope)
          : await fetch("/api/catalog/prices", { cache: "no-store", credentials: "omit", redirect: "error" })
            .then(async (response): Promise<Prices> => {
              if (!response.ok) throw new Error("Retail prices unavailable");
              const retail = await response.json();
              if (retail.assigned !== false) throw new Error("Unexpected price scope");
              return retail;
            });
        if (!current || request !== generation) return;
        const vat = Number(data.vat);
        const rates = new Map<string, number>();
        if (data.currency === "FJD" && vat > 0 && vat <= 100) {
          for (const row of data.prices) if (Number.isFinite(row.net) && row.net > 0) rates.set(offerKey(row), row.net);
        }
        setResult({scope, vat, rates, assigned: data.assigned});
      } catch { if (current && request === generation) setResult(undefined); }
    }
    function visible() {
      if (document.hidden) { generation++; setResult(undefined); }
      else void refresh();
    }
    if (!document.hidden) void refresh();
    document.addEventListener("visibilitychange", visible);
    const timer = window.setInterval(() => { if (!document.hidden) void refresh(); }, 60000);
    return () => { current = false; clearInterval(timer); document.removeEventListener("visibilitychange", visible); };
  }, [scope]);
  const book = result?.scope === scope ? result : undefined;
  const message = "Hello Green Leaf, please review my business for trade access.\n\nCompany:\nContact name:\nWork email:\nPhone:\n";
  const contact = "mailto:" + salesEmail + "?subject=Trade%20login%20application&body=" + encodeURIComponent(message);
  return <PricesContext.Provider value={{book, contact, guest: !scope}}>{children}</PricesContext.Provider>;
}

export function TradeApplication() {
  const { contact, book, guest } = useContext(PricesContext);
  if (!contact || book?.assigned) return null;
  return <span className="trade-application">
    {guest && <><a href="/account">Sign in for trade prices</a> · </>}
    <a href={contact}>Apply for a trade login</a>
  </span>;
}

const money = (value: number) => "FJD " + value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function OfferPrice({ product, qty = 1 }: { product: CatalogProduct; qty?: number }) {
  const { book } = useContext(PricesContext);
  const net = !product.wood && book?.rates.get(offerKey(product));
  if (!net || !book) return <span className="offer-price offer-price--quote">Request a quote</span>;
  const line = Math.round((net * qty + Number.EPSILON) * 100) / 100;
  const gross = Math.round(line * 100 * (1 + book.vat / 100) + 1e-7) / 100;
  return <span className="offer-price">
    <span>{qty > 1 && qty + " × "}{money(net)} excl. VAT</span>
    <span>{money(gross)} incl. {book.vat}% VAT</span>
  </span>;
}
