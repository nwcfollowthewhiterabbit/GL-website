import { catalogRouteMap as publicCatalogRoutes } from "../src/lib/catalogNavigation.mjs";
import { productPhotoUrl } from "../src/lib/productPhoto.js";
import { woodDestination, woodProductPath, woodSkuPath, listWood } from "./wood-collection.mjs";
import { withoutEmbeddedPrices } from "./catalog-verified-content.mjs";
import { cachePublicRead } from "./public-read-cache.mjs";
import { readFileSync } from "node:fs";
import { getCatalogItemGroups, isCatalogFacetGroup } from "./catalog-service.mjs";
import { getWebsiteDepartments } from "./storefront-control-service.mjs";
import { sitemapXml } from "../scripts/site-profile.mjs";

const legacy = JSON.parse(readFileSync(new URL("./legacy-public-catalog.json", import.meta.url), "utf8"));
const uncoded = JSON.parse(readFileSync(new URL("./legacy-uncoded-products.json", import.meta.url), "utf8"));
const previouslyListed = JSON.parse(readFileSync(new URL("./previously-listed-skus.json", import.meta.url), "utf8"));
const enquiryCodes = new Map(previouslyListed.map(sku => [sku.toLowerCase(), sku]));
// These old codes were shared across products or packaging. Keep each historical page distinct.
const ambiguousCodes = new Set(["FOW-A11", "Tray", "WIN-KFP-123"]);
const conditionalTargets = new Map(JSON.parse(readFileSync(new URL("./legacy-sale-targets.json", import.meta.url), "utf8"))
  .map(([id, sku, uom]) => [id, { sku, uom }]));
const ids = new Map();
const aliases = new Map();
const previousProducts = new Map();
const ambiguousProducts = new Map();
const categoryAliases = new Set();
for (const [kind, rows] of Object.entries(legacy)) {
  for (const [id, value, keywords, title, currentSku] of rows) {
    const replacement = kind === "products" ? conditionalTargets.get(id) : null;
    const target = replacement?.sku;
    const archiveId = kind === "products" && !currentSku && (ambiguousCodes.has(value) || target) ? id : null;
    const record = { kind, value: currentSku || value, title, archiveId, target, targetUom: replacement?.uom };
    if (kind === "products") record.wood = woodProductPath(id);
    ids.set(kind + ":" + id, record);
    if (kind === "products") {
      if (!record.archiveId) {
        previousProducts.set(value, record);
        enquiryCodes.set(value.toLowerCase(), record.value);
        enquiryCodes.set(record.value.toLowerCase(), record.value);
      }
      if (ambiguousCodes.has(value)) {
        const entries = ambiguousProducts.get(value) || [];
        entries.push(record);
        ambiguousProducts.set(value, entries);
      }
      if (target) {
        enquiryCodes.set(target.toLowerCase(), target);
        if (!ambiguousCodes.has(value)) {
          previousProducts.set(value, record);
          enquiryCodes.set(value.toLowerCase(), target);
        }
      }
      if (currentSku) previousProducts.set(currentSku, record);
    }
    for (const keyword of keywords) {
      aliases.set(keyword.toLowerCase(), record);
      if (kind === "categories") categoryAliases.add(keyword.toLowerCase());
    }
  }
}

// Preserve the spelling of historical codes even when their destination is another SKU or a choice of listings.
const archiveSpellings = new Map([...previousProducts.keys(), ...ambiguousProducts.keys()].map(code => [code.toLowerCase(), code]));

for (const [id, keywords, title] of uncoded) {
  const record = { kind: "products", archiveId: id, title };
  ids.set("products:" + id, record);
  for (const keyword of keywords) {
    if (!aliases.has(keyword.toLowerCase())) aliases.set(keyword.toLowerCase(), record);
  }
}

const previousPages = new Map(Object.entries({
  "/contact-us": "/contact", "/order-history": "/previous-orders", "/my-account": "/account",
  "/simpleregister": "/account", "/login": "/account", "/about_us": "/about-us",
  "/add-return": "/returns", "/sitemap": "/catalog", "/brands": "/catalog#brands"
}));
const previousActions = new Map(Object.entries({
  "account/account": "/account", "account/login": "/account", "account/register": "/account",
  "account/order": "/previous-orders", "account/forgotten": "/account",
  "information/contact": "/contact", "information/sitemap": "/catalog", "common/home": "/"
}));
function destination(record) {
  if (record.archiveId) return "/previous-products/" + record.archiveId;
  return record.kind === "products" ? "/products/" + encodeURIComponent(record.value) : record.value;
}

