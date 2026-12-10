// Run from repository root with Playwright and Chromium installed. PLAYWRIGHT_MODULE
// can point to a separate Playwright installation. All APIs and the HPP are mocked.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { createServer } from "vite";

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || "playwright");
const output = process.env.PAYMENT_UI_OUTPUT || ".screenshots/payment-ui";
const host = "127.0.0.1";
const server = await createServer({ logLevel: "error", server: { host, port: 0, hmr: false, watch: null } });
const invoice = {
  name: "GL-WEB-E2E-001", type: "invoice", customer: "Sample customer", status: "Unpaid",
  currency: "FJD", grandTotal: 100, outstandingAmount: 75.5, outstandingCurrency: "FJD",
  dueDate: "2027-01-10", lines: [{ itemName: "Sample item", qty: 1, uom: "Box", rate: 100, amount: 100 }]
};
const id = "GL-WEB-E2E-attempt";
const scope = "sample-account";
const hpp = "https://uat.windcave.com/mock-payment";
const settings = { title: "Customer account for trade buyers.", enabled: true, loginEnabled: true, showQuoteHistory: true, showPurchaseHistory: true, salesEmail: "sales@example.test" };
const status = { ok: true, status: "pending", payable: invoice.name, amount: "75.50", currency: "FJD" };
const config = { enabled: true, configured: true, provider: "windcave", integration: "hosted_payment_page", currency: "FJD", environment: "uat" };
let browser;

