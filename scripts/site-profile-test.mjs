import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { catalogPreviewStyles } from "./catalog-preview-styles.mjs";
import { siteProfile, robotsText, sitemapXml, nginxForProfile } from "./site-profile.mjs";
import { quoteTransactionDate } from "../api/quote-service.mjs";

await import("./legacy-route-test.mjs");
await import("./catalog-navigation-test.mjs");
await import("./catalog-preview-test.mjs");
await import("./browse-index-test.mjs");

// The no-JavaScript catalog keeps the same responsive rules and native links.
const previewStyle = catalogPreviewStyles([
  ':root{--ink:#222}body{color:var(--ink)}.product-card,.other{display:flex}',
  '@media (max-width:680px){.product-card__image img[src$="missing.svg"]{object-fit:contain}.checkout{display:grid}}',
  '@media print{.payment{display:block}}@font-face{font-family:Catalog;src:url(/font.woff2)}'
].join(""));
assert.match(previewStyle, /:root\{--ink/);
assert.match(previewStyle, /\.product-card\{display:flex/);
assert.match(previewStyle, /@media \(max-width:680px\).*missing\.svg.*object-fit:contain/);
assert.doesNotMatch(previewStyle, /@font-face/);
assert.doesNotMatch(previewStyle, /\.other|\.checkout|@media print|\.payment/);

const testing = siteProfile({});
assert.equal(testing.publicSiteUrl, "https://testing.greenleafpacific.com");
assert.equal(testing.indexingEnabled, false);
assert.match(robotsText(testing), /Disallow: \/\n/);
assert.match(sitemapXml(testing), /https:\/\/testing\.greenleafpacific\.com\/how-we-operate/);

const production = siteProfile({ PUBLIC_SITE_URL: "https://greenleafpacific.com/", SITE_INDEXING_ENABLED: "true" });
assert.equal(production.publicSiteUrl, "https://greenleafpacific.com");
assert.equal(production.indexingEnabled, true);
assert.match(robotsText(production), /Disallow: \/api\//);
assert.match(robotsText(production), /Sitemap: https:\/\/greenleafpacific\.com\/sitemap.xml/);
assert.doesNotMatch(robotsText(production), /Disallow: \/\n/);
assert.doesNotMatch(sitemapXml(production), /testing\./);
assert.match(sitemapXml(production), /<loc>https:\/\/greenleafpacific\.com\/<\/loc>/);
const nginx = await readFile(new URL("../nginx.conf", import.meta.url), "utf8");
assert.match(nginxForProfile(nginx, production), /default "index, follow"/);
assert.match(nginxForProfile(nginx, testing), /default "noindex, nofollow, noarchive"/);
for (const origin of ["javascript:alert(1)", "https://greenleafpacific.com/path", "https://greenleafpacific.com/?x=1"]) {
  assert.throws(() => siteProfile({ PUBLIC_SITE_URL: origin }));
}
const userInfoUrl = new URL("https://greenleafpacific.com");
userInfoUrl.username = "invalid-user-info";
assert.throws(() => siteProfile({ PUBLIC_SITE_URL: userInfoUrl.href }));
assert.throws(() => siteProfile({ SITE_INDEXING_ENABLED: "true" }));
assert.throws(() => siteProfile({ PUBLIC_SITE_URL: "http://greenleafpacific.com", SITE_INDEXING_ENABLED: "true" }));
assert.throws(() => siteProfile({ SITE_INDEXING_ENABLED: "yes" }));

assert.equal(quoteTransactionDate(new Date("2026-11-17T11:59:59Z"), "Pacific/Fiji"), "2026-11-17");
assert.equal(quoteTransactionDate(new Date("2026-11-17T12:00:00Z"), "Pacific/Fiji"), "2026-11-18");
assert.equal(quoteTransactionDate(new Date("2028-02-28T12:00:00Z"), "Pacific/Fiji"), "2028-02-29");
assert.equal(quoteTransactionDate(new Date("2026-11-17T12:00:00Z"), "UTC"), "2026-11-17");
assert.throws(() => quoteTransactionDate(new Date(), "Invalid/TimeZone"));
console.log("Production/testing site profiles and ERP local-date boundaries passed.");

assert.ok(nginxForProfile(nginx, production).includes('~^/(payment/|api/payments/) "noindex, nofollow, noarchive"'));
assert.ok(nginx.includes("add_header X-Robots-Tag $storefront_robots always"));
assert.ok(robotsText(production).includes("Disallow: /payment/"));
assert.ok(!sitemapXml(production).includes("/payment/"));
