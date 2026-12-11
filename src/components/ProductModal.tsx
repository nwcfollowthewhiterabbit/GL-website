import { ProductPhoto } from "./ProductPhoto";
import { RelatedProducts } from "./RelatedProducts";
import { X } from "lucide-react";
import { useModalFocus } from "../hooks/useModalFocus";
import { availabilityLabel, orderStep, plainTextDescription } from "../lib/catalog";
import type { CatalogProduct } from "../types";

type ProductModalProps = {
  product: CatalogProduct | null;
  onClose: () => void;
  onAddToQuote: (product: CatalogProduct) => void;
  onSelectRelated: (product: CatalogProduct) => void;
};

export function ProductModal({ product, onClose, onAddToQuote, onSelectRelated }: ProductModalProps) {
  const { dialogRef, closeButtonRef } = useModalFocus(Boolean(product), onClose);
  if (!product) return null;

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <article ref={dialogRef} className="product-modal" role="dialog" aria-modal="true" aria-labelledby="product-preview-title" onClick={(event) => event.stopPropagation()}>
        <button ref={closeButtonRef} className="icon-button product-modal__close" onClick={onClose} aria-label="Close product details">
          <X />
        </button>
        <div className="product-modal__media">
          <ProductPhoto product={product} size="detail" eager />
        </div>
        <div className="product-modal__body">
          <span className="tag">{product.category}</span>
          <h2 id="product-preview-title">{product.name}</h2>
          <dl>
            <div>
              <dt>SKU</dt>
              <dd>{product.sku}</dd>
            </div>
            <div>
              <dt>Availability</dt>
              <dd>{availabilityLabel(product)}</dd>
            </div>
            <div>
              <dt>Selling unit</dt>
              <dd>{product.uom || "Confirm with sales"}</dd>
            </div>
            {orderStep(product) > 1 && <div><dt>Order multiple</dt><dd>{orderStep(product)} {product.uom}</dd></div>}
          </dl>
          <p>{plainTextDescription(product, "Ask sales to confirm the specifications for this item.", 1000)}</p>
          <p>Sales will confirm the pack size and minimum quantity in your quotation.</p>
          <button className="quote-button" onClick={() => { onClose(); onAddToQuote(product); }}>
            Add to basket
          </button>
          <RelatedProducts key={product.sku} sku={product.sku} onSelect={(item) => { onClose(); onSelectRelated(item); }} />
        </div>
      </article>
    </div>
  );
}
