import { publicAdsPage } from "./googleAds.mjs";
import { quotationTracker } from "./quoteMeasurement.mjs";

const pixelId = "1379259778770731";
const installed = new WeakSet();
const recordLead = quotationTracker("greenleaf.meta.confirmed-quotes.v1");

// The vendor SDK observes the page address and referrer itself. Do not load
// it on account/payment documents, or measure URLs carrying private details.
function measurable(win) {
  if (!publicAdsPage(win?.location) || win.navigator?.globalPrivacyControl === true ||
      win.navigator?.doNotTrack === "1" || win.doNotTrack === "1") return false;
  const privateValue = /@|%40|[?#&](?:email|phone|contact|address|notes|token|key|password|session|code|reference|reset|verify)=/i;
  return !privateValue.test(win.location.href) && !privateValue.test(win.document.referrer || "");
}

export function installMetaPixel(win = globalThis.window) {
  if (!measurable(win) || installed.has(win)) return;
  try {
    // Standard asynchronous Pixel queue. Avoid automatic form, button and
    // history tracking; our event sources below know which operations succeeded.
    if (!win.fbq) {
      const fbq = function () {
        if (fbq.callMethod) fbq.callMethod.apply(fbq, arguments);
        else fbq.queue.push(arguments);
      };
      fbq.push = fbq;
      fbq.loaded = true;
      fbq.version = "2.0";
      fbq.queue = [];
      fbq.disablePushState = true;
      win.fbq = fbq;
      win._fbq ??= fbq;
      const script = win.document.createElement("script");
      script.async = true;
      script.referrerPolicy = "no-referrer";
      script.src = "https://connect.facebook.net/en_US/fbevents.js";
      win.document.head.append(script);
    }
    win.fbq("set", "autoConfig", false, pixelId);
    win.fbq("init", pixelId);
    win.fbq("trackSingle", pixelId, "PageView");
    installed.add(win);
  } catch { /* The shop still works if the browser blocks the pixel. */ }
}

export function trackProductEvent(event, sku, win = globalThis.window) {
  if (!installed.has(win) || !measurable(win) || !["ViewContent", "AddToCart"].includes(event) ||
      typeof sku !== "string" || !sku.trim()) return;
  try {
    win.fbq("trackSingle", pixelId, event, { content_type: "product", content_ids: [sku] });
  } catch { /* Tracking is optional. */ }
}

export function trackMetaLead(id, win = globalThis.window) {
  if (!installed.has(win) || !measurable(win)) return;
  recordLead(win, id, () => win.fbq("trackSingle", pixelId, "Lead", {}, { eventID: id }));
}
