import { quotationTracker } from "./quoteMeasurement.mjs";

// Keep the Google tag out of testing, sign-in and payment documents.
const tagId = "AW-16846924125";
const phoneAction = tagId + "/deZnCJqezsodEN3SnuE-";
const quoteAction = tagId + "/kgCXCJ2ezsodEN3SnuE-";
const origins = new Set(["https://greenleafpacific.com", "https://www.greenleafpacific.com"]);
const publicPath = /^\/(?:catalog(?:\/.*)?|products\/.+|(?:wooden-furniture|about|about-us|how-we-operate|privacy|privacy-policy|terms|terms-and-conditions|shipping|delivery|returns|refunds|cancellation|payment-security)\/?)?$/;
const recordQuote = quotationTracker("greenleaf.ads.confirmed-quotes.v1");
const documents = new WeakMap();

export function publicAdsPage(location) {
  return Boolean(location && origins.has(location.origin) && publicPath.test(location.pathname));
}

function pageParameters(location) {
  // The URL can contain a search, SKU, tracking parameter or account return reference.
  const path = location.pathname.startsWith("/products/") ? "/products/" :
    location.pathname.startsWith("/catalog/") ? "/catalog" : location.pathname;
  return { page_location: location.origin + path, page_referrer: "", page_title: "Green Leaf Pacific" };
}

export function installGoogleAds(win = globalThis.window) {
  if (!origins.has(win?.location?.origin) || documents.has(win)) return;
  // A document keeps its initial response CSP even when history changes its URL.
  const state = { publicPage: publicAdsPage(win.location), installed: false };
  documents.set(win, state);
  if (!state.publicPage) return;
  try {
    const doc = win.document;
    win.dataLayer ??= [];
    win.gtag ??= function () { win.dataLayer.push(arguments); };
    win.gtag("js", new Date());
    win.gtag("config", tagId, {
      ...pageParameters(win.location),
      send_page_view: false,
      allow_enhanced_conversions: false,
      allow_ad_personalization_signals: false
    });
    const script = doc.createElement("script");
    script.async = true;
    script.referrerPolicy = "no-referrer";
    script.src = "https://www.googletagmanager.com/gtag/js?id=" + tagId;
    doc.head.append(script);
    doc.addEventListener("click", event => {
      if (!event.isTrusted || !publicAdsPage(win.location)) return;
      const href = event.target?.closest?.("a[href]")?.getAttribute("href");
      if (href && /^tel:/i.test(href)) {
        try { win.gtag("event", "conversion", { send_to: phoneAction, ...pageParameters(win.location) }); }
        catch { /* A blocked tag must not interrupt a phone call. */ }
      }
    }, { capture: true, passive: true });
    state.installed = true;
  } catch { /* Measurement is optional when scripts or browser APIs are blocked. */ }
}

// A change in either direction requires the destination document and its own CSP.
export function needsFreshAdsDocument(location, win = globalThis.window) {
  const state = documents.get(win);
  return Boolean(state && origins.has(location?.origin) && state.publicPage !== publicAdsPage(location));
}

export function trackQuoteConversion(id, win = globalThis.window) {
  const state = documents.get(win);
  if (!state?.installed || !publicAdsPage(win.location)) return;
  recordQuote(win, id, () => {
    win.gtag("event", "conversion", { send_to: quoteAction, transaction_id: id, ...pageParameters(win.location) });
  });
}
