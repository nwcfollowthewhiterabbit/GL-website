import { merchant } from "../src/data/merchant.mjs";
import { siteProfile } from "./site-profile.mjs";

const baseUrl = (process.env.SMOKE_BASE_URL || "http://localhost:8080").replace(/\/+$/, "");
const profile = siteProfile({
  PUBLIC_SITE_URL: process.env.SMOKE_PUBLIC_SITE_URL || process.env.PUBLIC_SITE_URL,
  SITE_INDEXING_ENABLED: process.env.SMOKE_INDEXING_ENABLED || process.env.SITE_INDEXING_ENABLED || "false"
});
const catalogQuery = String(process.env.SMOKE_CATALOG_QUERY || "Bath").trim();

async function readJson(path, options) {
  const response = await fetch(`${baseUrl}${path}`, options);
  const text = await response.text();

  if (!response.ok) {
    throw new Error(`${path} returned ${response.status}: ${text.slice(0, 240)}`);
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${path} did not return JSON: ${text.slice(0, 240)}`);
  }
}

async function readText(path) {
  const response = await fetch(`${baseUrl}${path}`);
  const text = await response.text();

  if (!response.ok) {
    throw new Error(`${path} returned ${response.status}: ${text.slice(0, 240)}`);
  }

  return text;
}

async function expectStatus(path, expectedStatuses, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, options);
  const expected = Array.isArray(expectedStatuses) ? expectedStatuses : [expectedStatuses];
  if (!expected.includes(response.status)) {
    const text = await response.text();
    throw new Error(`${path} returned ${response.status}, expected ${expected.join("/")}: ${text.slice(0, 240)}`);
  }
  return response;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function assertContentOrDeclaredFallback(resource, items, label) {
  assert(
    items.length > 0 || resource.fallback?.degraded === true,
    `${label} returned no content without declaring a degraded fallback`
  );
}

async function main() {
  const health = await readJson("/health");
  assert(health.ok, "Health endpoint is not ok");
  assert(!("erpnextConfigured" in health), "Public health endpoint exposes configuration state");

  const paymentConfig = await readJson("/api/payments/config");
  assert(paymentConfig.provider === "windcave", "Windcave is not the configured payment provider");
  assert(paymentConfig.integration === "hosted_payment_page", "Unexpected payment integration method");
  assert(paymentConfig.currency === "FJD", "Unexpected payment currency");
  assert(paymentConfig.cardDataHandledBy === "windcave", "Card data handling is not delegated to Windcave");
  assert(paymentConfig.enabled === false, "Testing payments should remain disabled before UAT credentials are installed");
  assert(paymentConfig.environment === "unconfigured", "Unconfigured gateway should not report a live environment");

  const catalog = await readJson(`/api/catalog/products?page=1&pageSize=2&q=${encodeURIComponent(catalogQuery)}`);
  assert(Array.isArray(catalog.products), "Catalog products response is invalid");
  assert(catalog.products.length > 0, "Catalog search returned no products");
  const forbidden = new Set(["price", "rate", "amount", "priceList", "priceMode", "currency", "price_list_rate"]);
  function checkPublicCatalog(value) {
    if (!value || typeof value !== "object") return;
    for (const [key, child] of Object.entries(value)) {
      assert(!forbidden.has(key), `Public catalog exposed ${key}`);
      checkPublicCatalog(child);
    }
  }
  checkPublicCatalog(catalog);
  const compatibilitySearch = await readJson(`/api/catalog/search?q=${encodeURIComponent(catalog.products[0].sku)}`);
  assert(compatibilitySearch.products.some(product => product.sku === catalog.products[0].sku), "Legacy catalog search missed ERP SKU");
  checkPublicCatalog(compatibilitySearch);


  const departments = await readJson("/api/storefront/departments");
  assert(Array.isArray(departments.departments), "Website departments response is invalid");
  assert(typeof departments.source === "string", "Website departments source is missing");

  const banners = await readJson("/api/storefront/banners");
  assert(Array.isArray(banners.banners), "Website banners response is invalid");
  assert(typeof banners.source === "string", "Website banners source is missing");

  const websiteCatalogs = await readJson("/api/storefront/catalogs");
  assert(Array.isArray(websiteCatalogs.catalogs), "Website catalogs response is invalid");
  assertContentOrDeclaredFallback(websiteCatalogs, websiteCatalogs.catalogs, "Website catalogs");
  assert(typeof websiteCatalogs.source === "string", "Website catalogs source is missing");

  const websiteManufacturers = await readJson("/api/storefront/manufacturers");
  assert(Array.isArray(websiteManufacturers.manufacturers), "Website manufacturers response is invalid");
  const customerCorner = await readJson("/api/storefront/customer-corner");
  assert(customerCorner.settings?.title, "Customer corner settings response is invalid");
  assert(typeof customerCorner.settings.loginEnabled === "boolean", "Customer account login state is invalid");
  assertContentOrDeclaredFallback(
    websiteManufacturers,
    websiteManufacturers.manufacturers,
    "Website manufacturers"
  );
  assert(typeof websiteManufacturers.source === "string", "Website manufacturers source is missing");

  const product = await readJson(`/api/catalog/product?sku=${encodeURIComponent(catalog.products[0].sku)}`);
  assert(product.product?.sku === catalog.products[0].sku, "Product endpoint returned the wrong SKU");

  const related = await readJson(`/api/catalog/related?sku=${encodeURIComponent(catalog.products[0].sku)}&limit=4`);
  assert(Array.isArray(related.products), "Related products response is invalid");

  const featured = await readJson("/api/catalog/featured?limit=4");
  assert(Array.isArray(featured.products), "Featured products response is invalid");
  assert(featured.products.length > 0, "Featured products returned no products");
  [product, related, featured].forEach(checkPublicCatalog);

  const productPage = await readText(`/products/${encodeURIComponent(catalog.products[0].sku)}`);
  assert(productPage.includes('<div id="root"></div>'), "Product route did not return the SPA shell");

  // ERP can retire a group independently of a storefront release.
  const departmentPaths = departments.departments.map(({ id }) => {
    assert(typeof id === "string" && /^[a-z0-9-]+$/.test(id), "Invalid public department slug");
    return "/catalog/" + id;
  });
  assert(departmentPaths.length > 0, "No published departments to check");
  for (const path of departmentPaths) {
    const categoryPage = await readText(path);
    assert(categoryPage.includes('<div id="root"></div>'), `${path} did not return the SPA shell`);
  }
  await expectStatus("/catalog/gl-web-e2e-missing-department", 404);

  const accountPage = await readText("/account");
  assert(accountPage.includes('<div id="root"></div>'), "Account route did not return the SPA shell");

  const operationsPage = await readText("/how-we-operate");
  assert(operationsPage.includes("One connected operation behind every Green Leaf order"), "How We Operate copy is not server-rendered");
  assert(operationsPage.includes('href="https://rabbitsystems.net/cases/ecommerce-erp-sync"'), "Implementation attribution link is missing");
  assert(operationsPage.includes(`rel="canonical" href="${profile.publicSiteUrl}/how-we-operate"`), "How We Operate canonical is missing");
  assert(operationsPage.includes('"@type":"WebPage"'), "How We Operate structured data is missing");
  assert((operationsPage.match(/<h1[ >]/g) || []).length === 1, "How We Operate must have exactly one server-rendered H1");

  const aboutPage = await readText("/about-us");
  assert(aboutPage.includes('href="/how-we-operate"'), "About Us does not link to How We Operate");

  const diagnostics = await readJson("/api/catalog/diagnostics");
  assert(Array.isArray(diagnostics.storefrontRules?.excludedGroups), "Public catalog diagnostics are invalid");
  checkPublicCatalog(diagnostics);

  for (const outcome of ["approved", "declined", "cancelled"]) {
    const response = await expectStatus("/payment/" + outcome, 200, { redirect: "manual" });
    assert(/no-store/i.test(response.headers.get("cache-control")), "Return page must not be cached");
    assert(/noindex/i.test(response.headers.get("x-robots-tag")), "Return page must not be indexed");
    assert(response.headers.get("referrer-policy") === "no-referrer", "Return URL could leak in a referrer");
    const shell = await response.text();
    assert(shell.includes('id="root"') && shell.includes('name="referrer" content="no-referrer"'), "Missing private return shell");
  }
  const status = await expectStatus("/api/payments/status", 401);
  assert(/no-store/i.test(status.headers.get("cache-control")), "Account status must be private");
  await expectStatus("/api/payments/notification", 405, { method: "HEAD" });
  const corner = await readJson("/api/storefront/customer-corner");
  assert(!/70% deposit/i.test(JSON.stringify(corner)), "Obsolete deposit promise in customer settings");
  const disclosures = {
    "/privacy": ["session cookie", "store account", "hashes"],
    "/terms": [merchant.registeredName, merchant.companyNumber, merchant.tin, merchant.address, merchant.phone, merchant.email, "Fiji dollars (FJD)", "selling unit", "VAT", "handling"],
    "/shipping": ["within two days", "do not accept requests for delivery outside Fiji", "collect in Fiji"],
    "/returns": ["cancelling an order", "refund arrangements", "only to a voluntary return", "sale and clearance items", "original payment method"],
    "/payment-security": ["No online payment is taken", "confirmed quotation or invoice", "Cash customers pay immediately", "approved trade account terms", "Windcave", "3-D Secure", "HTTPS", "Fiji dollars (FJD)"]
  };
  for (const [policyPath, terms] of Object.entries(disclosures)) {
    const policyPage = await readText(policyPath);
    assert(policyPage.includes(`rel="canonical" href="${profile.publicSiteUrl}${policyPath}"`), `Wrong canonical for ${policyPath}`);
    assert((policyPage.match(/<h1[ >]/g) || []).length === 1, `Missing unique heading on ${policyPath}`);
    for (const term of terms) assert(policyPage.includes(term), `Missing ${term} in initial HTML on ${policyPath}`);
  }

  const robots = await readText("/robots.txt");
  assert(profile.indexingEnabled ? !/^Disallow: \/$/m.test(robots) : /^Disallow: \/$/m.test(robots), "Robots policy does not match deployment profile");
  if (profile.indexingEnabled) assert(robots.includes(`Sitemap: ${profile.publicSiteUrl}/sitemap.xml`), "Production sitemap declaration is missing");
  const sitemap = await readText("/sitemap.xml");
  assert(sitemap.includes(`${profile.publicSiteUrl}/catalog`), "Sitemap origin does not match deployment profile");
  assert(sitemap.includes("/payment-security"), "Policy sitemap is incomplete");
  assert(sitemap.includes("/how-we-operate"), "How We Operate is missing from the sitemap");
  for (const path of departmentPaths) {
    assert(sitemap.includes(`<loc>${profile.publicSiteUrl}${path}</loc>`), `${path} missing from sitemap`);
  }

  await expectStatus("/api/account/quotes?email=patch.fields%40example.com", 401);
  const incompleteOrderResponse = await expectStatus("/api/quote-requests", 401, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ customer: { email: "buyer@example.com" }, lines: [{ sku: catalog.products[0].sku, qty: 1 }] })
  });
  const incompleteOrder = await incompleteOrderResponse.json();
  assert(incompleteOrder.error === "not_authenticated", "Quote API accepted an anonymous request");
  const accountConfig = await readJson("/api/account/config");
  assert(typeof accountConfig.registrationEnabled === "boolean", "Registration availability is missing");
  if (process.env.SMOKE_SELF_SERVICE_ENABLED === "true") {
    assert(accountConfig.registrationEnabled && accountConfig.passwordResetEnabled, "Customer self-service is unavailable");
  }
  await expectStatus("/api/account/orders?offset=20", 401);
  await expectStatus("/api/account/invoices?offset=20", 401);
  const loginResponse = await expectStatus("/api/account/login", customerCorner.settings.loginEnabled ? 401 : 503, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "patch.fields@example.com", password: "Invalid-password-123" })
  });
  const loginResult = await loginResponse.json();
  assert(
    customerCorner.settings.loginEnabled ? loginResult.error === "invalid_credentials" : loginResult.error === "account_login_unavailable",
    "Customer account login availability is inconsistent"
  );
  await expectStatus("/api/admin/recent-quotes?limit=2", [401, 404]);
  await expectStatus("/api/admin/catalog-quality-report", [401, 404]);
  await expectStatus("/api/admin/customer-access?limit=2", [401, 404]);
  await expectStatus("/api/sync/status", [401, 404]);

  if (process.env.ADMIN_API_TOKEN) {
    const qualityReport = await readJson("/api/admin/catalog-quality-report", {
      headers: { Authorization: `Bearer ${process.env.ADMIN_API_TOKEN}` }
    });
    assert(qualityReport.summary?.ready > 0, "Catalog quality report has no publication-ready products");
    assert(Array.isArray(qualityReport.byItemGroup) && qualityReport.byItemGroup.length > 0, "Catalog quality report has no item-group breakdown");
    assert(Array.isArray(qualityReport.byBrand) && qualityReport.byBrand.length > 0, "Catalog quality report has no brand breakdown");
  }

  const hostileCorsResponse = await fetch(`${baseUrl}/api/catalog/summary`, {
    headers: { Origin: "https://invalid-origin.example" }
  });
  assert(!hostileCorsResponse.headers.get("access-control-allow-origin"), "Untrusted CORS origin was allowed");

  const pageResponse = await fetch(`${baseUrl}/catalog`);
  for (const header of ["content-security-policy", "strict-transport-security", "x-content-type-options", "x-frame-options", "x-robots-tag"]) {
    assert(pageResponse.headers.get(header), `Missing security header: ${header}`);
  }
  assert(pageResponse.headers.get("x-robots-tag") === profile.robots, "Indexing header does not match deployment profile");

  console.log("Smoke checks passed");
  console.log(`- Payment path: ${paymentConfig.provider} ${paymentConfig.integration}, ${paymentConfig.status}`);
  console.log(`- Catalog search products: ${catalog.products.length} of ${catalog.total}`);
  console.log(`- Website departments source: ${departments.source}`);
  console.log(`- Website banners source: ${banners.source}`);
  console.log(`- Website catalogs source: ${websiteCatalogs.source}, ${websiteCatalogs.catalogs.length} downloads`);
  console.log(`- Website manufacturers source: ${websiteManufacturers.source}, ${websiteManufacturers.manufacturers.length} logos`);
  console.log(`- Customer corner source: ${customerCorner.source}`);
  console.log(`- Product route SKU: ${product.product.sku}`);
  console.log(`- Related products: ${related.products.length}`);
  console.log(`- Featured products: ${featured.products.length} from ${featured.source}`);
  console.log("- Category route shell: ok");
  console.log("- Server-rendered editorial routes, canonical and structured data: ok");
  console.log("- Policy routes and static compliance files: ok");
  console.log("- Account, admin and sync route protection: ok");
  console.log("- CORS and security headers: ok");
}

main().catch((error) => {
  console.error(`Smoke checks failed: ${error.message}`);
  process.exitCode = 1;
});
