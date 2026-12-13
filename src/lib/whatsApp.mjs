import { merchant } from "../data/merchant.mjs";

export function whatsAppLink(product) {
  const url = new URL("https://wa.me/" + merchant.phone.replace(/\D/g, ""));
  if (product?.name && product.sku) {
    url.searchParams.set("text", `Hi Green Leaf, could you tell me more about ${product.name} (SKU: ${product.sku})?`);
  }
  return url.href;
}
