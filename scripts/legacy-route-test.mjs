import assert from "node:assert/strict";
import express from "express";
import { displayItemName } from "../api/catalog-verified-content.mjs";
import { readFileSync } from "node:fs";
import { reviewedProductDescription, reviewedSpecSql } from "../api/reviewed-product-specs.mjs";
import { findCatalogReference, findPreviousOffer, installPublicNavigation, legacyDestination } from "../api/public-navigation.mjs";
for (const [url, destination] of [
  ["/foodservice/", "/catalog/kitchen-equipment"], ["/contact-us/", "/contact"],
  ["/my-account/", "/account"], ["/order-history/", "/previous-orders"],
  ["/furniture--outdoor/wooden-furniture/buffet/napkin-holder-2", "/wooden-furniture?id=103082"],
  ["/index.php?route=product/product&path=132_133_685&product_id=106098", "/wooden-furniture?id=106098"],
  ["/index.php?route=product/category&path=59_65", "/catalog/front-of-house"],
  ["/index.php?route=product/manufacturer/info&manufacturer_id=12", "/catalog?q=Vicrila"],
  ["/index.php?route=product/product&product_id=106281", "/products/ALT-AT-ST49FGA"],
  ["/index.php?route=product/product&product_id=107821", "/products/ONT-50BP-SUNDRIED"],
  ["/index.php?route=product/product&product_id=107822", "/products/ONT-55BP-Aged-Green"],
  ["/index.php?route=product/product&product_id=107824", "/products/ONT-55BP-SUNDRIED"],
  ["/m-series-gas-convection-oven", "/previous-products/106525"],
  ["/index.php?route=product/product&product_id=105069", "/previous-products/105069"],
  ["/amenity-tray---five-star", "/wooden-furniture?id=66449"],
  ["/index.php?route=product/product&product_id=106100", "/wooden-furniture?id=106100"],
  ["/unrelated/napkin-holder-2", null], ["/index.php?route=product/product&product_id=0", null]
]) {
  const parsed = new URL(url, "https://example.test");
  assert.equal(legacyDestination(parsed.pathname, parsed.searchParams), destination, url);
}
assert.equal(displayItemName("WIN-TMT-P2", "-40 To 82Â°C"), "-40 To 82°C");
assert.equal(displayItemName("WIN-TN43", '3.5"Â\u00a0Blade'), '3.5" Blade');
const oldCase = { target: "SAMPLE", targetUom: "48/Case" };
const pack = units => async (_, uom) => units.find(row => row.uom === uom);
assert.equal(await findPreviousOffer(oldCase, pack([{ sku: "SAMPLE", uom: "Each", name: "Pan - 48/Case" }])), null);
assert.equal(await findPreviousOffer(oldCase, pack([{ sku: "SAMPLE", uom: "Case", name: "Pan - 148/Case" }])), null);
assert.equal((await findPreviousOffer(oldCase, pack([{ sku: "SAMPLE", uom: "Case", name: "Pan - 48/Case" }]))).uom, "Case");
assert.equal((await findPreviousOffer(oldCase, pack([{ sku: "SAMPLE", uom: "48/Case" }]))).uom, "48/Case");
const specs = JSON.parse(readFileSync(new URL("../api/reviewed-product-specs.json", import.meta.url), "utf8"));
assert.equal(reviewedSpecSql(new Set(["image"])), "FALSE");
for (const [sku, , part, material] of specs) {
  assert.ok(reviewedProductDescription(sku).includes(part));
  assert.ok(reviewedProductDescription(sku).includes(material.toLowerCase()));
}
const app = express();
const loadItem = async (sku, options = {}) => {
  assert.equal(sku, "REW-3445745");
  return { sku, name: "Plate, round - $36.68", description: "White, 20cm, US$36.68", ...(options.withDetails ? { uom: "125/Case" } : {}),
    price: { amount: 36.68, currency: "FJD", uom: "125/Case" } };
};
assert.equal((await findCatalogReference(" rew-3445745 ", loadItem))?.sku, "REW-3445745");
assert.equal(await findCatalogReference("INTERNAL-UNKNOWN", () => assert.fail("private SKU lookup")), null);
const credentialedPhoto = new URL("https://example.test/private.jpg");
credentialedPhoto.username = "example";
const photoOffers = [
  { sku: "PHOTO-1", uom: "Each", image: "/files/single photo.jpg" },
  { sku: "PHOTO-1", uom: "Case", image: "/files/case photo, red.jpg" },
  { sku: "PHOTO-2", uom: "Each", image: "/image/catalog/plate.jpg" },
  { sku: "PHOTO-3", uom: "Each", image: "https://example.test/catalog/bowl.jpg" },
  { sku: "PHOTO-4", uom: "Each", image: credentialedPhoto.href },
  { sku: "PHOTO-5", uom: "Each", image: "/private/files/staff.jpg" },
  { sku: "PHOTO-6", uom: "Each", image: "/catalog-reviewed/../internal.png" }
];
const offerLookups = [];
const findOffer = async (sku, uom) => {
  offerLookups.push([sku, uom]);
  return photoOffers.find(offer => offer.sku === sku && (!uom || offer.uom === uom));
};
installPublicNavigation(app, async () => [], async () => [], findOffer, loadItem, async () => []);
const server = app.listen(0, "127.0.0.1");
try {
  await new Promise(resolve => server.once("listening", resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  for (const [query, expected] of [
    ["PHOTO-1", "/api/files/single%20photo.jpg?w=960"],
    ["PHOTO-1?uom=Case", "/api/files/case%20photo,%20red.jpg?w=960"],
    ["PHOTO-2", "/image/catalog/plate.jpg"],
    ["PHOTO-3", "https://example.test/catalog/bowl.jpg"]
  ]) {
    const originalLookups = offerLookups.length;
    const page = await fetch(base + "/products/" + query);
    assert.equal(offerLookups.length, originalLookups + 1, "published offer is read once");
    assert.equal(page.headers.get("x-accel-redirect"), "/__storefront_shell");
    assert.equal(page.headers.get("x-product-photo-preload"), "<" + expected + ">; rel=preload; as=image; fetchpriority=high");
  }
  for (const sku of ["PHOTO-1?uom=Unknown", "PHOTO-4", "PHOTO-5", "PHOTO-6", "MISSING-PHOTO"]) {
    const page = await fetch(base + "/products/" + sku);
    assert.equal(page.headers.get("x-product-photo-preload"), null);
    assert.equal(page.headers.get("x-accel-redirect"), sku === "MISSING-PHOTO" ? null : "/__storefront_shell");
  }
  const canonical = await fetch(base + "/products/rew-3445745?uom=125%2FCase", { redirect: "manual" });
  assert.equal(canonical.headers.get("location"), "/products/REW-3445745?uom=125%2FCase");
  assert.equal(canonical.headers.get("x-product-photo-preload"), null);
  // The archived keywords contain a line feed. Browsers strip it in a literal URL,
  // while a percent-encoded link preserves it until the router decodes the path.
  for (const [keyword, destination] of [
    ["set-of-3-two-tone-colored-glass-bowls--wood-tray---silver-with-purple--blue--and-yellow-interior--and\nwood--titanium-plated-glass---wood---1-case", "/products/GET-WB-012-SET"],
    ["shampoo-soap-dispenser---teak-grid-horizontal---walnut-color\nstainless-pump", "/products/SD-TG-004"]
  ]) {
    for (const spelling of [keyword, encodeURIComponent(keyword), keyword.replace("\n", "n")]) {
      const response = await fetch(new URL("/" + spelling, base), { redirect: "manual" });
      assert.equal(response.status, 301);
      assert.equal(response.headers.get("location"), destination);
    }
  }
  const sign = await fetch(base + "/furniture--outdoor/wooden-furniture/buffet/slippery%20when%20wet%20sign", {redirect:"manual"});
  assert.equal(sign.status, 200);
  const signPage = await sign.text();
  assert.match(signPage, /Slippery When Wet/);
  assert.match(signPage, /href="[/]wooden-furniture[?]id=102777"/);
  const contact = await fetch(base + "/products/REW-3445745");
  const contactText = await contact.text();
  assert.equal(contact.status, 200);
  assert.match(contactText, /Packaging: 125\/Case/);
  assert.doesNotMatch(contactText, /FJD|36\.68/);
  assert.match(contactText, /<h1>Plate, round<\/h1>/);
  assert.match(contactText, /White, 20cm/);
  assert.match(contactText, /Contact sales to confirm availability/);
  assert.doesNotMatch(contactText, /add to basket/i);
  const archive = await fetch(base + "/previous-products/105069");
  const archiveText = await archive.text();
  assert.match(archiveText, /Oval Cascading Bowl/);
  assert.match(archiveText, /Previous catalog reference GL-105069/);
  assert.match(archiveText, /subject=Availability%20of%20GL-105069/);
  assert.equal((await fetch(base + "/previous-products/0")).status, 404);
  for (const [spelling, expected] of [["tRaY","Tray"],["fow-a11","FOW-A11"],["win-kfp-123","WIN-KFP-123"]]) {
    const response = await fetch(base + "/products/" + spelling + "?uom=Each", { redirect: "manual" });
    assert.equal(response.status,301);
    assert.equal(response.headers.get("location"),"/products/" + expected + "?uom=Each");
  }
  const choices = await fetch(base + "/products/FOW-A11");
  const choiceText = await choices.text();
  assert.match(choiceText, /previous-products\/66449/);
  assert.match(choiceText, /previous-products\/106100/);
} finally {
  await new Promise(resolve => server.close(resolve));
}
console.log("Legacy routes and enquiry pages passed.");
