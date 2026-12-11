import { catalogActionPath, catalogRouteMap, parseCatalogLocation, resolveCatalogSelection } from "../src/lib/catalogNavigation.mjs";
import { selectCatalogPage } from "../src/lib/catalogSelection.mjs";
import { productPhotoUrl } from "../src/lib/productPhoto.js";
import { escapeHtml } from "./public-navigation.mjs";

const cardSizes = "(max-width: 680px) 95vw, (max-width: 1100px) 43vw, 24vw";

// Links remain usable while the application or the public index is downloading.
export function catalogDepartmentMenu(departments, documentPath) {
  const parsed = documentPath ? parseCatalogLocation(documentPath) : null;
  const links = [{ id: "", label: "All products" }, ...departments].map(({ id, label }) => {
    const href = catalogActionPath(null, documentPath || "/catalog", { type: "department", id });
    const current = parsed && (parsed.categorySlug || "") === id;
    return '<a class="catalog-nav-button" href="' + escapeHtml(href || "/catalog") + '"' +
      (current ? ' aria-current="page"' : "") + '>' + escapeHtml(label) + '</a>';
  });
  return '<nav class="catalog-preview-menu" aria-label="Departments"><strong>Departments</strong>' + links.join("") + '</nav>';
}

const firstPages = new WeakMap();
function departmentPages(index, routes) {
  const cached = firstPages.get(index);
  if (cached) return cached;
  const offers = [];
  const ids = new Map();
  const pages = [];
  const departments = index.departments;
  for (const department of [{ id: "" }, ...departments]) {
    const selection = resolveCatalogSelection(routes, "/catalog" + (department.id ? "/" + department.id : ""));
    if (!selection) continue;
    const params = new URLSearchParams({ page: "1", pageSize: "12" });
    if (selection.categories) params.set("categories", selection.categories);
    params.set("sort", department.id ? "featured" : "popular");
    const path = "/api/catalog/products?" + params;
    const page = selectCatalogPage(index, path);
    const items = page.products.map(product => {
      let offset = ids.get(product);
      if (offset === undefined) { offset = offers.length; ids.set(product, offset); offers.push(product); }
      return offset;
    });
    pages.push({ path, total: page.total, items });
  }
  const groups = index.groups.map(({ name, parent, isGroup, itemCount }) => ({ name, parent, isGroup, itemCount }));
  const starters = { offers, pages, groups, departments, departmentCounts: index.departmentCounts };
  firstPages.set(index, starters);
  return starters;
}

