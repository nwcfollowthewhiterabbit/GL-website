// Runs in the existing visual-smoke account fixture. Only synthetic GETs are intercepted.
export async function checkAccountExpiry(send, waitForSelector) {
  async function evaluate(expression) {
    const { result } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || "Account expiry check failed");
    return result.result.value;
  }

  async function expectSignIn() {
    await waitForSelector(send, '.account-auth input[autocomplete="current-password"]');
    if (!await evaluate(`!document.querySelector(".account-content, .account-detail-modal") &&
        !document.querySelector('.account-auth input[autocomplete="username"]').value &&
        document.querySelector(".account-auth").textContent.includes("session has expired")`)) {
      throw new Error("Expired session retained account data or lost the sign-in prompt");
    }
  }

  // A transient failure must allow retry. A subsequent 401 must discard even a
  // successful refresh that was already in flight when the session expired.
  await evaluate(`(() => {
    const original = window.fetch;
    let attempts = 0;
    window.fetch = (url, options) => {
      if (url === "/api/account/session") return new Promise(resolve => {
        window.finishRefresh = () => resolve(original(url, options));
      });
      if (typeof url === "string" && url.startsWith("/api/account/invoices/")) {
        return Promise.resolve(new Response("{}", { status: ++attempts === 1 ? 503 : 401 }));
      }
      return original(url, options);
    };
    document.querySelector(".account-quotes article button").click();
  })()`);
  await waitForSelector(send, ".account-feedback");
  await waitForSelector(send, ".account-quotes article button:not(:disabled)");
  if (!await evaluate(`document.querySelector(".account-feedback").textContent.includes("could not be loaded")`)) {
    throw new Error("Transient document error should keep the account open for retry");
  }
  await evaluate(`document.querySelector(".account-header__actions button").click()`);
  await evaluate(`document.querySelector(".account-quotes article button").click()`);
  await expectSignIn();
  await evaluate(`(async () => {
    window.finishRefresh();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  })()`);
  await expectSignIn();

  // The shared cookie can change before another tab sees the storage event.
  // A 200 from that different session must never extend the previous list.
  for (const switched of [false, true]) {
    await send("Page.reload");
    await waitForSelector(send, ".account-tabs");
    await evaluate(`(() => {
      const original = window.fetch;
      window.fetch = async (url, options) => {
        if (typeof url === "string" && url.startsWith("/api/account/quotes?")) {
          return ${switched} ? Response.json({ quotes: [{ name: "FOREIGN" }], hasMore: false },
            { headers: { "X-Account-Scope": "fixture-B" } }) : new Response("{}", { status: 401 });
        }
        const response = await original(url, options);
        if (url !== "/api/account/session") return response;
        const body = await response.json();
        body.account.quotes = Array.from({length: 20}, (_, i) => ({...body.account.quotes[0], name: "Q-" + i}));
        return Response.json(body, { headers: response.headers });
      };
      document.querySelector(".account-header__actions button").click();
    })()`);
    await waitForSelector(send, ".account-load-more");
    await evaluate(`document.querySelector(".account-load-more").click()`);
    await expectSignIn();
  }

  await send("Page.reload");
  await waitForSelector(send, ".account-tabs");
  await evaluate(`window.dispatchEvent(new StorageEvent("storage", { key: "greenleaf.accountChanged" }))`);
  await expectSignIn();
}
