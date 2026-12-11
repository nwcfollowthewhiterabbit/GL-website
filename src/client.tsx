import { createRoot, hydrateRoot } from "react-dom/client";
import { readCatalogSeed } from "./hooks/useCatalogPage";
import { App } from "./App";
import { capturePaymentReturn } from "./lib/payment";
import { parseStorefrontRoute } from "./lib/routes";

if (parseStorefrontRoute().view === "payment-return") capturePaymentReturn();

const root = document.getElementById("root");

if (!root) throw new Error("Missing application root");

if (root.firstElementChild && !root.querySelector("[data-catalog-preview]")) {
  hydrateRoot(root, <App />);
} else {
  const initialCatalog = readCatalogSeed();
  createRoot(root).render(<App initialCatalog={initialCatalog} />);
}