try {
  await mkdir(output, { recursive: true });
  await server.listen();
  const origin = `http://${host}:${server.httpServer.address().port}`;
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
  for (const width of [390, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = [], calls = [], redirects = [];
    let loggedIn = true, accountTag = scope, detail = invoice, gateway = config, outcome = status;
    let destination = hpp, outcomeCode = 200, sessionCode = 200, sessionOverride = {};
    page.on("pageerror", (error) => errors.push(error.message));
    await context.route("**/*", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.origin !== origin) {
        if (req.isNavigationRequest()) redirects.push(url.href);
        if (url.href === hpp) return route.fulfill({ contentType: "text/html", body: "Mock hosted page" });
        return route.abort();
      }
      if (!url.pathname.startsWith("/api/")) return route.continue();
      const path = url.pathname;
      const reply = (json, code = 200, tag = accountTag) => route.fulfill({ status: code, json, headers: { "X-Account-Scope": tag } });
      if (path === "/api/account/config") return reply({ loginEnabled: true });
      if (path === "/api/account/session") {
        return loggedIn ? reply({ account: { email: "buyer@example.test", quotes: [], orders: [], invoices: [detail] } }, 200, scope)
          : reply({}, 401);
      }
      if (path === `/api/account/invoices/${invoice.name}`) return reply({ invoice: detail }, 200, scope);
      if (path === "/api/storefront/customer-corner") return reply({ settings, source: "erpnext" });
      if (!path.startsWith("/api/payments/")) return reply({}, 404);
      if (path === "/api/payments/config") return reply(gateway);
      calls.push({ path, method: req.method(), query: url.search, body: req.postDataJSON() });
      if (path === "/api/payments/session") return reply({
        ...status, requestId: req.postDataJSON().requestId, hppUrl: destination,
        expires: new Date(Date.now() + 60000).toISOString(), ...sessionOverride
      }, sessionCode);
      if (path === "/api/payments/status" || path === "/api/payments/reconcile") return reply(outcome, outcomeCode);
      return reply({}, 404);
    });

    const heading = (name) => page.getByRole("heading", { name, exact: true }).waitFor();
    const button = (name) => page.getByRole("button", { name });
    const callback = (path, query = `requestId=${id}&sessionId=ignored&status=paid`) =>
      page.goto(`${origin}/payment/${path}?${query}#ignored`);
    const screenshot = async (locator, name) => {
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "No page overflow");
      await locator.screenshot({ path: join(output, `${name}-${width}.png`) });
    };
    const openInvoice = async () => {
      await page.goto(origin + "/account?tab=invoices");
      await button(/^View$/).click();
      await page.getByRole("dialog").waitFor();
    };

    for (const query of ["", "status=paid", `requestId=${id}&requestId=${id}`, "requestId=invalid"]) {
      await callback("approved", query);
      await heading("Payment status unavailable");
      assert.equal(page.url(), origin + "/payment/approved");
    }
    loggedIn = false;
    await callback("approved");
    await heading("Sign in to check your payment");
    assert.equal(calls.length, 0);
    loggedIn = true;
    await callback("approved");
    await heading("Waiting for confirmation");
    assert.equal(page.url(), origin + "/payment/approved");
    assert.deepEqual(calls.map(({ path, method, query }) => [path, method, query]), [["/api/payments/status", "GET", `?requestId=${id}`]]);
    await screenshot(page.locator(".payment-return"), "pending");
    await page.reload();
    await heading("Waiting for confirmation");
    assert.equal(calls.at(-1).method, "GET");
    outcome = { ...status, status: "paid" };
    await button("Check status").click();
    await heading("Payment recorded");
    assert.equal(calls.at(-1).path, "/api/payments/reconcile");
    assert.equal(calls.at(-1).method, "POST");
    assert.deepEqual(calls.at(-1).body, { requestId: id });
    assert.match(await page.locator(".payment-return").innerText(), /75.50 FJD/);
    await screenshot(page.locator(".payment-return"), "recorded");
    for (const [path, verified, label] of [
      ["cancelled", "paid", "Payment recorded"],
      ["approved", "declined", "Payment declined"],
      ["declined", "cancelled", "Payment cancelled"],
      ["approved", "review", "Payment needs review"]
    ]) {
      outcome = { ...status, status: verified };
      await callback(path);
      await heading(label);
    }
    for (const [payload, code] of [
      [{ ...status, status: "paid", currency: "USD" }, 200],
      [{ ...status, status: "paid", amount: "" }, 200],
      [{ ...status, status: "approved" }, 200],
      [{ ...status, status: "paid" }, 404]
    ]) {
      outcome = payload;
      outcomeCode = code;
      await callback("approved");
      await heading("Payment status unavailable");
      assert.equal(await page.locator(".payment-return dd").count(), 0);
    }
    outcomeCode = 200;
    accountTag = "different-account";
    await callback("approved");
    await heading("Sign in to check your payment");
    assert.equal(await page.locator(".payment-return dd").count(), 0);
    accountTag = scope;

    const pay = button(/Continue to Windcave/);
    for (const [invoiceChange, configChange] of [
      [{}, { enabled: false }], [{}, { configured: false }], [{ status: "Cancelled" }, {}],
      [{ status: "Draft" }, {}], [{ outstandingAmount: 0 }, {}], [{ outstandingAmount: -5 }, {}],
      [{ currency: "USD" }, {}], [{ outstandingCurrency: "USD" }, {}]
    ]) {
      detail = { ...invoice, ...invoiceChange };
      gateway = { ...config, ...configChange };
      await openInvoice();
      await page.waitForLoadState("networkidle");
      assert.equal(await pay.count(), 0);
    }
    detail = invoice;
    gateway = config;
    assert.equal(calls.filter((c) => c.path.endsWith("/session")).length, 0);
    const withUser = new URL("https://uat.windcave.com/");
    withUser.username = "synthetic";
    for (const unsafe of [
      "https://uat.windcave.com.invalid/", "http://uat.windcave.com/", "https://sec.windcave.com/",
      "blob:https://uat.windcave.com/mock", withUser.href, "https://uat.windcave.com:8443/", "javascript:void(0)"
    ]) {
      destination = unsafe;
      await openInvoice();
      await pay.click();
      await page.getByRole("alert").waitFor();
      assert.equal(redirects.length, 0);
    }
    destination = hpp;
    for (const invalid of [
      { currency: "USD" }, { amount: "100.00" }, { payable: "other" }, { status: "paid" },
      { expires: "2000-01-01T00:00:00Z" }, { requestId: "other-attempt" }
    ]) {
      sessionOverride = invalid;
      await openInvoice();
      await pay.click();
      await page.getByRole("alert").waitFor();
      assert.equal(redirects.length, 0);
    }
    sessionOverride = width === 390 ? { reused: true, requestId: id } : {};
    sessionCode = 503;
    await openInvoice();
    await pay.click();
    await page.getByRole("alert").waitFor();
    assert.equal(redirects.length, 0);
    sessionCode = 200;
    await openInvoice();
    await pay.waitFor();
    accountTag = "different-account";
    await pay.click();
    await heading("Customer account for trade buyers.");
    assert.equal(redirects.length, 0);
    accountTag = scope;
    await openInvoice();
    await pay.waitFor();
    assert.match(await page.locator(".invoice-payment").innerText(), /75.50 FJD/);
    await screenshot(page.getByRole("dialog"), "invoice");
    const before = calls.length;
    await pay.evaluate((node) => { node.click(); node.click(); });
    await page.waitForURL(hpp);
    assert.deepEqual(redirects, [hpp]);
    assert.equal(calls.length, before + 1);
    const request = calls.at(-1);
    assert.equal(request.method, "POST");
    assert.equal(request.path, "/api/payments/session");
    assert.match(request.body.requestId, /^[0-9a-f-]{36}$/);
    assert.deepEqual(request.body, {
      requestId: request.body.requestId, doctype: "Sales Invoice", name: invoice.name,
      expectedAmount: "75.50", expectedCurrency: "FJD"
    });
    assert.deepEqual(errors, []);
    console.log(`Payment UI passed at ${width}px with mocked APIs and hosted page`);
    await context.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