// This fragment receives only the public document path. Never forward a visitor's cookies or account headers.
export async function catalogPreview(documentPath, getRoutes, loadPage, readIndex, photoFor = () => undefined) {
  if (typeof documentPath !== "string" || documentPath.length > 2048 || !/^\/catalog(?:\/|\?|$)/.test(documentPath)) return "";
  const started = performance.now();
  const parsed = parseCatalogLocation(documentPath);
  if (!parsed?.validQuery) return "";
  const q = parsed.search.trim();
  const snapshot = readIndex ? await readIndex().catch(() => null) : null;
  if (q && !snapshot) return "";
  const routes = snapshot ? catalogRouteMap(snapshot.index.groups, snapshot.index.departments) : parsed.categorySlug ? await getRoutes() : null;
  const route = resolveCatalogSelection(routes, documentPath);
  if (!route) return "";
  const sort = parsed.sort || (q || route.category || route.departmentId ? "featured" : "popular");
  const page = parsed.page;
  const params = new URLSearchParams({ page: String(page), pageSize: "12" });
  if (q) params.set("q", q);
  if (route.category) params.set("category", route.category);
  if (route.categories) params.set("categories", route.categories);
  params.set("sort", sort);
  const apiPath = "/api/catalog/products?" + params;
  // A shared search URL and an in-place keystroke use the same published names, SKUs and ranking.
  const { result, expiresAt } = snapshot
    ? { result: selectCatalogPage(snapshot.index, apiPath), expiresAt: snapshot.expiresAt }
    : await loadPage(Object.fromEntries(params));
  if (!result || !Array.isArray(result.products) || !Number.isSafeInteger(result.total) || result.total < 0 || expiresAt <= Date.now()) return "";
  const starters = snapshot ? departmentPages(snapshot.index, routes) : undefined;
  // Each visible img contains its own pixels. The template refers back to that img instead
  // of repeating its base64 body. Remaining budget is reserved for first pictures of other departments.
  const firstLocal = result.products.slice(0, 2).map(p => photoFor.isLocal?.(p));
  const prepared = result.products.map((p, i) => photoFor(p, i === 0 ? "first" : "small", firstLocal[i] ? "screen" : "visible"));
  const localSlots = result.products.slice(0, 2).filter((_, i) => !prepared[i] && firstLocal[i]);
  // Selling units can share one photo and one preparation job.
  const missing = [...new Map(localSlots.map(p => [JSON.stringify([p.sku, p.image]), p])).values()];
  let waited = false;
  if (snapshot && missing.length && photoFor.waitFor) {
    // Both readers work in parallel. The two cards share one deadline, including
    // time already spent on the catalog index, with room for the outer 1.8s limit.
    // A slow supplier can occupy one reader. Two cold local originals can then
    // require two network validations and encodes in sequence.
    const maxWait = missing.length === 2 ? 220 : 125;
    const budget = Math.min(maxWait, 1550 - (performance.now() - started), expiresAt - Date.now() - 50);
    if (budget >= 15) {
      waited = true;
      await photoFor.waitFor(missing, budget);
    }
    if (expiresAt <= Date.now()) return "";
  }
  const photoPreviews = [];
  const seen = new Set();
  let photoChars = 0;
  const inlinePhotos = result.products.map((product, i) => {
    const data = prepared[i] || (waited && photoFor(product, i === 0 ? "first" : "small"));
    if (!data || photoChars + data.length > 64 * 1024) return;
    photoChars += data.length;
    const key = JSON.stringify([product.sku, product.image]);
    if (!seen.has(key)) photoPreviews.push({ sku: product.sku, image: product.image, card: i });
    seen.add(key);
    return data;
  });
  for (const page of starters?.pages || []) {
    const product = starters.offers[page.items[0]];
    if (!product?.image) continue;
    const key = JSON.stringify([product.sku, product.image]);
    if (seen.has(key)) continue;
    const data = photoFor(product, "first");
    if (data && photoChars + data.length <= 64 * 1024) {
      seen.add(key);
      photoPreviews.push({ sku: product.sku, image: product.image, data });
      photoChars += data.length;
    }
  }
  // Start the exact next page before the browser downloads the index. The same byte
  // budget covers this handoff, the current cards and the department starter photos.
  const nextPhotoOffers = [];
  if (snapshot && page * 12 < result.total) {
    const nextQuery = new URLSearchParams(params);
    nextQuery.set("page", String(page + 1));
    const next = selectCatalogPage(snapshot.index, "/api/catalog/products?" + nextQuery);
    for (const { sku, uom, image } of next.products) {
      if (!image || !uom) continue;
      nextPhotoOffers.push({ sku, uom, image });
      const key = JSON.stringify([sku, image]);
      if (seen.has(key)) continue;
      seen.add(key);
      const data = photoFor({ sku, uom, image }, "small", "ahead");
      if (data && photoChars + data.length <= 64 * 1024) {
        photoPreviews.push({ sku, image, data });
        photoChars += data.length;
      }
    }
  }
  const seed = { documentPath, apiPath, ...route, result, starters, photoPreviews, nextPhotoOffers, maxAgeMs: expiresAt - Date.now() };
  const cards = result.products.map((product, index) => {
    const target = "/products/" + encodeURIComponent(product.sku) + "?" + new URLSearchParams({ uom: product.uom });
    const inline = inlinePhotos[index];
    const src = inline || productPhotoUrl(product, 480);
    let responsive = "";
    if (!inline && src !== productPhotoUrl(product)) {
      const srcset = [160, 480, 960].map(width => productPhotoUrl(product, width).replaceAll(",", "%2C") + " " + width + "w").join(", ");
      responsive = ' srcset="' + escapeHtml(srcset) + '" sizes="' + cardSizes + '"';
    }
    const firstInline = Boolean(inline && index === 0);
    return '<article class="product-card"' + (inline ? ' data-catalog-inline-card' : '') + '><a class="product-card__image" href="' + escapeHtml(target) + '" aria-label="' + escapeHtml(product.name) +
      '"><img alt=""' + (inline ? ' data-catalog-photo="' + index + '"' + (index === 0 ? ' data-catalog-first-photo' : '') : '') + ' src="' + escapeHtml(src) + '"' + responsive + ' loading="' + (inline || index < 3 ? "eager" : "lazy") + '" decoding="' + (firstInline ? "sync" : "async") + '"></a>' +
      '<div class="product-card__body"><h3><a href="' + escapeHtml(target) + '">' + escapeHtml(product.name) +
      '</a></h3><p>' + escapeHtml(product.sku) + ' · ' + escapeHtml(product.uom) + '</p></div></article>';
  }).join("");
  const heading = route.category || route.label || "Commercial catalog";
  const listing = cards ? '<div class="product-grid">' + cards + '</div>'
    : '<p role="status">No matching offers on this catalog page.</p>';
  const menu = starters ? catalogDepartmentMenu(starters.departments.filter(d => d.itemGroups.length), documentPath) : "";
  // Template contents are HTML text, so quotes in the JSON need no entity encoding.
  const seedText = JSON.stringify(seed).replaceAll("&", "&amp;").replaceAll("<", "&lt;");
  return '<main data-catalog-preview class="shell section"><h1>' + escapeHtml(heading) + '</h1><div class="catalog-preview-layout">' + menu + listing + '</div>' +
    '</main><template id="catalog-initial-data">' + seedText + '</template>';
}
