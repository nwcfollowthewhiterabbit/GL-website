import { whatsAppLink } from "../lib/whatsApp.mjs";
import type { CatalogProduct } from "../types";
import "../styles/whatsapp.css";

type Props = { product?: Pick<CatalogProduct, "name" | "sku"> | null; inline?: boolean };

export function WhatsAppLink({ product, inline }: Props) {
  const label = product ? `Ask about ${product.name} on WhatsApp` : "Chat with Green Leaf on WhatsApp";
  return (
    <a className={inline ? "whatsapp-chat is-inline" : "whatsapp-chat is-floating"}
       href={whatsAppLink(product)} target="_blank" rel="noopener noreferrer" aria-label={label} title={label}>
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"
          d="M3.7 17.2A9.6 9.6 0 1 1 7.1 20.5L2.3 22l1.4-4.8Z" />
        <path fill="currentColor" d="M8.2 6.7c.4-.2 1.1-.2 1.4.3l1.2 2.5c.2.4 0 .8-.3 1.1l-.8.9a8.3 8.3 0 0 0 3.6 3.3l.9-1.1c.2-.3.6-.5 1-.3l2.2 1.1c.5.2.6.5.5 1-.3 1.6-1.5 2.5-3.1 2.3-3.4-.5-7.6-4.5-8.2-7.7-.3-1.4.3-2.7 1.6-3.4Z" />
      </svg>
      <span>{inline ? "Ask on WhatsApp" : "WhatsApp"}</span>
    </a>
  );
}
