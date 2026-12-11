export const productPlaceholder = "/product-placeholder.svg";

/** Resolve a public catalog record or an older locally saved basket line. */
export function productPhotoUrl(product, width) {
  const source = product.image;
  if (!source) return productPlaceholder;
  if (product.wood && source.startsWith("/api/wooden-furniture/media/")) return source;
  if (source.startsWith("/catalog-reviewed/") || source.startsWith("/image/")) return source;
  if (/^(?:https?:)?\/\/(?:www\.)?greenleafpacific\.com(?:[/:?#]|$)/i.test(source)) {
    try {
      const path = new URL(source, "https://greenleafpacific.com").pathname;
      return path.startsWith("/image/") ? path : productPlaceholder;
    } catch {
      return productPlaceholder;
    }
  }
  if (/^https?:\/\//i.test(source)) return source;
  if (source.startsWith("/files/")) {
    const url = new URL("/api" + source, "https://greenleafpacific.com");
    if (!url.pathname.startsWith("/api/files/")) return productPlaceholder;
    if (width !== undefined) url.searchParams.set("w", String(width));
    return url.pathname + url.search;
  }
  return productPlaceholder;
}
