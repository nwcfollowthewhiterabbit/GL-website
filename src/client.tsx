import { createRoot, hydrateRoot } from "react-dom/client";
import { readCatalogSeed } from "./hooks/useCatalogPage";
import { App } from "./App";
import { installGoogleAds } from "./lib/googleAds.mjs";
import { installMetaPixel } from "./lib/metaPixel.mjs";
import { capturePaymentReturn } from "./lib/payment";
import { parseStorefrontRoute } from "./lib/routes";

if (parseStorefrontRoute().view === "payment-return") capturePaymentReturn();
installGoogleAds();
installMetaPixel();

const root = document.getElementById("root");

if (!root) throw new Error("Missing application root");

if (root.firstElementChild && !root.querySelector("[data-catalog-preview], [data-catalog-fallback]")) {
  hydrateRoot(root, <App />);
} else {
  const initialCatalog = readCatalogSeed();
  const mount = () => createRoot(root).render(<App initialCatalog={initialCatalog} />);
  const mountAfterPress = () => {
    // Replacing a link between pointerdown and click cancels a native navigation.
    // Let any press already in progress finish on its original server-rendered link.
    if (root.querySelector(".catalog-preview-menu a:active")) {
      const finish = () => {
        window.removeEventListener("pointerup", finish);
        window.removeEventListener("pointercancel", finish);
        window.removeEventListener("blur", finish);
        window.setTimeout(mount, 0);
      };
      window.addEventListener("pointerup", finish);
      window.addEventListener("pointercancel", finish);
      window.addEventListener("blur", finish);
    } else mount();
  };

  const preload = document.querySelector<HTMLLinkElement>("link[data-catalog-app-style]");
  if (preload) {
    // The initial HTML is already styled. Join its preload without making the
    // rest of the application CSS a render blocker for the first product.
    const sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.media = "print";
    sheet.href = preload.href;
    sheet.crossOrigin = preload.crossOrigin;
    sheet.onload = () => { sheet.media = "all"; mountAfterPress(); };
    sheet.onerror = mountAfterPress;
    document.head.append(sheet);
  } else mountAfterPress();
}
