import cors from "cors";
import { woodCollectionResponse, woodDetails, woodMedia } from "./wood-collection.mjs";
import "dotenv/config";
import express from "express";
import { accountPrices, publicPrices } from "./trade-prices.mjs";
import { bannerImageHandler } from "./banner-image.mjs";
import { createHash } from "node:crypto";
import { cardPreviewsHandler } from "./catalog-card-previews.mjs";
import { firstCatalogPhoto } from "./catalog-first-photos.mjs";
import { featuredPhotoData, publishedImageHandler, serveImage } from "./product-photo.mjs";
import {
  isPublishedProductImage,
  getPublishedCatalogSkus,
  getVisibleItemReference,
  getCatalogDiagnostics,
  getCatalogFacetInfo,
  getCatalogItemGroups,
  isCatalogFacetGroup,
  getCatalogQualityReport,
  getCatalogProductBySku,
  getRelatedCatalogProducts,
  getCatalogPageSnapshot,
  getCatalogProducts,
  getCatalogSuggestions,
  getFeaturedCatalogProducts
} from "./catalog-service.mjs";
import { browseIndexResponse, readBrowseSnapshot } from "./browse-index.mjs";
import { cartRecommendations, validCartSkus } from "./cart-related.mjs";
import { catalogPreview } from "./catalog-preview.mjs";
import { findCatalogReference, getCatalogRoutes, installPublicNavigation } from "./public-navigation.mjs";
import { pingErpDb, startApiPool } from "./erpnext-db.mjs";
import { legacySyncRules } from "./legacy-sync-rules.mjs";
import { assertWebsiteMigrationsApplied, websiteMigrationIds } from "./migrations/runner.mjs";
import {
  logEvent,
  metricsText,
  recordPaymentOutcome,
  requestMetrics
} from "./observability.mjs";
import { createQuoteRequest, getRecentWebsiteQuotes } from "./quote-service.mjs";
import { accountHistoryPage, accountHistoryResult } from "./account-history.mjs";
import { installPaymentRoutes } from "./payment-routes.mjs";
import { getPaymentConfig } from "./payment-service.mjs";
import {
  createPaymentSessionForAccount, paymentStatusForAccount, reconcilePaymentForAccount,
  processWindcaveNotification
} from "./payment-orchestration-service.mjs";
import {
  getEnabledBannerImage,
  getWebsiteBanners,
  getWebsiteCatalogs,
  getWebsiteCustomerCornerSettings,
  getWebsiteDepartments,
  getWebsiteManufacturers
} from "./storefront-control-service.mjs";
import {
  applyStorefrontFallbackPolicy,
  createStorefrontDiagnostics
} from "./storefront-fallback-policy.mjs";
import {
  ACCOUNT_SESSION_COOKIE,
  accountSessionCookieOptions,
  authenticateAccountPassword,
  disableWebsiteCustomerAccess,
  enableWebsiteCustomerAccess,
  endAccountSession,
  getAccountInvoiceDetail,
  getAccountOrderDetail,
  getAccountQuotationDetail,
  getVerifiedAccountSession,
  getCustomerInvoicesForAccount,
  getCustomerOrdersForAccount,
  getCustomerQuotesForAccount,
  getCustomerProfileForAccount,
  getWebsiteCustomerAccessList,
  isAccountLoginAvailable,
  linkWebsiteCustomerAccess,
  setWebsiteCustomerPassword
} from "./account-service.mjs";
import {
  JSON_BODY_OPTIONS,
  accountLoginLimiter,
  accountSelfServiceLimiter,
  adminLimiter,
  catalogLimiter,
  woodMediaLimiter,
  corsOptions,
  fileProxyLimiter,
  paymentNotificationLimiter,
  paymentSessionLimiter,
  quoteRequestLimiter,
  requireAdminToken
} from "./security.mjs";
import { accountSelfServiceConfig, requestAccountEmail, completeAccountEmail } from "./account-self-service.mjs";
import { cachePublicRead } from "./public-read-cache.mjs";

const app = express();
const port = Number(process.env.API_PORT || 3000);

function csvCell(value) {
  return `"${String(value ?? "").replaceAll('"', '""')}"`;
}

