import { readFile, writeFile, mkdir } from "node:fs/promises";
import { catalogPreviewStyles } from "./catalog-preview-styles.mjs";
import { catalogDepartmentMenu } from "../api/catalog-preview.mjs";
import { websiteCategories } from "../src/data/websiteCategoriesSeed.mjs";
import { siteProfile, robotsText, sitemapXml, nginxForProfile } from "./site-profile.mjs";

const profile = siteProfile();
const [shell, nginx] = await Promise.all([
  readFile("dist/index.html", "utf8"), readFile("nginx.conf", "utf8")
]);
const indexedShell = shell.replace(/<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/gi, "")
  .replace("</head>", `<meta name="robots" content="${profile.robots}"><meta name="storefront-origin" content="${profile.publicSiteUrl}"></head>`);
const fallbackMenu = '<div data-catalog-fallback class="shell">' + catalogDepartmentMenu(websiteCategories) + '</div>';
const stylesheet = indexedShell.match(/<link rel="stylesheet" crossorigin href="(\/assets\/[A-Za-z0-9_-]+\.css)">/);
if (!stylesheet) throw new Error("Catalog stylesheet missing from Vite build");
const critical = catalogPreviewStyles(await readFile("dist" + stylesheet[1], "utf8"));
const appStyle = '<link rel="preload" as="style" data-catalog-app-style crossorigin href="' + stylesheet[1] + '">';
const catalogShell = indexedShell.replace(stylesheet[0], () => appStyle + "<style>" + critical + "</style>").replace('<div id="root"></div>',
  '<div id="root"><!--# include virtual="/internal/catalog-preview" -->' + fallbackMenu + '</div>')
  .replace("</body>", "<noscript>" + stylesheet[0] + "</noscript></body>");
const returnShell = indexedShell.replace(`<meta name="robots" content="${profile.robots}">`,
  '<meta name="robots" content="noindex, nofollow, noarchive">')
  .replace("<head>", '<head><meta name="referrer" content="no-referrer">');
await mkdir("dist/home", { recursive: true });
await mkdir("dist/payment", { recursive: true });
await mkdir("dist/catalog", { recursive: true });
await Promise.all([
  writeFile("dist/home/index.html", indexedShell.replace("</head>", `<link rel="canonical" href="${profile.publicSiteUrl}/"></head>`)),
  writeFile("dist/payment/index.html", returnShell),
  writeFile("dist/catalog/category.html", catalogShell),
  writeFile("dist/catalog/index.html", catalogShell.replace("</head>", `<link rel="canonical" href="${profile.publicSiteUrl}/catalog"></head>`)),
  writeFile("dist/index.html", indexedShell),
  writeFile("dist/robots.txt", robotsText(profile)),
  writeFile("dist/sitemap.xml", sitemapXml(profile)),
  writeFile("nginx.generated.conf", nginxForProfile(nginx, profile))
]);
console.log(`Site profile: ${profile.publicSiteUrl}; indexing ${profile.indexingEnabled ? "enabled" : "disabled"}`);
