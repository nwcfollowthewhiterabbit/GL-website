import { useEffect, useState } from "react";
import { fetchRelatedCatalogProducts } from "../lib/api";
import { productImage, productPlaceholder, sellingUnitLabel } from "../lib/catalog";
import type { CatalogProduct } from "../types";

type Props = {
  sku: string;
  onSelect: (product: CatalogProduct) => void;
};

export function RelatedProducts({ sku, onSelect }: Props) {
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  useEffect(() => {
    let current = true;
    fetchRelatedCatalogProducts(sku)
      .then((items) => { if (current) setProducts(items); })
      .catch(() => { /* Product details remain usable if recommendations are unavailable. */ });
    return () => { current = false; };
  }, [sku]);

  if (!products.length) return null;
  return (
    <section className="related-products" aria-label="Pairs well with">
      <div className="section-heading"><h2>Pairs well with</h2></div>
      <div className="related-products__grid">
        {products.map((item) => (
          <button className="related-product" type="button" key={item.sku} onClick={() => onSelect(item)}>
            <img src={productImage(item)} alt="" onError={(event) => { event.currentTarget.src = productPlaceholder; }} />
            <span>{item.name}</span>
            <strong>{sellingUnitLabel(item)}</strong>
          </button>
        ))}
      </div>
    </section>
  );
}
