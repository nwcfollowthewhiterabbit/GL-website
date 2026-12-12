import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createQuoteRequest } from "../src/lib/api.ts";
import { installGoogleAds, needsFreshAdsDocument, trackQuoteConversion } from "../src/lib/googleAds.mjs";

const origin = "https://greenleafpacific.com";
const quoteAction = "AW-16846924125/kgCXCJ2ezsodEN3SnuE-";
const phoneAction = "AW-16846924125/deZnCJqezsodEN3SnuE-";
const newId = () => "GLQ-" + randomUUID();

function browser(url = origin, data = new Map()) {
  const scripts = [], listeners = [];
  const win = {
    location: new URL(url),
    document: {
      createElement(tagName) { assert.equal(tagName, "script"); return {}; },
      head: { append(node) { scripts.push(node); } },
      addEventListener(type, listener, options) { listeners.push({ type, listener, options }); }
    },
    localStorage: {
      getItem(key) { return data.get(key) ?? null; },
      setItem(key, value) { data.set(key, value); },
      removeItem(key) { data.delete(key); }
    }
  };
  const events = () => Array.from(win.dataLayer ?? [], row => [...row]).filter(row => row[0] === "event").map(row => row[2]);
  return { win, data, events, scripts, listeners };
}

test("only public HTTPS documents on the production origins install one tag and listener", () => {
  for (const url of ["https://www.greenleafpacific.com/catalog/kitchen", origin + "/?utm_source=sentinel#secret",
                     origin + "/products/CODE?uom=Case", origin + "/wooden-furniture", origin + "/privacy"]) {
    const { win, scripts, listeners } = browser(url);
    installGoogleAds(win);
    installGoogleAds(win);
    assert.equal(scripts.length, 1);
    assert.equal(scripts[0].src, "https://www.googletagmanager.com/gtag/js?id=AW-16846924125");
    assert.equal(scripts[0].async, true);
    assert.equal(scripts[0].referrerPolicy, "no-referrer");
    assert.equal(listeners.length, 1);
    assert.deepEqual(listeners[0].options, { capture: true, passive: true });
    const config = win.dataLayer[1];
    assert.deepEqual([config[0], config[1]], ["config", "AW-16846924125"]);
    assert.equal(config[2].send_page_view, false);
    assert.equal(config[2].allow_ad_personalization_signals, false);
    assert.equal(config[2].allow_enhanced_conversions, false);
    assert.doesNotMatch(JSON.stringify(config[2]), /sentinel|secret|uom=|CODE/);
  }
  for (const url of ["https://testing.greenleafpacific.com/", "https://stage.greenleafpacific.com/",
    "https://greenleafpacific.com.example.org/", "http://greenleafpacific.com/", origin + ":7443/",
    ...["/account#register", "/payment/approved?session=secret", "/api/quote-requests", "/checkout", "/unknown"].map(p => origin + p)]) {
    const { win, scripts, listeners } = browser(url);
    installGoogleAds(win);
    trackQuoteConversion(newId(), win);
    assert.equal(scripts.length + listeners.length, 0);
    assert.equal(win.dataLayer, undefined);
    assert.equal(needsFreshAdsDocument(win.location, win), false);
  }
});

test("private and public navigation compare the destination with the original document, including popstate", () => {
  for (const [initial, target] of [["/account", "/catalog"], ["/products/CHAIR", "/account"], ["/payment/declined", "/"]]) {
    const { win, scripts } = browser(origin + initial);
    installGoogleAds(win);
    const initialTagCount = initial.startsWith("/products/") ? 1 : 0;
    assert.equal(scripts.length, initialTagCount);
    const destination = new URL(target, origin);
    assert.equal(needsFreshAdsDocument(destination, win), true, "push/replace requires a document before URL change");
    win.location = destination;
    installGoogleAds(win);
    assert.equal(scripts.length, initialTagCount, "same-document history cannot change the initial CSP");
    assert.equal(needsFreshAdsDocument(win.location, win), true, "popstate observes the new URL in the old document");
    const next = browser(destination.href);
    installGoogleAds(next.win);
    assert.equal(needsFreshAdsDocument(next.win.location, next.win), false);
    assert.equal(next.scripts.length, initialTagCount ? 0 : 1);
  }
  const staging = browser("https://testing.greenleafpacific.com/account");
  installGoogleAds(staging.win);
  assert.equal(needsFreshAdsDocument(new URL("/catalog", staging.win.location), staging.win), false);
});

