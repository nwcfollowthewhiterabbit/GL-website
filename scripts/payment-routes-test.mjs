import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import { installPaymentRoutes } from "../api/payment-routes.mjs";

const app = express();
process.env.STORE_PUBLIC_URL = "https://shop.example";
const next = (_req, _res, go) => go();
const calls = [], logs = [];
installPaymentRoutes(app, {
  getPaymentConfig: () => ({ enabled: false }),
  getVerifiedAccountSession: req => req.get("Authorization") === "test" ? { owner: "one" } : null,
  tagAccountResponse: (res, session) => res.set("X-Account-Scope", session.owner),
  createPaymentSessionForAccount: async (_, body) => ({ ok: false, error: body.name === "test" ? "disabled" : "invalid" }),
  paymentStatusForAccount: async (_, id) => id === "own" ? { ok: true, status: "pending" } : { ok: false, error: "payment_not_found" },
  reconcilePaymentForAccount: async (_, id) => ({ ok: true, status: id === "own" ? "review" : "pending" }),
  processWindcaveNotification: async payload => {
    calls.push(payload);
    if (payload.sessionId === "error") throw new Error("private test detail");
    return { accepted: true, outcome: payload.sessionId === "wait" ? "pending" : "approved", effect: "test" };
  },
  logEvent: (...args) => logs.push(args), recordPaymentOutcome: () => {},
  paymentNotificationLimiter: next, paymentSessionLimiter: next
});
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
try {
  const root = "http://127.0.0.1:" + server.address().port + "/api/payments/";
  async function check(path, status, init) {
    const response = await fetch(root + path, init);
    assert.equal(response.status, status, path);
    assert.match(response.headers.get("cache-control"), /no-store/);
    assert.equal(response.headers.get("referrer-policy"), "no-referrer");
    return response;
  }
  const auth = { Authorization: "test" };
  const post = (value, extra = {}) => ({
    method: "POST", body: JSON.stringify(value),
    headers: { ...auth, Origin: process.env.STORE_PUBLIC_URL, "Content-Type": "application/json", ...extra }
  });
  await check("notification?sessionId=abc", 405, { method: "HEAD" });
  await check("notification?sessionId=a&sessionId=b", 400);
  await check("notification?sessionId=bad%2Fid", 400);
  await check("notification?approved=true", 400);
  assert.equal(calls.length, 0);
  assert.deepEqual(await (await check("notification?sessionId=abc&approved=false", 200)).json(), { accepted: true });
  await check("notification", 200, post({ id: "abc", authorised: false }));
  assert.deepEqual(calls, [{ sessionId: "abc" }, { sessionId: "abc" }]);
  await check("notification?sessionId=wait", 503);
  const failed = await check("notification?sessionId=error", 503);
  assert.doesNotMatch(await failed.text() + JSON.stringify(logs), /private test detail/);
  await check("status?requestId=own", 401);
  await check("status?requestId=foreign", 404, { headers: auth });
  await check("status?requestId=a&requestId=b", 404, { headers: auth });
  const state = await check("status?requestId=own", 200, { headers: auth });
  assert.equal(state.headers.get("x-account-scope"), "one");
  assert.equal((await state.json()).status, "pending");
  for (const path of ["session", "reconcile"]) {
    await check(path, 401, post({}, { Authorization: "" }));
    await check(path, 403, post({}, { Origin: "https://foreign.example" }));
    await check(path, 415, post({}, { "Content-Type": "text/plain" }));
    const invalid = await check(path, 400, { ...post({}), body: "{private test detail" });
    assert.doesNotMatch(await invalid.text(), /private test detail/);
    await check(path, 413, post({ input: "x".repeat(9000) }));
  }
  const create = await check("session", 422, post({ name: "test" }));
  assert.equal(create.headers.get("x-account-scope"), "one");
  assert.equal((await create.json()).error, "disabled");
  const review = await check("reconcile", 200, post({ requestId: "own" }));
  assert.equal(review.headers.get("x-account-scope"), "one");
  assert.equal((await review.json()).status, "review");
  console.log("Payment HTTP notification, status, scope and request validation passed.");
} finally {
  server.close();
}