function qualityReportCsv(report) {
  const header = ["Level", "Name", "Total", "Ready", "Missing image", "Missing price", "Incomplete description"];
  const row = (level, name, item) => [
    level,
    name,
    item.total,
    item.ready,
    item.missingImage,
    item.missingPrice,
    item.incompleteDescription
  ].map(csvCell).join(",");
  return [
    header.map(csvCell).join(","),
    row("Summary", "All products", report.summary),
    ...report.byItemGroup.map((item) => row("Item Group", item.item_group, item)),
    ...report.byBrand.map((item) => row("Brand", item.brand, item))
  ].join("\n");
}

app.disable("x-powered-by");
app.set("trust proxy", 2);
app.use(cors(corsOptions));
app.use(requestMetrics);
installPaymentRoutes(app, {
  getPaymentConfig, getVerifiedAccountSession, tagAccountResponse, createPaymentSessionForAccount,
  processWindcaveNotification, paymentStatusForAccount, reconcilePaymentForAccount,
  recordPaymentOutcome, logEvent, paymentNotificationLimiter, paymentSessionLimiter
});

app.use(express.json(JSON_BODY_OPTIONS));
app.use(["/api/account", "/api/quote-requests"], (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  next();
});
app.use("/api/account/login", accountLoginLimiter);
app.use("/api/account/register", accountSelfServiceLimiter);
app.use("/api/account/password-reset", accountSelfServiceLimiter);
app.use("/api/catalog", catalogLimiter);
app.use("/api/storefront", catalogLimiter);
app.use("/api/files", fileProxyLimiter);
app.use("/api/quote-requests", quoteRequestLimiter);
app.use("/api/admin", adminLimiter, requireAdminToken);
app.use("/api/sync", adminLimiter, requireAdminToken);

function serviceFailure(res, code, error, status = 503) {
  logEvent("error", "api_request_failed", {
    code,
    cause: error?.code || error?.name || "unknown"
  });
  if (res.headersSent) {
    res.destroy();
    return;
  }
  if (error?.code === "catalog_busy") {
    res.set("Cache-Control", "no-store").set("Retry-After", "5").status(503).json({ error: "catalog_busy" });
    return;
  }
  res.status(status).json({ error: code });
}

app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    service: "green-leaf-integration-api",
    migrations: websiteMigrationIds()
  });
});

app.get("/api/admin/health", async (_req, res) => {
  let erpnextDbReachable = false;
  try {
    erpnextDbReachable = await pingErpDb();
  } catch {
    erpnextDbReachable = false;
  }
  res.json({
    ok: true,
    erpnextConfigured: Boolean(process.env.ERPNEXT_API_KEY && process.env.ERPNEXT_API_SECRET),
    erpnextDbReachable
  });
});

app.get("/api/admin/metrics", (_req, res) => {
  res.type("text/plain; version=0.0.4").send(metricsText());
});

const publishedCatalogSkus = cachePublicRead(getPublishedCatalogSkus, 60_000);

app.get("/api/catalog/summary", async (_req, res) => {
  try {
    const [skus, groups, brands, featured] = await Promise.all([
      publishedCatalogSkus(), getCatalogItemGroups(), getWebsiteManufacturers(), getFeaturedCatalogProducts()
    ]);
    const categories = groups.filter(group => group.showOnStorefront && group.itemCount > 0).map(group => group.name);
    res.json({
      stats: { erpnext: { items: skus.length, itemGroups: categories.length } },
      categories,
      manufacturers: brands.manufacturers.map(brand => brand.name),
      featuredProducts: featured.products
    });
  } catch (error) {
    serviceFailure(res, "erpnext_catalog_unavailable", error);
  }
});

app.get("/api/catalog/browse-index", browseIndexResponse());
app.post("/api/catalog/card-previews", cardPreviewsHandler());

async function catalogPage(query) {
  const snapshot = await getCatalogPageSnapshot(query);
  const { result } = snapshot;
  const { q, category, categories, featured } = query;
  const searchedCode = typeof q === "string" && q.trim().toLowerCase();
  if (searchedCode && result.page === 1 && !category && !categories && !featured
    && !result.products.some(product => product.sku.toLowerCase() === searchedCode)) {
    const reference = await findCatalogReference(q, getVisibleItemReference);
    if (reference && !result.products.some(product => product.sku === reference.sku)) result.reference = reference;
  }
  return snapshot;
}