test("phone event follows a real telephone link without blocking navigation or including the number", () => {
  const { win, listeners, events } = browser(origin + "/catalog/active?email=sentinel#private");
  installGoogleAds(win);
  const click = (href, isTrusted = true) => listeners[0].listener({
    isTrusted, target: { closest: selector => selector === "a[href]" && { getAttribute: () => href } },
    preventDefault() { assert.fail("must not delay navigation"); }
  });
  click("https://example.com");
  click("tel:+999123456789", false);
  click("tel:+999123456789");
  assert.deepEqual(events(), [{ send_to: phoneAction, page_location: origin + "/catalog", page_referrer: "", page_title: "Green Leaf Pacific" }]);
  for (const path of ["/account", "/payment/declined"]) {
    win.location = new URL(path, origin);
    assert.equal(needsFreshAdsDocument(win.location, win), true);
    click("tel:+999123456789");
    trackQuoteConversion(newId(), win);
    assert.equal(events().length, 1);
  }
});

test("actual request boundary measures only a matching confirmed receipt and deduplicates an idempotent replay", async t => {
  const { win, events } = browser(origin + "/products/secret-product?q=secret");
  globalThis.window = win;
  t.after(() => { delete globalThis.window; });
  installGoogleAds(win);
  const id = newId();
  const payload = { id, customer: { email: "sensitive@example.invalid" }, notes: "sensitive note", lines: [] };
  let reply;
  t.mock.method(globalThis, "fetch", async () => reply);
  for (const [status, result] of [
    [500, { mode: "created", id, quotation: "Q-SENTINEL" }],
    [200, { mode: "validated_dry_run", id, quotation: "Q-SENTINEL" }],
    [200, { mode: "validation_failed", id, quotation: "Q-SENTINEL" }],
    [200, { mode: "created", id, quotation: { name: " " } }],
    [200, { mode: "created", id }],
    [200, { mode: "created", id: newId(), quotation: "Q-SENTINEL" }],
    [200, { mode: "created", quotation: "Q-SENTINEL" }]
  ]) {
    reply = Response.json(result, { status });
    await createQuoteRequest(payload);
    assert.equal(events().length, 0);
  }
  reply = new Response("bad json");
  await assert.rejects(createQuoteRequest(payload));
  assert.equal(events().length, 0);
  for (const [mode, quotation] of [["created", { name: "Q-SENTINEL" }], ["idempotent", "Q-SENTINEL"]]) {
    reply = Response.json({ mode, id, quotation }, { status: mode === "created" ? 201 : 200 });
    const result = await createQuoteRequest(payload);
    assert.equal(result.mode, mode);
    assert.deepEqual(events(), [{ send_to: quoteAction, transaction_id: id, page_location: origin + "/products/", page_referrer: "", page_title: "Green Leaf Pacific" }]);
  }
  const second = newId();
  reply = Response.json({ mode: "idempotent", id: second, quotation: "Q-SENTINEL" });
  await createQuoteRequest({ ...payload, id: second });
  assert.equal(events()[1].transaction_id, second, "a recovered confirmation records the first observed success");
});

test("quoted event bookkeeping is bounded, stores only opaque IDs and tolerates disabled storage", () => {
  const { win, events, data } = browser();
  installGoogleAds(win);
  trackQuoteConversion("customer@example.invalid", win);
  const ids = Array.from({ length: 70 }, newId);
  for (const id of ids) trackQuoteConversion(id, win);
  assert.equal(events().length, 70);
  assert.equal(data.size, 1);
  assert.deepEqual(JSON.parse([...data.values()][0]), ids.slice(-64));
  const next = browser(origin, data);
  installGoogleAds(next.win);
  trackQuoteConversion(ids[69], next.win);
  assert.equal(next.events().length, 0);
  Object.defineProperty(next.win, "localStorage", { get() { throw new Error("denied"); } });
  const fresh = newId();
  trackQuoteConversion(fresh, next.win);
  trackQuoteConversion(fresh, next.win);
  assert.equal(next.events().length, 1);
  next.win.gtag = () => { throw new Error("tag unavailable"); };
  assert.doesNotThrow(() => trackQuoteConversion(newId(), next.win));
});
