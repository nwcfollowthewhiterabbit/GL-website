import express from "express";

// Windcave FPRN is a server notification. Browser return URLs never settle an invoice.
export function installPaymentRoutes(app, {
  getPaymentConfig, getVerifiedAccountSession, tagAccountResponse, createPaymentSessionForAccount,
  processWindcaveNotification, paymentStatusForAccount, reconcilePaymentForAccount,
  recordPaymentOutcome, logEvent, paymentNotificationLimiter, paymentSessionLimiter
}) {
  const base = "/api/payments";
  app.use(base, (_req, res, next) => {
    res.set({ "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" });
    next();
  });
  app.use(base, express.json({ limit: "8kb", inflate: false }));
  // Do not echo parser diagnostics or pass raw request bodies to Express logging.
  app.use(base, (error, _req, res, _next) => {
    res.status(error.status === 413 ? 413 : 400).json({ ok: false, error: "invalid_request" });
  });
  app.get(base + "/config", (_req, res) => res.json(getPaymentConfig()));

  const notify = base + "/notification";
  // Express otherwise dispatches HEAD to GET, which here can have accounting effects.
  app.head(notify, (_req, res) => res.set("Allow", "GET, POST").sendStatus(405));
  async function notification(req, res) {
    const input = req.method === "GET" ? req.query : req.body;
    const id = input?.sessionId ?? (req.method === "POST" ? input?.id : undefined);
    if (typeof id !== "string" || !/^[a-zA-Z0-9]{1,140}$/.test(id) ||
        (input?.id !== undefined && input.id !== id)) {
      return res.status(400).json({ accepted: false, error: "invalid_windcave_notification" });
    }
    try {
      const result = await processWindcaveNotification({ sessionId: id });
      recordPaymentOutcome(result.outcome, result.effect);
      // Acknowledge only a durable result. Temporary failures need provider retry.
      if (!result.accepted || result.outcome === "pending") {
        return res.status(503).json({ accepted: false });
      }
      return res.status(200).json({ accepted: true });
    } catch (error) {
      recordPaymentOutcome("error", "notification_failed");
      logEvent("error", "payment_notification_failed", { code: safeCode(error) });
      return res.status(503).json({ accepted: false, error: "payment_verification_unavailable" });
    }
  }
  app.get(notify, paymentNotificationLimiter, notification);
  app.post(notify, paymentNotificationLimiter, notification);

  function accountAction(action, { create = false } = {}) {
    return async (req, res) => {
      // Only JSON from the storefront can initiate an action. The provider uses its own route.
      if (req.method === "POST") {
        const origin = req.get("Origin");
        const expected = (process.env.STORE_PUBLIC_URL || "").replace(/\/+$/, "");
        if ((origin && origin !== expected) || req.get("Sec-Fetch-Site") === "cross-site") {
          return res.status(403).json({ ok: false, error: "invalid_origin" });
        }
        if (!req.is("application/json")) return res.status(415).json({ ok: false, error: "json_required" });
      }
      try {
        const account = await getVerifiedAccountSession(req);
        if (!account) return res.status(401).json({ ok: false, error: "not_authenticated" });
        tagAccountResponse(res, account);
        const input = req.method === "POST" ? req.body : req.query;
        if (!create && typeof input?.requestId !== "string") {
          return res.status(404).json({ ok: false, error: "payment_not_found" });
        }
        const result = await action(account, create ? input || {} : input.requestId);
        return res.status(result.ok ? 200 : result.error === "payment_not_found" ? 404 : 422).json(result);
      } catch (error) {
        logEvent("error", "account_payment_failed", { code: safeCode(error) });
        return res.status(503).json({ ok: false, error: "payment_unavailable" });
      }
    };
  }
  app.get(base + "/status", accountAction(paymentStatusForAccount));
  app.post(base + "/session", paymentSessionLimiter, accountAction(createPaymentSessionForAccount, { create: true }));
  app.post(base + "/reconcile", paymentSessionLimiter, accountAction(reconcilePaymentForAccount));
}

function safeCode(error) {
  return typeof error?.code === "string" && /^[a-z_]{2,64}$/.test(error.code) ? error.code : "unknown";
}