app.get("/internal/catalog-preview", catalogLimiter, async (req, res) => {
  res.set("Cache-Control", "no-store").type("html");
  let timeout;
  try {
    const documentPath = req.get("X-Catalog-Document") || "";
    const deadline = new Promise(resolve => { timeout = setTimeout(() => resolve(""), 1800); });
    const preview = catalogPreview(documentPath, getCatalogRoutes, catalogPage, readBrowseSnapshot, firstCatalogPhoto);
    res.send(await Promise.race([preview, deadline]));
  } catch {
    res.end();
  } finally {
    clearTimeout(timeout);
  }
});

app.get(["/api/catalog/products", "/api/catalog/search"], async (req, res) => {
  try {
    const { result } = await catalogPage(req.query);
    res.json(result);
  } catch (error) {
    serviceFailure(res, "erpnext_catalog_unavailable", error);
  }
});

app.get("/api/catalog/facets", async (_req, res) => {
  try {
    const [itemGroups, facets] = await Promise.all([getCatalogItemGroups(), getCatalogFacetInfo()]);
    res.json({
      itemGroups: itemGroups.filter(isCatalogFacetGroup),
      rules: facets.storefrontRules,
      topGroups: facets.topGroups
    });
  } catch (error) {
    serviceFailure(res, "erpnext_catalog_facets_unavailable", error);
  }
});

app.get("/api/catalog/diagnostics", async (_req, res) => {
  try {
    res.json(await getCatalogDiagnostics());
  } catch (error) {
    serviceFailure(res, "erpnext_catalog_diagnostics_unavailable", error);
  }
});

app.get("/api/catalog/suggestions", async (req, res) => {
  try {
    const q = String(req.query.q || "").trim();
    const limit = Math.min(Math.max(Number.parseInt(String(req.query.limit || "8"), 10) || 8, 1), 12);
    res.json({ suggestions: await getCatalogSuggestions(q, limit) });
  } catch (error) {
    serviceFailure(res, "erpnext_catalog_suggestions_unavailable", error);
  }
});

app.get("/api/storefront/departments", async (_req, res) => {
  try {
    res.json(applyStorefrontFallbackPolicy(await getWebsiteDepartments(), "departments"));
  } catch (error) {
    serviceFailure(res, "erpnext_website_departments_unavailable", error);
  }
});

const bannerImage = bannerImageHandler(getEnabledBannerImage);
app.get("/api/storefront/banners/:id/image", async (req, res) => {
  try {
    await bannerImage(req, res);
  } catch (error) {
    serviceFailure(res, "erpnext_banner_image_unavailable", error);
  }
});

app.get("/api/storefront/banners", async (_req, res) => {
  try {
    res.json(applyStorefrontFallbackPolicy(await getWebsiteBanners(), "banners"));
  } catch (error) {
    serviceFailure(res, "erpnext_website_banners_unavailable", error);
  }
});

app.get("/api/storefront/catalogs", async (_req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    res.json(applyStorefrontFallbackPolicy(await getWebsiteCatalogs(), "catalogs"));
  } catch (error) {
    serviceFailure(res, "erpnext_website_catalogs_unavailable", error);
  }
});

app.get("/api/storefront/manufacturers", async (_req, res) => {
  try {
    res.json(applyStorefrontFallbackPolicy(await getWebsiteManufacturers(), "manufacturers"));
  } catch (error) {
    serviceFailure(res, "erpnext_website_manufacturers_unavailable", error);
  }
});

app.get("/api/storefront/customer-corner", async (_req, res) => {
  try {
    const result = await getWebsiteCustomerCornerSettings();
    result.settings.loginEnabled = result.settings.loginEnabled && isAccountLoginAvailable();
    res.json(applyStorefrontFallbackPolicy(result, "customerCorner"));
  } catch (error) {
    serviceFailure(res, "erpnext_customer_corner_settings_unavailable", error);
  }
});

