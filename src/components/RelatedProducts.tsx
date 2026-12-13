import { ProductPhoto } from "./ProductPhoto";
import { OfferPrice } from "./OfferPrice";
import { useEffect, useState } from "react";
import { fetchCartRecommendations, fetchRelatedCatalogProducts } from "../lib/api";
import { sellingUnitLabel } from "../lib/catalog";
import type { CatalogProduct } from "../types";

type Props = ({ sku: string; cart?: never } | { cart: string[]; sku?: never }) & {
  onSelect: (product: CatalogProduct) => void;
};

export function RelatedProducts({ sku, cart, onSelect }: Props) {
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const body = cart && JSON.stringify({ skus: [...new Set(cart)] });
  useEffect(() => {
    const controller = new AbortController();
    setProducts([]);
    const request = body ? fetchCartRecommendations(body, controller.signal) : fetchRelatedCatalogProducts(sku!);
    request
      .then((items) => { if (!controller.signal.aborted) setProducts(items); })
      .catch(() => { /* Product details remain usable if recommendations are unavailable. */ });
    return () => controller.abort();
  }, [sku, body]);

  if (!products.length) return null;
  return (
    <section className="related-products" aria-label="Pairs well with">
      <div className="section-heading"><h2>Pairs well with</h2></div>
      <div className="related-products__grid">
        {products.map((item) => (
          <button className="related-product" type="button" key={item.sku} onClick={() => onSelect(item)}>
            <ProductPhoto product={item} size={cart ? "thumbnail" : "card"} sizes="(max-width: 720px) 42vw, 200px" />
            <span>{item.name}</span>
            <strong>{sellingUnitLabel(item)}</strong>
            <OfferPrice product={item} />
          </button>
        ))}
      </div>
    </section>
  );
}
