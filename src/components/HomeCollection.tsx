import { OfferPrice } from "./OfferPrice";
import { ProductPhoto } from "./ProductPhoto";
import { ArrowRight } from "lucide-react";
import { availabilityLabel, offerKey } from "../lib/catalog";
import { productPath } from "../lib/routes";
import type { CatalogProduct } from "../types";
import "../styles/home-collection.css";

type Props = {
  products: CatalogProduct[];
  status: "loading" | "ready" | "failed";
  onRetry: () => void;
};

export function HomeCollection({ products, status, onRetry }: Props) {
  return (
    <div className="shell home-collection">
      {status === "loading" && <p role="status">Loading featured products…</p>}
      {status === "failed" && <p role="status">Featured products could not be loaded. <button className="secondary-button" onClick={onRetry}>Try again</button></p>}
      {products.length > 0 && (
        <section aria-labelledby="home-featured-heading">
          <h2 id="home-featured-heading">Featured products</h2>
          <div className="home-collection__products">
            {products.map((product) => (
              <a className="home-product" key={offerKey(product)} href={productPath(product.sku, product.uom)}>
                {product.homePreview ? (
                  <img src={product.homePreview} alt="" decoding="async" />
                ) : (
                  <ProductPhoto product={product} size="card" sizes="(max-width: 720px) 45vw, 280px" eager />
                )}
                <strong>{product.name}</strong>
              <OfferPrice product={product} />
                <span>{availabilityLabel(product)}</span>
              </a>
            ))}
          </div>
        </section>
      )}
      <a className="home-furniture" href="/wooden-furniture">
        <img src="/api/wooden-furniture/media/66528/preview" alt="" width="96" height="80" loading="lazy" decoding="async"
          onError={({ currentTarget }) => { currentTarget.hidden = true; }} />
        <span>Wooden furniture made to order</span>
        <ArrowRight size={22} aria-hidden="true" />
      </a>
    </div>
  );
}