app.get("/api/storefront/diagnostics", async (_req, res) => {
  try {
    const [departments, banners, catalogs, manufacturers, customerCorner] = await Promise.all([
      getWebsiteDepartments(),
      getWebsiteBanners(),
      getWebsiteCatalogs(),
      getWebsiteManufacturers(),
      getWebsiteCustomerCornerSettings()
    ]);
    res.json(createStorefrontDiagnostics({ departments, banners, catalogs, manufacturers, customerCorner }));
  } catch (error) {
    serviceFailure(res, "erpnext_storefront_diagnostics_unavailable", error);
  }
});

app.get("/api/catalog/product", async (req, res) => {
  try {
    const sku = String(req.query.sku || "").trim();
    if (!sku) {
      res.status(400).json({ error: "sku_required" });
      return;
    }

    const product = await getCatalogProductBySku(sku, String(req.query.uom || "").trim());
    if (!product) {
      res.status(404).json({ error: "product_not_found" });
      return;
    }
    res.json({ product });
  } catch (error) {
    serviceFailure(res, "erpnext_catalog_unavailable", error);
  }
});

app.post("/api/catalog/cart-related", async (req, res) => {
  res.set("Cache-Control", "no-store");
  const skus = req.body?.skus;
  if (!validCartSkus(skus)) return res.status(400).json({ error: "invalid_cart_skus" });
  try {
    const { index } = await readBrowseSnapshot();
    res.json({ products: await cartRecommendations(skus, index.products) });
  } catch (error) {
    serviceFailure(res, "erpnext_related_products_unavailable", error);
  }
});

app.get("/api/catalog/related", async (req, res) => {
  try {
    const sku = String(req.query.sku || "").trim();
    const limit = Math.min(Math.max(Number.parseInt(String(req.query.limit || "4"), 10) || 4, 1), 12);
    if (!sku) {
      res.status(400).json({ error: "sku_required" });
      return;
    }

    const products = await getRelatedCatalogProducts(sku, limit);
    if (!products) {
      res.status(404).json({ error: "product_not_found" });
      return;
    }
    res.json({ products });
  } catch (error) {
    serviceFailure(res, "erpnext_related_products_unavailable", error);
  }
});

app.get("/api/catalog/home-featured", async (_req, res) => {
  try {
    const result = await getFeaturedCatalogProducts(8);
    res.set("Cache-Control", "private, no-cache, must-revalidate");
    if (result.source !== "erp_website_featured_product") return res.json({ source: result.source, products: [] });
    const products = result.products.slice(0, 4);
    const cards = products.map(product => ({ ...product }));
    // Slow or missing photographs must never hold up the whole home page.
    let timer;
    const deadline = new Promise(resolve => { timer = setTimeout(resolve, 400); });
    try {
      await Promise.race([deadline, Promise.all(cards.map(async card => {
        try {
          const preview = await featuredPhotoData(card, isPublishedProductImage);
          if (preview) card.homePreview = preview;
        } catch { /* The browser can still use the normal product photograph. */ }
      }))]);
      return res.json({ source: result.source, products: cards });
    } finally {
      clearTimeout(timer);
    }
  } catch (error) {
    serviceFailure(res, "erpnext_catalog_unavailable", error);
  }
});

app.get("/api/catalog/featured", async (req, res) => {
  try {
    const limit = Math.min(Math.max(Number.parseInt(String(req.query.limit || "8"), 10) || 8, 1), 24);
    res.json(await getFeaturedCatalogProducts(limit));
  } catch (error) {
    serviceFailure(res, "erpnext_featured_products_unavailable", error);
  }
});

app.get("/api/catalog/products/:sku", async (req, res) => {
  try {
    const product = await getCatalogProductBySku(req.params.sku, String(req.query.uom || "").trim());
    if (!product) {
      res.status(404).json({ error: "product_not_found" });
      return;
    }
    res.json({ product });
  } catch (error) {
    serviceFailure(res, "erpnext_catalog_unavailable", error);
  }
});

app.get("/api/catalog/item-groups", async (_req, res) => {
  try {
    res.json({ itemGroups: await getCatalogItemGroups() });
  } catch (error) {
    serviceFailure(res, "erpnext_item_groups_unavailable", error);
  }
});

