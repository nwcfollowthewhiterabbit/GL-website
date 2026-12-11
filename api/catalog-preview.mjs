import { parseCatalogLocation, resolveCatalogSelection } from "../src/lib/catalogNavigation.mjs";
import { productPhotoUrl } from "../src/lib/productPhoto.js";
import { escapeHtml } from "./public-navigation.mjs";

const cardSizes = "(max-width: 680px) 95vw, (max-width: 1100px) 43vw, 24vw";

// This fragment receives only the public document path. Never forward a visitor's cookies or account headers.
export async function catalogPreview(documentPath, getRoutes, loadPage) {
  if (typeof documentPath !== "string" || documentPath.length > 2048 || !/^\/catalog(?:\/|\?|$)/.test(documentPath)) return "";
  const parsed = parseCatalogLocation(documentPath);
  if (!parsed?.validQuery) return "";
  const route = resolveCatalogSelection(parsed.categorySlug ? await getRoutes() : null, documentPath);
  if (!route) return "";
  const q = parsed.search.trim();
  const sort = parsed.sort || (q || route.category || route.departmentId ? "featured" : "popular");
  const page = parsed.page;
  const params = new URLSearchParams({ page: String(page), pageSize: "12" });
  if (q) params.set("q", q);
  if (route.category) params.set("category", route.category);
  if (route.categories) params.set("categories", route.categories);
  params.set("sort", sort);
  const { result, expiresAt } = await loadPage(Object.fromEntries(params));
  if (!Array.isArray(result.products) || !Number.isSafeInteger(result.total) || result.total < 0 || expiresAt <= Date.now()) return "";
  const seed = { documentPath, apiPath: "/api/catalog/products?" + params, ...route, result, maxAgeMs: expiresAt - Date.now() };
  const cards = result.products.map((product, index) => {
    const target = "/products/" + encodeURIComponent(product.sku) + "?" + new URLSearchParams({ uom: product.uom });
    const src = productPhotoUrl(product, 480);
    let responsive = "";
    if (src !== productPhotoUrl(product)) {
      const srcset = [160, 480, 960].map(width => productPhotoUrl(product, width).replaceAll(",", "%2C") + " " + width + "w").join(", ");
      responsive = ' srcset="' + escapeHtml(srcset) + '" sizes="' + cardSizes + '"';
    }
    return '<article class="product-card"><a class="product-card__image" href="' + escapeHtml(target) + '" aria-label="' + escapeHtml(product.name) +
      '"><img alt="" src="' + escapeHtml(src) + '"' + responsive + ' loading="' + (index < 3 ? "eager" : "lazy") + '" decoding="async"></a>' +
      '<div class="product-card__body"><h3><a href="' + escapeHtml(target) + '">' + escapeHtml(product.name) +
      '</a></h3><p>' + escapeHtml(product.sku) + ' · ' + escapeHtml(product.uom) + '</p></div></article>';
  }).join("");
  const heading = route.category || route.label || "Commercial catalog";
  const listing = cards ? '<div class="product-grid">' + cards + '</div>'
    : '<p role="status">No matching offers on this catalog page.</p>';
  return '<main data-catalog-preview class="shell section"><h1>' + escapeHtml(heading) + '</h1>' + listing +
    '</main><template id="catalog-initial-data">' + escapeHtml(JSON.stringify(seed)) + '</template>';
}
