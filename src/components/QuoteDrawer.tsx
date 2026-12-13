import { OfferPrice } from "./OfferPrice";
import { ProductPhoto } from "./ProductPhoto";
import { RelatedProducts } from "./RelatedProducts";
import { useEffect, useRef } from "react";
import { ArrowRight, Building2, CheckCircle2, ClipboardCheck, Mail, MapPin, Minus, Phone, Plus, RotateCcw, Send, StickyNote, Trash2, UserRound } from "lucide-react";
import { nextOrderQuantity, offerKey, orderStep, sellingUnitLabel } from "../lib/catalog";
import type { CatalogProduct, QuoteLine, QuoteResult } from "../types";

type QuoteDrawerProps = {
  onSelectRelated: (product: CatalogProduct) => void;
  isOpen: boolean;
  isAuthenticated: boolean;
  isAccountLoading: boolean;
  quoteLines: QuoteLine[];
  quoteCount: number;
  quoteCompany: string;
  buyerContact: string;
  quoteEmail: string;
  buyerPhone: string;
  deliveryLocation: string;
  fijiConfirmed: boolean;
  onFijiChange: (value: boolean) => void;
  quoteNotes: string;
  quoteStatus: string;
  quoteResult: QuoteResult | null;
  isSubmitting: boolean;
  onClose: () => void;
  onCompanyChange: (value: string) => void;
  onContactChange: (value: string) => void;
  onEmailChange: (value: string) => void;
  onPhoneChange: (value: string) => void;
  onDeliveryLocationChange: (value: string) => void;
  onNotesChange: (value: string) => void;
  onSetLineQty: (offer: string, qty: number) => void;
  onRemoveLine: (offer: string) => void;
  onClear: () => void;
  onNewQuote: () => void;
  onSubmit: () => void;
};

