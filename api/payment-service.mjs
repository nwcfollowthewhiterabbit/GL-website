const PAYMENT_PROVIDER = "windcave";
const PAYMENT_INTEGRATION = "hosted_payment_page";
const PAYMENT_CURRENCY = "FJD";
const PAYMENT_LINK_VALIDITY_DAYS = 3;
const SUPPORTED_CARD_BRANDS = ["visa", "mastercard", "american_express"];

function clean(value) {
  return String(value || "").trim();
}

function envFlag(value) {
  return ["1", "true", "yes", "on"].includes(clean(value).toLowerCase());
}

function paymentEnvironment(apiBaseUrl) {
  if (apiBaseUrl === "https://uat.windcave.com/api/v1") return "uat";
  if (apiBaseUrl === "https://sec.windcave.com/api/v1") return "production";
  return "unconfigured";
}

function paymentCredentials() {
  return {
    apiBaseUrl: clean(process.env.PAYMENT_API_BASE_URL).replace(/\/+$/, ""),
    username: clean(process.env.PAYMENT_API_USERNAME),
    apiKey: clean(process.env.PAYMENT_API_KEY),
    publicUrl: clean(process.env.STORE_PUBLIC_URL).replace(/\/+$/, "")
  };
}

export function getPaymentConfig() {
  const credentials = paymentCredentials();
  const gatewayConfigured = Boolean(
    paymentEnvironment(credentials.apiBaseUrl) !== "unconfigured" &&
      credentials.username && credentials.apiKey && httpsOrigin(credentials.publicUrl) === credentials.publicUrl &&
      credentials.publicUrl
  );
  const payableDoctype = clean(process.env.PAYMENT_PAYABLE_DOCTYPE);
  const runtimeErp = {
    writeEnabled: envFlag(process.env.PAYMENT_ERP_WRITE_ENABLED),
    amountMode: clean(process.env.PAYMENT_AMOUNT_MODE),
    modeOfPayment: clean(process.env.ERP_PAYMENT_MODE_OF_PAYMENT),
    paidFrom: clean(process.env.ERP_PAYMENT_PAID_FROM),
    paidTo: clean(process.env.ERP_PAYMENT_PAID_TO)
  };
  const erpConfigured = Boolean(
    runtimeErp.writeEnabled &&
      payableDoctype === "Sales Invoice" &&
      runtimeErp.amountMode === "outstanding_total" &&
      runtimeErp.modeOfPayment &&
      runtimeErp.paidFrom &&
      runtimeErp.paidTo &&
      process.env.ERPNEXT_API_KEY &&
      process.env.ERPNEXT_API_SECRET
  );
  const configured = gatewayConfigured && erpConfigured;
  const activationRequested = envFlag(process.env.PAYMENT_ENABLED);

  return {
    provider: PAYMENT_PROVIDER,
    providerName: "Windcave",
    integration: PAYMENT_INTEGRATION,
    currency: PAYMENT_CURRENCY,
    cardBrands: SUPPORTED_CARD_BRANDS,
    cardDataHandledBy: "windcave",
    pciQuestionnaire: "SAQ A-EP",
    paymentLinkValidityDays: PAYMENT_LINK_VALIDITY_DAYS,
    environment: paymentEnvironment(credentials.apiBaseUrl),
    payableDoctype,
    gatewayConfigured,
    erpConfigured,
    erp: {
      writeEnabled: runtimeErp.writeEnabled,
      amountMode: runtimeErp.amountMode,
      modeOfPaymentConfigured: Boolean(runtimeErp.modeOfPayment),
      accountMappingConfigured: Boolean(runtimeErp.paidFrom && runtimeErp.paidTo)
    },
    configured,
    enabled: activationRequested && configured,
    status: activationRequested
      ? configured
        ? "ready_for_uat"
        : "configuration_incomplete"
      : "awaiting_uat_credentials"
  };
}

