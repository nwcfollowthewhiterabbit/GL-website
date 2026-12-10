import { createRoot, hydrateRoot } from "react-dom/client";
import { App } from "./App";
import { capturePaymentReturn } from "./lib/payment";
import { parseStorefrontRoute } from "./lib/routes";

if (parseStorefrontRoute().view === "payment-return") capturePaymentReturn();

const root = document.getElementById("root");

if (!root) throw new Error("Missing application root");

if (root.hasChildNodes()) {
  hydrateRoot(root, <App />);
} else {
  createRoot(root).render(<App />);
}