app.get("/api/wooden-furniture", catalogLimiter, async (req, res) => {
  try {
    res.set("Cache-Control", "no-store");
    if (req.query.id === undefined) {
      const {products, maxAge} = await woodCollectionResponse(req.query.cards === "1");
      return res.set("Cache-Control", `private, max-age=${maxAge}, must-revalidate`).json({products});
    }
    const id = req.query.id;
    const product = (await woodDetails([id])).get(id);
    return product ? res.set("Cache-Control", "private, no-cache, must-revalidate").json({product}) : res.status(404).json({error:"product_not_found"});
  } catch (error) {
    serviceFailure(res, "erpnext_catalog_unavailable", error);
  }
});

app.get("/api/wooden-furniture/media/:id/:key", woodMediaLimiter, async (req,res) => {
  try {
    res.set("Cache-Control", "no-store");
    const asset = await woodMedia(req.params.id, req.params.key);
    if (!asset) return res.status(404).end();
    if (asset.preview) return res.sendFile(asset.preview, {cacheControl:false, headers:{"Cache-Control":`private, max-age=${asset.maxAge}, must-revalidate`}});
    return await serveImage(asset.filename, res);
  } catch (error) {
    serviceFailure(res, "erpnext_file_unavailable", error, 404);
  }
});

const productPhoto = publishedImageHandler(isPublishedProductImage);
app.get("/api/files/:filename", async (req, res) => {
  try {
    return await productPhoto(req, res);
  } catch (error) {
    if (res.headersSent) return res.destroy();
    serviceFailure(res, "erpnext_file_unavailable", error, 404);
  }
});

app.post("/api/quote-requests", async (req, res) => {
  try {
    const session = await getVerifiedAccountSession(req);
    if (!session) return res.status(401).json({ mode: "validation_failed", error: "not_authenticated" });
    const result = await createQuoteRequest(req.body || {}, session);
    const status = result.mode === "validation_failed" ? 422 : result.mode === "created" ? 201 : 200;
    res.status(status).json(result);
  } catch (error) {
    serviceFailure(res, "erpnext_quote_unavailable", error);
  }
});

// This opaque response tag keeps one tab from combining two cookie sessions.
// It is never accepted as a credential.
function tagAccountResponse(res, session) {
  const scope = createHash("sha256").update(JSON.stringify(["account-view", session.token, session.customer])).digest("base64url");
  res.setHeader("X-Account-Scope", scope);
}

for (const [kind, loader] of Object.entries({
  quotes: getCustomerQuotesForAccount, orders: getCustomerOrdersForAccount, invoices: getCustomerInvoicesForAccount
})) {
  app.get(`/api/account/${kind}`, async (req, res) => {
    try {
      const session = await getVerifiedAccountSession(req);
      if (!session) return res.status(401).json({ error: "not_authenticated" });
      tagAccountResponse(res, session);
      const page = accountHistoryPage(req.query);
      const rows = await loader(session, page.limit + 1, page.offset);
      res.json(accountHistoryResult(kind, rows, page));
    } catch (error) {
      serviceFailure(res, `erpnext_account_${kind}_unavailable`, error);
    }
  });
}

app.get("/api/catalog/prices", catalogLimiter, async (_req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    res.json(await publicPrices(readBrowseSnapshot));
  } catch (error) {
    serviceFailure(res, "catalog_prices_unavailable", error);
  }
});

app.get("/api/account/prices", catalogLimiter, async (req, res) => {
  try {
    const session = await getVerifiedAccountSession(req);
    if (!session) return res.status(401).json({ error: "not_authenticated" });
    tagAccountResponse(res, session);
    res.json(await accountPrices(session, readBrowseSnapshot));
  } catch (error) {
    serviceFailure(res, "account_prices_unavailable", error);
  }
});

app.get("/api/account/config", (_req, res) => {
  res.json(accountSelfServiceConfig());
});