export function getPaymentRuntimeConfig() {
  return {
    ...getPaymentConfig(),
    erp: {
      writeEnabled: envFlag(process.env.PAYMENT_ERP_WRITE_ENABLED),
      amountMode: clean(process.env.PAYMENT_AMOUNT_MODE),
      modeOfPayment: clean(process.env.ERP_PAYMENT_MODE_OF_PAYMENT),
      paidFrom: clean(process.env.ERP_PAYMENT_PAID_FROM),
      paidTo: clean(process.env.ERP_PAYMENT_PAID_TO)
    }
  };
}

function httpsOrigin(value) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return url.origin;
  } catch {
    // An invalid endpoint must never receive credentials or a customer redirect.
  }
  return "";
}

export function validHostedUrl(value) {
  const { apiBaseUrl } = paymentCredentials();
  return paymentEnvironment(apiBaseUrl) !== "unconfigured" &&
    typeof value === "string" && httpsOrigin(value) === httpsOrigin(apiBaseUrl);
}

function requirePaymentCredentials({ creating = false } = {}) {
  const config = getPaymentConfig();
  const credentials = paymentCredentials();
  if (creating ? !config.enabled : !config.gatewayConfigured) {
    const error = new Error("Windcave HPP is not enabled or fully configured");
    error.code = "windcave_not_ready";
    throw error;
  }
  return { config, credentials };
}

// ERP stores up to six decimals. Never round a fractional cent into a payment.
export function exactAmount(value) {
  if (!["number", "string"].includes(typeof value)) return null;
  const match = /^(0|[1-9][0-9]{0,11})(?:\.([0-9]{1,2})0*)?$/.exec(String(value));
  if (!match || Number(value) <= 0) return null;
  return match[1] + "." + (match[2] || "").padEnd(2, "0");
}

export function validPaymentReference(value) {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{7,63}$/.test(value);
}

function paymentError(code) {
  return Object.assign(new Error(code), { code });
}

export function notificationSessionId(payload) {
  const id = payload?.sessionId ?? payload?.id;
  if (typeof id !== "string" || !/^[a-zA-Z0-9]{1,140}$/.test(id) ||
      (payload?.id !== undefined && payload.id !== id)) {
    throw paymentError("invalid_windcave_notification");
  }
  return id;
}

function windcaveHeaders(username, apiKey) {
  return {
    "Content-Type": "application/json",
    Authorization: `Basic ${Buffer.from(`${username}:${apiKey}`).toString("base64")}`
  };
}

async function readWindcaveResponse(response) {
  if (!response.ok) {
    throw Object.assign(paymentError("windcave_request_failed"), { status: response.status });
  }
  // Never attach the provider response (which may include card metadata) to an error.
  const data = await response.json().catch(() => null);
  if (!data || typeof data !== "object") throw paymentError("invalid_windcave_response");
  return data;
}

