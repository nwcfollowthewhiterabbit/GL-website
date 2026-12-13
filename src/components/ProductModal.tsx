import { OfferPrice, TradeApplication } from "./OfferPrice";
import { useEffect, useRef, useState } from "react";
import { ProductPhoto } from "./ProductPhoto";
import { RelatedProducts } from "./RelatedProducts";
import { WhatsAppLink } from "./WhatsAppLink";
import { trackProductEvent } from "../lib/metaPixel.mjs";
import { X } from "lucide-react";
import { useModalFocus } from "../hooks/useModalFocus";
import { availabilityLabel, orderStep, plainTextDescription } from "../lib/catalog";
import { fetchCatalogProduct, ResourceNotFound } from "../lib/api";
import type { CatalogProduct } from "../types";

type ProductModalProps = {
  product: CatalogProduct | null;
  publishedOffers: Array<CatalogProduct & { stockDisplayOverride?: string }> | null;
  stockDisplayRule?: string;
  onClose: () => void;
  onAddToQuote: (product: CatalogProduct) => void;
  onSelectRelated: (product: CatalogProduct) => void;
};

type OfferCheck = {
  selection: CatalogProduct;
  product: CatalogProduct | null;
  failed: boolean;
};

export function ProductModal({ product: selected, publishedOffers, stockDisplayRule, onClose, onAddToQuote, onSelectRelated }: ProductModalProps) {
  const { dialogRef, closeButtonRef } = useModalFocus(Boolean(selected), onClose);
  const [checked, setChecked] = useState<OfferCheck | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setChecked(null);
    if (!selected || publishedOffers) return;
    let active = true;
    let timer: number | undefined;
    async function validate(selection: CatalogProduct) {
      setChecked(null);
      try {
        const found = await fetchCatalogProduct(selection.sku, selection.uom);
        if (!active) return;
        const matches = found?.sku === selection.sku && found.uom === selection.uom;
        setChecked({ selection, product: matches ? found : null, failed: false });
      } catch (error) {
        if (active) setChecked({ selection, product: null, failed: !(error instanceof ResourceNotFound) });
      }
      if (active) timer = window.setTimeout(() => validate(selection), 15_000);
    }
    void validate(selected);
    return () => { active = false; window.clearTimeout(timer); };
  }, [selected, publishedOffers, attempt]);

  const indexed = selected && publishedOffers?.find(offer => offer.sku === selected.sku && offer.uom === selected.uom);
  const verified = publishedOffers
    ? indexed && stockDisplayRule ? { ...indexed, stockDisplay: indexed.stockDisplayOverride || stockDisplayRule } : indexed
    : checked?.selection === selected ? checked.product : null;
  const viewedSku = verified?.sku;
  const viewed = useRef<CatalogProduct | null>(null);
  useEffect(() => {
    if (!selected) viewed.current = null;
    if (!viewedSku || viewed.current === selected) return;
    viewed.current = selected;
    trackProductEvent("ViewContent", viewedSku);
  }, [selected, viewedSku]);
  if (!selected) return null;
  const product = verified || selected;
  const checking = !publishedOffers && checked?.selection !== selected;
  const failed = !publishedOffers && checked?.selection === selected && checked.failed;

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
              {verified && <OfferPrice product={verified} />}
              <TradeApplication />
          <dl>
            <div>
              <dt>SKU</dt>
              <dd>{product.sku}</dd>
            </div>
            <div>
              <dt>Availability</dt>
              <dd>{verified ? availabilityLabel(verified) : "Unconfirmed"}</dd>
            </div>
            <div>
              <dt>Selling unit</dt>
              <dd>{product.uom || "Confirm with sales"}</dd>
            </div>
            {orderStep(product) > 1 && <div><dt>Order multiple</dt><dd>{orderStep(product)} {product.uom}</dd></div>}
          </dl>
          <p>{plainTextDescription(product, "Ask sales to confirm the specifications for this item.", 1000)}</p>
          {verified ? <p>Sales will confirm the pack size and minimum quantity in your quotation.</p> : (
            <p role="status">{checking ? "Checking this offer…" : failed ? "The availability check failed." : "This offer is no longer in the catalog."}</p>
          )}
          {failed && <button type="button" className="secondary-button" onClick={() => setAttempt(value => value + 1)}>Try again</button>}
          <button className="quote-button" disabled={!verified} onClick={() => { if (verified) { onClose(); onAddToQuote(verified); } }}>
            Add to cart
          </button>
          <WhatsAppLink inline product={product} />
          <RelatedProducts key={product.sku} sku={product.sku} onSelect={(item) => { onClose(); onSelectRelated(item); }} />
        </div>
      </article>
    </div>
  );
}