for (const [route, purpose] of [["register", "register"], ["password-reset", "reset"]]) {
  app.post(`/api/account/${route}/request`, async (req, res) => {
    try {
      const result = await requestAccountEmail(purpose, req.body?.email);
      res.status(result.ok ? 200 : result.error === "self_service_unavailable" ? 503 : 400).json(result);
    } catch (error) {
      serviceFailure(res, "account_service_unavailable", error);
    }
  });
  app.post(`/api/account/${route}/complete`, async (req, res) => {
    try {
      const { sessionToken, ...result } = await completeAccountEmail(purpose, req.body || {});
      if (sessionToken) res.cookie(ACCOUNT_SESSION_COOKIE, sessionToken, accountSessionCookieOptions(req));
      if (result.ok && purpose === "reset") res.clearCookie(ACCOUNT_SESSION_COOKIE, { ...accountSessionCookieOptions(req), maxAge: undefined });
      const status = result.ok ? 200 : result.error === "self_service_unavailable" ? 503 :
        ["account_already_exists", "customer_access_unavailable"].includes(result.error) ? 409 : 400;
      res.status(status).json(result);
    } catch (error) {
      serviceFailure(res, "account_service_unavailable", error);
    }
  });
}

app.post("/api/account/login", async (req, res) => {
  try {
    const result = await authenticateAccountPassword(req.body?.email, req.body?.password);
    if (!result.ok) {
      res.status(result.error === "account_login_unavailable" ? 503 : 401).json(result);
      return;
    }
    res.cookie(ACCOUNT_SESSION_COOKIE, result.token, accountSessionCookieOptions(req));
    res.json({ ok: true, email: result.email, expiresAt: result.expiresAt });
  } catch {
    res.status(503).json({ ok: false, error: "account_login_failed" });
  }
});

app.get("/api/account/session", async (req, res) => {
  const session = await getVerifiedAccountSession(req);
  if (!session) {
    res.status(401).json({ error: "not_authenticated" });
    return;
  }

  try {
    tagAccountResponse(res, session);
    const [profile, quotes, orders, invoices] = await Promise.all([
      getCustomerProfileForAccount(session),
      getCustomerQuotesForAccount(session, 20),
      getCustomerOrdersForAccount(session, 20),
      getCustomerInvoicesForAccount(session, 20)
    ]);
    res.json({ account: { email: session.email, profile, quotes, orders, invoices } });
  } catch (error) {
    serviceFailure(res, "erpnext_account_unavailable", error);
  }
});

app.get("/api/account/invoices/:name", async (req, res) => {
  const session = await getVerifiedAccountSession(req);
  if (!session) {
    res.status(401).json({ error: "not_authenticated" });
    return;
  }

  try {
    tagAccountResponse(res, session);
    const invoice = await getAccountInvoiceDetail(session, req.params.name);
    if (!invoice) {
      res.status(404).json({ error: "invoice_not_found" });
      return;
    }
    res.json({ invoice });
  } catch (error) {
    serviceFailure(res, "erpnext_account_invoice_detail_unavailable", error);
  }
});

app.get("/api/account/quotes/:name", async (req, res) => {
  const session = await getVerifiedAccountSession(req);
  if (!session) {
    res.status(401).json({ error: "not_authenticated" });
    return;
  }

  try {
    tagAccountResponse(res, session);
    const quote = await getAccountQuotationDetail(session, req.params.name);
    if (!quote) {
      res.status(404).json({ error: "quote_not_found" });
      return;
    }
    res.json({ quote });
  } catch (error) {
    serviceFailure(res, "erpnext_account_quote_detail_unavailable", error);
  }
});

app.get("/api/account/orders/:name", async (req, res) => {
  const session = await getVerifiedAccountSession(req);
  if (!session) {
    res.status(401).json({ error: "not_authenticated" });
    return;
  }

  try {
    tagAccountResponse(res, session);
    const order = await getAccountOrderDetail(session, req.params.name);
    if (!order) {
      res.status(404).json({ error: "order_not_found" });
      return;
    }
    res.json({ order });
  } catch (error) {
    serviceFailure(res, "erpnext_account_order_detail_unavailable", error);
  }
});

app.post("/api/account/logout", async (req, res) => {
  try {
    await endAccountSession(req);
  } catch (error) {
    return serviceFailure(res, "account_logout_unavailable", error);
  }
  res.clearCookie(ACCOUNT_SESSION_COOKIE, {
    ...accountSessionCookieOptions(req),
    maxAge: undefined
  });
  res.json({ ok: true });
});