export async function findCatalogReference(query, loadVisibleItem) {
  if (typeof query !== "string") return null;
  const sku = enquiryCodes.get(query.trim().toLowerCase());
  if (!sku) return null;
  const item = await loadVisibleItem(sku);
  return item?.sku === sku ? item : null;
}

export function legacyDestination(path, query) {
  const wood = woodDestination(path, query);
  if (wood) return wood;
  const key = path.toLowerCase().replace(/\/+$/, "");
  if (previousPages.has(key)) return previousPages.get(key);
  if (key === "/index.php") {
    const action = query.get("route");
    if (previousActions.has(action)) return previousActions.get(action);
    const routes = {
      "product/product": ["products", query.get("product_id")],
      "product/category": ["categories", query.get("path")?.split("_").at(-1)],
      "product/manufacturer/info": ["manufacturers", query.get("manufacturer_id")]
    };
    const pair = Object.hasOwn(routes, action) && routes[action];
    const record = pair && ids.get(pair.join(":"));
    return record ? destination(record) : null;
  }
  const parts = key.split("/").filter(Boolean);
  if (!parts.length || !parts.slice(0, -1).every(part => categoryAliases.has(part))) return null;
  const record = aliases.get(parts.at(-1));
  if (record?.wood) return record.wood;
  return record ? destination(record) : null;
}

export async function findPreviousOffer(record, loadProduct) {
  if (!loadProduct || !record.targetUom) return null;
  const offer = await loadProduct(record.target, record.targetUom);
  if (offer?.sku === record.target && offer.uom === record.targetUom) return offer;
  const caseCount = /^(\d+)\/Case$/.exec(record.targetUom);
  if (!caseCount) return null;
  const byCase = await loadProduct(record.target, "Case");
  if (byCase?.sku !== record.target || byCase.uom !== "Case") return null;
  const printedCount = /\b(\d+)\s*\/\s*case\s*$/i.exec(byCase.name);
  return printedCount?.[1] === caseCount[1] ? byCase : null;
}

