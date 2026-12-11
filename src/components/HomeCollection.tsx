import { ArrowRight } from "lucide-react";
import { availabilityLabel, offerKey, productImage, productPlaceholder } from "../lib/catalog";
import { productPath } from "../lib/routes";
import type { CatalogProduct } from "../types";
import "../styles/home-collection.css";

export function HomeCollection({ products }: { products: CatalogProduct[] }) {
  return (
    <div className="shell home-collection">
      {products.length > 0 && (
        <section aria-labelledby="home-featured-heading">
          <h2 id="home-featured-heading">Featured products</h2>
          <div className="home-collection__products">
            {products.map((product) => (
              <a className="home-product" key={offerKey(product)} href={productPath(product.sku, product.uom)}>
                <img src={productImage(product)} alt="" loading="lazy" decoding="async"
                  onError={({ currentTarget }) => {
                    if (currentTarget.getAttribute("src") !== productPlaceholder) currentTarget.src = productPlaceholder;
                  }} />
                <strong>{product.name}</strong>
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