export function QuoteDrawer(props: QuoteDrawerProps) {
  const { isOpen, isAuthenticated, isAccountLoading, quoteLines, quoteCount, quoteCompany, buyerContact, quoteEmail, buyerPhone, deliveryLocation, fijiConfirmed, onFijiChange, quoteNotes, quoteStatus, quoteResult, isSubmitting, onClose, onContactChange, onPhoneChange, onDeliveryLocationChange, onNotesChange, onSetLineQty, onRemoveLine, onClear, onNewQuote, onSubmit } = props;
  const canSubmit = isAuthenticated && quoteLines.length > 0 && !isSubmitting && !quoteResult;
  const drawerRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!isOpen) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") { event.preventDefault(); onCloseRef.current(); }
      if (event.key !== "Tab") return;
      const elements = Array.from(drawerRef.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled])') || []);
      const first = elements[0];
      const last = elements[elements.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
    document.addEventListener("keydown", handleKey);
    return () => { document.body.style.overflow = previousOverflow; document.removeEventListener("keydown", handleKey); previousFocus?.focus(); };
  }, [isOpen]);

  return <>
    <button type="button" className={`quote-backdrop ${isOpen ? "is-open" : ""}`} aria-label="Close cart" onClick={onClose} tabIndex={-1} />
    <aside ref={drawerRef} className={`quote-drawer ${isOpen ? "is-open" : ""}`} role="dialog" aria-modal={isOpen || undefined} aria-label="Cart" aria-hidden={!isOpen} inert={!isOpen}>
      <div className="quote-drawer__header">
        <div><span>Request a quotation</span><h2>Cart</h2><p>{quoteResult ? "Your request has been received" : `${quoteCount} item${quoteCount === 1 ? "" : "s"} selected`}</p></div>
        <button ref={closeRef} type="button" className="icon-button" onClick={onClose} aria-label="Close cart"><ArrowRight /></button>
      </div>
      <div className="quote-drawer__progress" aria-label="Quote request steps">
        <span className={quoteLines.length || quoteResult ? "is-complete" : ""}>Products</span>
        <span className={isAuthenticated ? "is-complete" : ""}>Your details</span>
        <span className={quoteResult ? "is-complete" : ""}>Request sent</span>
      </div>
      <div className="quote-drawer__content">
        <div className="quote-drawer__lines">
          {quoteLines.length ? <>
            <div className="quote-drawer__section-title"><span>Selected products</span><button type="button" onClick={onClear} disabled={isSubmitting || Boolean(quoteResult)}>Clear all</button></div>
            {quoteLines.map((line) => <article className="quote-line" key={offerKey(line)}>
              <ProductPhoto product={line} size="thumbnail" />
              <div className="quote-line__body">
                <h3>{line.wood ? <a href={`/wooden-furniture?id=${encodeURIComponent(line.wood.id)}`}>{line.name}</a> : line.name}</h3>
                <p>{line.sku}</p>
                {line.wood && Object.entries(line.wood.choices).map(([label, values]) => (
                  <p key={label} className="wood-basket-choice"><b>{label}</b> {values.join(", ")}</p>
                ))}
                {line.unitConfirmed && !line.wood && <OfferPrice product={line} qty={line.qty} />}
                {line.unitConfirmed ? <strong>{sellingUnitLabel(line)}</strong> : <a href={`/catalog?${new URLSearchParams({ q: line.sku })}`}>Choose the current selling unit</a>}{orderStep(line) > 1 && <small>Order in multiples of {orderStep(line)}</small>}</div>
              <div className="qty-control">
                <button type="button" className="icon-button" onClick={() => onSetLineQty(offerKey(line), nextOrderQuantity(line, line.qty, -1))} disabled={line.qty <= orderStep(line) || isSubmitting || Boolean(quoteResult)} aria-label={`Decrease quantity of ${line.name}`}><Minus /></button>
                <span aria-label={`Quantity of ${line.name}`}>{line.qty}</span>
                <button type="button" className="icon-button" onClick={() => onSetLineQty(offerKey(line), nextOrderQuantity(line, line.qty, 1))} disabled={line.qty >= nextOrderQuantity(line, line.qty, 1) || isSubmitting || Boolean(quoteResult)} aria-label={`Increase quantity of ${line.name}`}><Plus /></button>
                <button type="button" className="icon-button" onClick={() => onRemoveLine(offerKey(line))} disabled={isSubmitting || Boolean(quoteResult)} aria-label={`Remove ${line.name}`}><Trash2 /></button>
              </div>
            </article>)}
            {isOpen && !isSubmitting && !quoteResult && (
              <RelatedProducts cart={quoteLines.map(line => line.sku)}
                onSelect={item => { onClose(); props.onSelectRelated(item); }} />
            )}
          </> : quoteResult ? <div className="quote-confirmation-empty"><ClipboardCheck size={22} /><strong>Thank you for your request</strong><p>A sales manager will call you about your quotation and delivery or collection in Fiji.</p></div> : <div className="quote-empty"><strong>No products selected</strong><p>Add products from the catalog, then send your cart to Green Leaf for a quote.</p><a className="secondary-button" href="/catalog" onClick={onClose}>Browse catalog</a></div>}
        </div>
        <div className="quote-form">
          {quoteResult ? <div className="quote-result" role="status">
            <div className="quote-result__header"><CheckCircle2 size={20} /><div><span>{quoteResult.dryRun ? "Request not submitted" : quoteResult.reused ? "Your existing quote request" : "Quote request received"}</span><strong>{quoteResult.name}</strong></div></div>
            <div className="quote-result__meta">{quoteResult.customerEmail ? <span>{quoteResult.customerEmail}</span> : null}</div>
            <ol className="quote-result__steps"><li>You can accept the quotation by phone.</li><li>We will confirm your order. Your assigned sales manager will confirm the delivery date.</li><li>Follow the quotation and any confirmed orders in your account.</li></ol>
            <div className="quote-result__actions"><a className="secondary-button" href="/account#quotes" onClick={onClose}>View quote history</a><button type="button" className="secondary-button" onClick={onNewQuote}><RotateCcw size={16} /> New request</button></div>
          </div> : !isAuthenticated ? <div className="quote-signin-notice">
            <UserRound size={24} /><strong>{isAccountLoading ? "Checking your account..." : "Sign in to request a quote"}</strong>
            <p>Delivery and collection are available in Fiji only. Create an account or sign in to send this cart and track your request. Your selected products will stay in the cart.</p>
            {!isAccountLoading ? <a className="quote-button" href="/account?basket=1" onClick={onClose}>Sign in or create account <ArrowRight size={17} /></a> : null}
          </div> : <form onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>
            <div className="quote-drawer__section-title"><span>Your details</span></div>
            <label className="field"><Building2 size={18} /><input aria-label="Company" value={quoteCompany} readOnly /></label>
            <label className="field"><Mail size={18} /><input aria-label="Verified account email" type="email" value={quoteEmail} readOnly /></label>
            <label className="field"><UserRound size={18} /><input placeholder="Contact person" aria-label="Contact person" autoComplete="name" required maxLength={140} value={buyerContact} onChange={(event) => onContactChange(event.target.value)} /></label>
            <label className="field"><Phone size={18} /><input placeholder="Phone" aria-label="Phone" type="tel" autoComplete="tel" required maxLength={40} value={buyerPhone} onChange={(event) => onPhoneChange(event.target.value)} /></label>
            <label className="field"><MapPin size={18} /><input placeholder="Fiji delivery location or collection" aria-label="Delivery location" aria-describedby="delivery-scope" autoComplete="street-address" required maxLength={200} value={deliveryLocation} onChange={(event) => onDeliveryLocationChange(event.target.value)} /></label>
            <span id="delivery-scope" className="delivery-scope">Enter a delivery location in Fiji, including the outer islands, or type “collection” to arrange pickup in Fiji. If a place shares a country name, add “, Fiji” at the end. <a href="/shipping" target="_blank" rel="noopener">Delivery terms</a></span>
            <label className="delivery-confirmation">
              <input type="checkbox" required checked={fijiConfirmed} onChange={event => onFijiChange(event.target.checked)} />
              <span>I confirm delivery or collection will be in Fiji.</span>
            </label>
            <label className="field field--textarea"><StickyNote size={18} /><textarea placeholder="Notes, timing or alternatives" aria-label="Quote notes" maxLength={2000} value={quoteNotes} onChange={(event) => onNotesChange(event.target.value)} /></label>
            <div className="order-flow-note is-confirmation"><strong>What happens next</strong><span>Sales will call to confirm availability and the total in Fiji dollars (FJD), including applicable VAT and delivery. You can accept by phone.</span><span>Sending a request does not place an order or reserve stock. Cash customers pay immediately. We hold available stock after payment, or on order confirmation for approved trade accounts.</span><span>No online payment is taken. Keep card details out of your notes.</span><span><a href="/terms" target="_blank" rel="noopener">Order and payment terms</a> · <a href="/privacy" target="_blank" rel="noopener">Privacy policy</a></span></div>
            <button type="submit" className="quote-button" disabled={!canSubmit || quoteLines.some((line) => !line.unitConfirmed || Boolean(line.packingUnit && line.qty % line.packingUnit !== 0))}>{isSubmitting ? "Sending request..." : "Request a quote"} <Send size={17} /></button>
          </form>}
          {quoteStatus ? <p className="quote-panel__status" role="status">{quoteStatus}</p> : null}
        </div>
      </div>
    </aside>
  </>;
}