export async function createWindcaveHostedSession(payment, fetchImpl = fetch) {
  const { config, credentials } = requirePaymentCredentials({ creating: true });
  const reference = payment.reference;
  if (!validPaymentReference(reference)) throw paymentError("invalid_payment_reference");
  const amount = exactAmount(payment.amount);
  if (!amount) throw paymentError("invalid_payment_amount");
  const expires = new Date(Date.now() + config.paymentLinkValidityDays * 24 * 60 * 60 * 1000).toISOString();
  const callbackBase = `${credentials.publicUrl}/payment`;
  const requestBody = {
    type: "purchase",
    amount,
    currency: PAYMENT_CURRENCY,
    merchantReference: reference,
    callbackUrls: {
      approved: `${callbackBase}/approved?requestId=${encodeURIComponent(reference)}`,
      declined: `${callbackBase}/declined?requestId=${encodeURIComponent(reference)}`,
      cancelled: `${callbackBase}/cancelled?requestId=${encodeURIComponent(reference)}`
    },
    notificationUrl: `${credentials.publicUrl}/api/payments/notification`,
    methods: ["card"],
    storeCard: false,
    expires
  };

  const email = clean(payment.customer?.email).toLowerCase();
  const phoneNumber = clean(payment.customer?.phone);
  if (email || phoneNumber) {
    requestBody.customer = {
      ...(email ? { email } : {}),
      ...(phoneNumber ? { phoneNumber } : {})
    };
  }

  const response = await fetchImpl(`${credentials.apiBaseUrl}/sessions`, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: windcaveHeaders(credentials.username, credentials.apiKey),
    body: JSON.stringify(requestBody)
  });
  const data = await readWindcaveResponse(response);
  const hppUrl = data.links?.find((link) => link.rel === "hpp")?.href;
  const queryUrl = data.links?.find((link) => link.rel === "self")?.href;

  if (typeof data.id !== "string" || !/^[a-zA-Z0-9]{1,140}$/.test(data.id) ||
      data.state !== "init" || !validHostedUrl(hppUrl) ||
      queryUrl !== `${credentials.apiBaseUrl}/sessions/${data.id}`) {
    const error = new Error("Windcave did not return a complete HPP session");
    error.code = "invalid_windcave_session";
    throw error;
  }

  return {
    provider: PAYMENT_PROVIDER,
    id: data.id,
    state: data.state || "init",
    hppUrl,
    queryUrl,
    reference,
    amount,
    currency: PAYMENT_CURRENCY,
    expires
  };
}

export async function queryWindcaveHostedSession(sessionId, fetchImpl = fetch) {
  const { credentials } = requirePaymentCredentials();
  const id = notificationSessionId({ sessionId });
  const response = await fetchImpl(`${credentials.apiBaseUrl}/sessions/${encodeURIComponent(id)}`, {
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: windcaveHeaders(credentials.username, credentials.apiKey)
  });
  const data = await readWindcaveResponse(response);
  if (data.id !== id || (data.type !== undefined && data.type !== "purchase")) {
    throw paymentError("provider_result_mismatch");
  }
  // Windcave documents the first attempt as the final result. Multiple
  // authorisations or inconsistent transaction details need manual review.
  const transactions = data.transactions ?? [];
  if (!Array.isArray(transactions) || transactions.slice(1).some(tx => tx?.authorised !== false)) {
    throw paymentError("provider_result_mismatch");
  }
  const transaction = transactions[0];
  if (data.state === "complete" && typeof transaction?.authorised === "boolean" && (
    !/^[A-Za-z0-9._-]{1,140}$/.test(transaction.id || "") || typeof transaction.id !== "string" ||
    transaction.type !== "purchase" || transaction.method !== "card" ||
    transaction.sessionId !== id || transaction.currency !== data.currency ||
    !exactAmount(data.amount) || exactAmount(transaction.amount) !== exactAmount(data.amount) ||
    (transaction.merchantReference !== undefined && transaction.merchantReference !== data.merchantReference)
  )) throw paymentError("provider_result_mismatch");

  return {
    provider: PAYMENT_PROVIDER,
    id,
    state: data.state,
    reference: data.merchantReference,
    amount: data.amount,
    currency: data.currency,
    expires: data.expires || "",
    authorised: transaction?.authorised,
    transactionId: transaction?.id || "",
    transactionUtc: transaction?.dateTimeUtc || "",
    attempts: transactions.length
  };
}

export function paymentOutcomeFromSession(session) {
  if (session?.state === "complete" && session.authorised === true) return "approved";
  if (session?.state === "complete" && session.authorised === false) return "declined";
  if (session?.state === "cancelled" && session.attempts === 0) return "cancelled";
  return "pending";
}

export async function verifyWindcaveNotification(payload, fetchImpl = fetch) {
  const session = await queryWindcaveHostedSession(notificationSessionId(payload), fetchImpl);
  return { accepted: true, outcome: paymentOutcomeFromSession(session), session };
}