app.get("/api/sync/status", (_req, res) => {
  res.json({
    mode: "prepared",
    sourceSystems: {
      opencart: "local dump/container discovered",
      erpnext: process.env.ERPNEXT_BASE_URL || "not configured"
    },
    inboundToStorefront: ["Item", "Item Group", "Item Price", "Bin", "Website Item", "Customer Price List"],
    outboundToErpnext: ["Lead", "Customer", "Quotation", "Sales Order", "Issue"],
    legacyRules: {
      catalogPriceList: legacySyncRules.catalog.defaults.priceList,
      quoteTarget: legacySyncRules.quote.targetDoctype,
      idempotencyMarker: legacySyncRules.quote.idempotency.newMarker
    },
    pending: ["API credentials", "field mapping approval", "initial full sync dry run"]
  });
});

app.get("/api/sync/legacy-rules", (_req, res) => {
  res.json(legacySyncRules);
});

app.get("/api/admin/catalog-diagnostics", async (_req, res) => {
  try {
    res.json(await getCatalogDiagnostics());
  } catch (error) {
    serviceFailure(res, "erpnext_catalog_diagnostics_unavailable", error);
  }
});

app.get("/api/admin/catalog-quality-report", async (_req, res) => {
  try {
    res.json(await getCatalogQualityReport());
  } catch (error) {
    serviceFailure(res, "erpnext_catalog_quality_report_unavailable", error);
  }
});

app.get("/api/admin/catalog-quality-report.csv", async (_req, res) => {
  try {
    const report = await getCatalogQualityReport();
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="green-leaf-catalog-quality-${report.generatedAt.slice(0, 10)}.csv"`);
    res.send(qualityReportCsv(report));
  } catch (error) {
    serviceFailure(res, "erpnext_catalog_quality_report_unavailable", error);
  }
});

app.get("/api/admin/recent-quotes", async (req, res) => {
  try {
    res.json({ quotes: await getRecentWebsiteQuotes(req.query.limit) });
  } catch (error) {
    serviceFailure(res, "erpnext_recent_quotes_unavailable", error);
  }
});

app.get("/api/admin/customer-access", async (req, res) => {
  try {
    res.json({ customers: await getWebsiteCustomerAccessList({ q: req.query.q, limit: req.query.limit }) });
  } catch (error) {
    serviceFailure(res, "erpnext_customer_access_unavailable", error);
  }
});

app.post("/api/admin/customer-access/link", async (req, res) => {
  try {
    const result = await linkWebsiteCustomerAccess(req.body || {});
    res.status(result.ok ? 200 : 400).json(result);
  } catch (error) {
    serviceFailure(res, "erpnext_customer_access_link_unavailable", error);
  }
});

app.post("/api/admin/customer-access/password", async (req, res) => {
  try {
    const result = await setWebsiteCustomerPassword(req.body || {});
    res.status(result.ok ? 200 : 400).json(result);
  } catch (error) {
    serviceFailure(res, "erpnext_customer_password_update_unavailable", error);
  }
});

app.post("/api/admin/customer-access/disable", async (req, res) => {
  try {
    const result = await disableWebsiteCustomerAccess(req.body?.email);
    res.status(result.ok ? 200 : 400).json(result);
  } catch (error) {
    serviceFailure(res, "erpnext_customer_access_disable_unavailable", error);
  }
});

app.post("/api/admin/customer-access/enable", async (req, res) => {
  try {
    const result = await enableWebsiteCustomerAccess(req.body?.email);
    res.status(result.ok ? 200 : 400).json(result);
  } catch (error) {
    serviceFailure(res, "erpnext_customer_access_enable_unavailable", error);
  }
});

installPublicNavigation(app, publishedCatalogSkus, undefined, getCatalogProductBySku, getVisibleItemReference);

startApiPool();
await assertWebsiteMigrationsApplied();
app.listen(port, () => {
  readBrowseSnapshot.startWarmup();
  logEvent("info", "api_started", { port, migrations: websiteMigrationIds() });
});