// Serialize the exact image URL used by the product page before placing it in
// an HTTP Link value. Ignore unsupported catalog sources and placeholder art.
function productPhotoPreload(product) {
  const src = productPhotoUrl(product, 960);
  if (!src || /[\u0000-\u001f\u007f<>\\]/.test(src)) return null;
  let href;
  try {
    if (/^https:\/\//i.test(src)) {
      const url = new URL(src);
      if (url.username || url.password) return null;
      href = url.href;
    } else {
      const url = new URL(src, "https://storefront.invalid");
      if (!src.startsWith("/") || url.origin !== "https://storefront.invalid"
          || !/^\/(?:api\/files|catalog-reviewed|image)\//.test(url.pathname)) return null;
      href = url.pathname + url.search + url.hash;
    }
  } catch { return null; }
  return "<" + href + ">; rel=preload; as=image; fetchpriority=high";
}

export function escapeHtml(text) {
  return String(text).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function informationPage(res, status, title, description, { sku, account, uom, reference, choices = [], specifications } = {}) {
  const heading = withoutEmbeddedPrices(title) || sku || "Product information";
  const subject = [sku, reference].filter(Boolean).join(" / ");
  const mail = "mailto:buy@greenleafpacific.com" + (subject ? "?subject=" + encodeURIComponent("Availability of " + subject) : "");
  res.status(status).set("X-Robots-Tag", "noindex, follow").type("html").send(
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<meta name="robots" content="noindex, follow"><link rel="stylesheet" href="/store-information.css">'
    + '<title>' + escapeHtml(heading) + ' | Green Leaf Pacific</title></head><body><header><a href="/"><img src="/legacy/greenleaf-logo.png" alt="">Green Leaf Pacific</a></header>'
    + '<main><h1>' + escapeHtml(heading) + '</h1>' + (sku ? '<p>SKU ' + escapeHtml(sku) + '</p>' : '')
    + (choices.length ? '<ul>' + choices.map(choice => '<li><a href="' + escapeHtml(destination(choice)) + '">' + escapeHtml(withoutEmbeddedPrices(choice.title) || choice.value) + '</a></li>').join('') + '</ul>' : '')
    + (reference ? '<p>Previous catalog reference ' + escapeHtml(reference) + '</p>' : '')
    + (specifications ? '<p>' + escapeHtml(withoutEmbeddedPrices(specifications)) + '</p>' : '')
    + (uom ? '<p>Packaging: ' + escapeHtml(uom) + '</p>' : '')
    + '<p>' + escapeHtml(withoutEmbeddedPrices(description)) + '</p><p><a href="' + escapeHtml(mail) + '">Email Green Leaf sales</a> · <a href="tel:+6796702222">+679 670 2222</a></p>'
    + '<p>4, Nippon Complex, Nadi Backroad, Nadi, Fiji</p><nav><a href="/catalog">Browse the current catalog</a>'
    + (account ? '<a href="/account">Open customer account</a>' : '') + '</nav></main></body></html>'
  );
}

export function catalogRouteMap(groups, departments) {
  // Keep historically public department/group URLs reachable. Only selectable facets can supply offers.
  const selectable = publicCatalogRoutes(groups.filter(isCatalogFacetGroup), departments);
  const reachable = publicCatalogRoutes(groups.filter(group => group.showOnStorefront && group.itemCount > 0), departments, { includeLegacy: true });
  for (const [path, entry] of reachable) {
    if (!selectable.has(path)) selectable.set(path, { ...entry, selectable: false });
  }
  return selectable;
}

export const getCatalogRoutes = cachePublicRead(async () => {
  const [groups, { departments }] = await Promise.all([getCatalogItemGroups(), getWebsiteDepartments()]);
  return catalogRouteMap(groups, departments);
}, 15_000);

export async function categoryPaths() {
  return [...(await getCatalogRoutes()).keys()];
}

function cachedSet(load) {
  return cachePublicRead(async () => new Set(await load()), 300_000);
}

export function installPublicNavigation(app, loadPublishedSkus, loadCategoryPaths = categoryPaths, loadProduct, loadVisibleItem = async () => null, loadWood = listWood) {
  const published = cachedSet(loadPublishedSkus);
  // getCatalogRoutes already owns route freshness. A second TTL could hide a newly published URL.
  const categories = async () => new Set(await loadCategoryPaths());
  app.get(/^\/catalog\/.+/, async (req, res) => {
    try {
      if ((await categories()).has(req.path.replace(/\/+$/, ""))) return res.set("X-Accel-Redirect", "/__catalog_shell").end();
      return informationPage(res, 404, "Category not found", "Browse the catalog to see the current departments and product groups.");
    } catch {
      return res.status(503).set("Retry-After", "30").end();
    }
  });
  app.get("/sitemap.xml", async (req, res) => {
    // Nginx replaces this header with the validated build origin for the site it serves.
    const origin = req.get("X-Storefront-Origin") || process.env.STORE_PUBLIC_URL;
    try {
      const [items, groups] = await Promise.all([published(), categories()]);
      const urls = [...groups, ...[...items].map(sku => "/products/" + encodeURIComponent(sku)), ...(await loadWood()).map(p => woodProductPath(p.id))];
      res.set("Cache-Control", "public, max-age=300").type("application/xml")
        .send(sitemapXml({ publicSiteUrl: new URL(origin).origin }, urls));
    } catch {
      res.status(503).set("Retry-After", "30").end();
    }
  });
  app.get("/contact", (_req, res) => informationPage(res, 200, "Contact Green Leaf", "Contact our Nadi sales team for availability, quotations, delivery or help with an order."));
  app.get("/previous-orders", (_req, res) => informationPage(res, 200, "Orders from the previous website", "For an order placed on our previous website, contact sales with your order number and the email used to order. To track quotations placed on this website, sign in to your customer account.", { account: true }));
  app.get("/previous-products/:id", async (req, res) => {
    const wood = woodProductPath(req.params.id);
    if (wood) return res.redirect(302, wood);
    const record = ids.get("products:" + req.params.id);
    if (!record?.archiveId) return informationPage(res, 404, "Product not found", "Search the catalog or contact sales for help identifying this item.");
    if (record.target) {
      try {
        const offer = await findPreviousOffer(record, loadProduct);
        if (offer) return res.redirect(302, "/products/" + encodeURIComponent(offer.sku) + "?" + new URLSearchParams({ uom: offer.uom }));
        const item = await findCatalogReference(record.target, loadVisibleItem);
        if (item) return informationPage(res, 200, record.title, "Contact sales using the current item code " + item.sku + " to confirm packaging and availability.", { sku: record.value, reference: "GL-" + record.archiveId });
      } catch {
        return res.status(503).set("Retry-After", "30").end();
      }
    }
    return informationPage(res, 200, record.title, "This product appeared in our previous catalog. Contact sales for current availability and packaging.", { sku: record.value, reference: "GL-" + record.archiveId });
  });
  app.get("/products/:sku", async (req, res) => {
    const sku = req.params.sku;
    try {
      const uom = new URL(req.originalUrl, "http://localhost").searchParams.get("uom")?.trim() || "";
      const canonical = enquiryCodes.get(sku.toLowerCase());
      if (canonical && canonical !== sku && canonical.toLowerCase() === sku.toLowerCase()) {
        const query = uom ? "?" + new URLSearchParams({ uom }) : "";
        return res.redirect(301, "/products/" + encodeURIComponent(canonical) + query);
      }
      const offer = loadProduct ? await loadProduct(sku, uom) : null;
      if (offer?.sku === sku) {
        const preload = productPhotoPreload(offer);
        if (preload) res.set("X-Product-Photo-Preload", preload);
        return res.set("X-Accel-Redirect", "/__storefront_shell").end();
      }
      // A stale unit link still opens the published product shell, where the
      // client displays its normal unavailable-unit state. Do not hint another offer.
      const publishedWithoutOffer = loadProduct
        ? uom && (await loadProduct(sku))?.sku === sku
        : (await published()).has(sku);
      if (publishedWithoutOffer) return res.set("X-Accel-Redirect", "/__storefront_shell").end();
      const archived = archiveSpellings.get(sku.toLowerCase());
      if (archived && archived !== sku && !previousProducts.has(sku) && !ambiguousProducts.has(sku)) {
        const query = uom ? "?" + new URLSearchParams({ uom }) : "";
        return res.redirect(301, "/products/" + encodeURIComponent(archived) + query);
      }
      const record = previousProducts.get(sku);
      const choices = ambiguousProducts.get(sku);
      if (choices?.length) return informationPage(res, 200, "Previous catalog listings", "Select the product or packaging from the previous catalog.", { sku, choices });
      if (woodSkuPath(sku)) return res.redirect(302, woodSkuPath(sku));
      if (record?.target) return res.redirect(302, destination(record));
      if (record && record.value !== sku) return res.redirect(301, destination(record));
      const item = await findCatalogReference(sku, code => loadVisibleItem(code, { withDetails: true }));
      if (item) {
        const message = "Contact sales to confirm availability, packaging and the quantity for your quotation.";
        return informationPage(res, 200, item.name || item.sku, message, { sku: item.sku, uom: item.uom, specifications: item.description });
      }
      if (record) return informationPage(res, 200, record.title || sku, "This item appeared in our previous catalog. Contact sales with this item code for availability or a current alternative.", { sku });
      return informationPage(res, 404, "Product not found", "Search the catalog or contact our team for help identifying this item.");
    } catch {
      return res.status(503).set("Retry-After", "30").end();
    }
  });
  app.use((req, res, next) => {
    if (!["GET", "HEAD"].includes(req.method) || req.path.startsWith("/api/")) return next();
    const url = new URL(req.originalUrl, "http://localhost");
    let path;
    try { path = decodeURIComponent(url.pathname); } catch { return res.sendStatus(400); }
    const to = legacyDestination(path, url.searchParams);
    // The old shop reused a wet-floor sign URL for an engraved No Smoking sign.
    // A visitor following the text of the link may need the original design.
    if (to === woodProductPath("102777") && /\/slippery when wet sign\/*$/i.test(path)) {
      return informationPage(res, 200, "Which sign do you need?",
        "This old link mentioned a Slippery When Wet sign. Contact sales for that wording or another custom design. The current listing is for a No Smoking sign.",
        { choices: [{kind:"page", value:to, title:"View the engraved No Smoking sign"}] });
    }
    if (to) return res.redirect(301, to);
    return informationPage(res, 404, "Page not found", "Use the current catalog or contact Green Leaf to find the page you need.");
  });
}
