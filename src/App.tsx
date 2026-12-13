import { OfferPrices } from "./components/OfferPrice";
import { useCatalogCardPhotos } from "./hooks/useCatalogCardPhotos";
import { selectCatalogPage, selectCatalogSuggestions } from "./lib/catalogBrowse";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { WoodenFurniturePage } from "./components/WoodenFurniturePage";
import { AboutPage } from "./components/AboutPage";
import { PaymentReturn } from "./components/InvoicePayment";
import { AccountPage } from "./components/AccountPage";
import { CatalogServiceBand } from "./components/CatalogServiceBand";
import { CatalogSection } from "./components/CatalogSection";
import { HomeCollection } from "./components/HomeCollection";
import { HeroSection } from "./components/HeroSection";
import { HowWeOperatePage } from "./components/HowWeOperatePage";
import { LegacyContentSection } from "./components/LegacyContentSection";
import { BrandCatalogues } from "./components/BrandCatalogues";
import { NotFoundPage, PolicyPage, policyContent } from "./components/PolicyPage";
import { ProductDetailPage } from "./components/ProductDetailPage";
import { ProductModal } from "./components/ProductModal";
import { QuoteDrawer } from "./components/QuoteDrawer";
import { RecommendedProductsSection } from "./components/RecommendedProductsSection";
import { ServiceContactSection } from "./components/ServiceContactSection";
import { SiteFooter } from "./components/SiteFooter";
import { SiteHeader } from "./components/SiteHeader";
import { catalogActionPath, catalogRouteMap, isPublicCatalogGroup, resolveCatalogSelection, type CatalogAction } from "./lib/catalogNavigation.mjs";
import { useCustomerAccount } from "./hooks/useCustomerAccount";
import { useStorefrontContent } from "./hooks/useStorefrontContent";
import { type CatalogSeed, useCatalogBrowseIndex, useCatalogPage, useFreshCatalogSeed } from "./hooks/useCatalogPage";
import { needsFreshAdsDocument } from "./lib/googleAds.mjs";
import { trackProductEvent } from "./lib/metaPixel.mjs";
import { WhatsAppLink } from "./components/WhatsAppLink";
import { useRouteScroll } from "./hooks/useRouteScroll";
import { useTheme } from "./hooks/useTheme";
import {
  ResourceNotFound,
  createQuoteRequest,
  purgeLegacyQuoteDetails,
  fetchCatalogProduct,
  fetchCatalogFacets,
  catalogProductsPath,
  fetchItemGroups
} from "./lib/api";
import { parseStorefrontRoute, productPath, type StorefrontRoute } from "./lib/routes";
import { isWoodSelection } from "./lib/wood";
import { basketLine, offerKey, nextOrderQuantity, orderStep } from "./lib/catalog";
import type {
  CatalogFacets,
  CatalogProduct,
  CatalogSuggestion,
  ItemGroup,
  QuoteLine,
  QuoteRequestResponse,
  QuoteResult
} from "./types";
import "./styles/account.css";
import "./styles/payment.css";
import "./main.css";
import "./styles/wooden-furniture.css";

const PAGE_SIZE = 12;

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function quotationName(data: QuoteRequestResponse) {
  if (typeof data.quotation === "string") return data.quotation;
  return data.quotation?.name || "";
}

function quoteResultFromResponse(data: QuoteRequestResponse, email: string, options: Pick<QuoteResult, "reused" | "dryRun"> = {}): QuoteResult {
  const name = quotationName(data) || data.id || "Validated order request";
  const missingSkus = (data.missing || []).map((line) => line.sku).filter(Boolean);
  return {
    name,
    id: data.id,
    missingCount: missingSkus.length,
    missingSkus,
    validLineCount: data.validLines?.length,
    customerEmail: email,
    fulfillmentMode: data.fulfillment?.mode,
    requiresSalesConfirmation: data.fulfillment?.requiresSalesConfirmation,
    ...options
  };
}

type AppProps = {
  initialRoute?: StorefrontRoute;
  initialCatalog?: CatalogSeed | null;
};

export function App({ initialRoute, initialCatalog: seed = null }: AppProps = {}) {
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const [quoteCompany, setQuoteCompany] = useState("");
  const [quoteEmail, setQuoteEmail] = useState("");
  const [quoteStatus, setQuoteStatus] = useState("");
  const [quoteLines, setQuoteLines] = useState<QuoteLine[]>([]);
  const pendingCartAdd = useRef<{ key: string; before: number } | null>(null);
  useEffect(() => {
    const added = pendingCartAdd.current;
    pendingCartAdd.current = null;
    if (!added) return;
    const line = quoteLines.find(item => offerKey(item) === added.key);
    if (line && line.qty > added.before) trackProductEvent("AddToCart", line.sku);
  }, [quoteLines]);
  const [basketRestored, setBasketRestored] = useState(false);
  // The first client render must match the server-rendered editorial pages.
  useLayoutEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem("greenleaf.quoteLines") || "[]");
      if (Array.isArray(saved)) {
        const lines = saved
          .filter((line) => typeof line?.sku === "string" && Number.isFinite(line.qty) && line.qty > 0 && (line.wood === undefined || isWoodSelection(line.wood)))
          .slice(0, 100)
          .map((line) => basketLine(line, line.qty, line.unitConfirmed === true));
        setQuoteLines(lines);
      }
    } catch { /* The basket still works when browser storage is unavailable. */ }
    setBasketRestored(true);
  }, []);
  // Saved baskets from the SKU-only release used stock UOM for every pack.
  // Retain quantities, and upgrade only when ERP returns exactly one selling unit.
  useEffect(() => {
    if (!basketRestored) return;
    let active = true;
    async function refreshLegacyBasket() {
      for (const saved of quoteLines.filter((line) => !line.wood && !line.unitConfirmed)) {
        if (!active) return;
        const product = await fetchCatalogProduct(saved.sku).catch(() => null);
        if (!active || !product || product.sellingUnitCount !== 1) continue;
        setQuoteLines((lines) => lines.map((line) => line.sku === saved.sku && !line.wood && !line.unitConfirmed
          ? basketLine(product, line.qty, true) : line));
      }
    }
    void refreshLegacyBasket();
    return () => { active = false; };
  }, [basketRestored]);
  const [quoteOpen, setQuoteOpen] = useState(false);
  const [buyerContact, setBuyerContact] = useState("");
  const [buyerPhone, setBuyerPhone] = useState("");
  const [deliveryLocation, setDeliveryLocation] = useState("");
  const [fijiConfirmed, setFijiConfirmed] = useState(false);
  const [quoteNotes, setQuoteNotes] = useState("");
  const [fallbackGroups, setItemGroups] = useState<ItemGroup[]>([]);
  const [route, setRoute] = useState<StorefrontRoute>(() => initialRoute || parseStorefrontRoute());
  const catalogVisible = route.view === "catalog";
  const catalogRoute = route.view === "catalog" ? route : null;
  // An in-place filter keeps the home catalog in its original layout. Shared URLs and reloads start in the standalone catalog.
  const homeLayout = Boolean(catalogRoute && (catalogRoute.home ||
    (typeof window !== "undefined" && history.state?.homeCatalogDocument === performance.timeOrigin)));
  const searchTerm = catalogRoute?.search || "";
  const sortOverride = catalogRoute?.sort || "";
  const page = catalogRoute?.page || 1;
  const [facetsFailed, setFacetsFailed] = useState(false);
  const [activeProduct, setActiveProduct] = useState<CatalogProduct | null>(null);
  const [previewProduct, setPreviewProduct] = useState<CatalogProduct | null>(null);
  const [productLoading, setProductLoading] = useState(false);
  const [productUnavailable, setProductUnavailable] = useState(false);
  const [catalogFacets, setCatalogFacets] = useState<CatalogFacets | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [quoteSubmitting, setQuoteSubmitting] = useState(false);
  const [quoteResult, setQuoteResult] = useState<QuoteResult | null>(null);
  const storefront = useStorefrontContent(catalogVisible, homeLayout);
  const account = useCustomerAccount(route.view === "account");
  const { theme, toggleTheme } = useTheme();
  const browse = useCatalogBrowseIndex(catalogVisible, catalogAttempt);
  const currentSeed = useFreshCatalogSeed(seed);
  const starters = !browse.index && !browse.error ? currentSeed?.starters : undefined;
  const itemGroups = browse.index?.groups ?? starters?.groups ?? fallbackGroups;
  const websiteNavigationCategories = browse.index?.departments ?? starters?.departments ?? storefront.departments;

  useEffect(() => {
    window.history.scrollRestoration = "manual";
    const handlePopState = () => {
      if (needsFreshAdsDocument(window.location)) window.location.reload();
      else setRoute(parseStorefrontRoute());
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useRouteScroll(route, homeLayout);

  useEffect(() => {
    const pageTitle =
      route.view === "payment-return" ? "Payment status | Green Leaf Pacific" :
      route.view === "wood" ? "Wooden Furniture | Green Leaf Pacific" :
      route.view === "policy"
        ? `${policyContent[route.policy].title} | Green Leaf Pacific`
        : route.view === "how-we-operate"
          ? "How Green Leaf Runs Connected Sales, Inventory and Service Operations"
          : route.view === "about"
            ? "About Green Leaf Pacific"
        : route.view === "account"
          ? "Customer account | Green Leaf Pacific"
          : route.view === "product" && activeProduct
            ? `${activeProduct.name} | Green Leaf Pacific`
            : route.view === "not-found"
              ? "Page not found | Green Leaf Pacific"
              : "Green Leaf Pacific";
    document.title = pageTitle;
    const origin = document.querySelector<HTMLMetaElement>('meta[name="storefront-origin"]')?.content;
    if (origin) {
      let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
      if (route.view === "not-found" || route.view === "account" || route.view === "payment-return") {
        canonical?.remove();
      } else {
        if (!canonical) {
          canonical = document.createElement("link");
          canonical.rel = "canonical";
          document.head.append(canonical);
        }
        const path = route.view === "about" ? "/about-us" : route.view === "policy" ? "/" + route.policy : location.pathname.replace(/\/+$/, "") || "/";
        const url = new URL(path, origin);
        if (route.view === "wood" && route.id) url.searchParams.set("id", route.id);
        canonical.href = url.href;
      }
    }
  }, [activeProduct, route]);

  const menuRoutes = useMemo(() => catalogRouteMap(itemGroups, websiteNavigationCategories),
    [itemGroups, websiteNavigationCategories]);
  const documentPath = typeof location === "undefined" ? (catalogRoute?.home ? "/" : "/catalog") : location.pathname + location.search;
  const hasTaxonomy = Boolean(browse.index) || itemGroups.length > 0;
  // The HTML describes this exact URL while the first public taxonomy is in flight.
  const seedForEntry = !browse.index && currentSeed?.documentPath === documentPath ? currentSeed : null;
  const selection = resolveCatalogSelection(hasTaxonomy && !seedForEntry ? menuRoutes : null, documentPath, seedForEntry);
  const activeCategory = selection?.category || "";
  const pendingDepartment = !hasTaxonomy && catalogRoute?.categorySlug
    ? websiteNavigationCategories.find(group => group.id === catalogRoute.categorySlug)?.id : "";
  const activeWebsiteCategory = selection?.departmentId || pendingDepartment || "";
  const invalidCategory = !selection && (Boolean(browse.index) || (browse.error && (hasTaxonomy || facetsFailed)));
  const catalogSort = sortOverride || (catalogRoute?.categorySlug || searchTerm.trim() ? "featured" : "popular");
  const requestedList = catalogVisible && selection ? catalogProductsPath({
    page, pageSize: PAGE_SIZE, q: searchTerm.trim(), category: selection.category,
    categories: selection.categories, sort: catalogSort
  }) : "";
  const catalog = useCatalogPage(requestedList, currentSeed, catalogAttempt, browse);
  const products = invalidCategory ? [] : catalog.displayed?.data.products || [];
  const catalogState = invalidCategory ? "unavailable" : catalog.state;
  const [photoIntent, setPhotoIntent] = useState({ current: "", target: "" });
  const nextPhotoPath = useMemo(() => {
    if (!requestedList || page * PAGE_SIZE >= (catalog.displayed?.data.total || 0)) return "";
    const query = new URLSearchParams(requestedList.split("?")[1]);
    query.set("page", String(page + 1));
    return "/api/catalog/products?" + query;
  }, [requestedList, page, catalog.displayed?.data.total]);
  const targetPhotoPath = photoIntent.current === requestedList && photoIntent.target ? photoIntent.target : nextPhotoPath;
  const ahead = useMemo(() => {
    if (!targetPhotoPath || browse.error) return [];
    if (browse.index) return selectCatalogPage(browse.index, targetPhotoPath)?.products || [];
    if (targetPhotoPath === nextPhotoPath && seed?.path === requestedList && seed.expires > performance.now()) return seed.nextPhotoOffers || [];
    return [];
  }, [targetPhotoPath, nextPhotoPath, browse.index, browse.error, requestedList, seed]);
  const photoFor = useCatalogCardPhotos(catalogVisible && catalogState === "ready" ? products : [], ahead, seed?.photoPreviews);
  const prepareNextPhotos = useCallback(() => {
    if (nextPhotoPath) setPhotoIntent(prior => prior.current === requestedList && prior.target === nextPhotoPath
      ? prior : { current: requestedList, target: nextPhotoPath });
  }, [requestedList, nextPhotoPath]);

  const lastCatalogPath = useRef("/catalog");

  useEffect(() => {
    // The public snapshot supplies the menu. Only the expanded panel needs its
    // warehouse details; the independent taxonomy also serves as an error fallback.
    if (!catalogVisible || catalogFacets || (!filtersOpen && !browse.error)) return;
    let current = true;
    setFacetsFailed(false);
    fetchCatalogFacets()
      .then((facets) => {
        if (!current) return;
        setCatalogFacets(facets);
        setItemGroups(facets.itemGroups || []);
        setFacetsFailed(!facets.itemGroups?.length);
      })
      .catch(() => {
        if (!current) return;
        setCatalogFacets(null);
        fetchItemGroups()
          .then((groups) => {
            if (!current) return;
            const visible = groups.filter((group: ItemGroup) => group.itemCount > 0 && isPublicCatalogGroup(group));
            setItemGroups(visible);
            setFacetsFailed(!visible.length);
          })
          .catch(() => { if (current) setFacetsFailed(true); });
      });
    return () => { current = false; };
  }, [catalogVisible, catalogAttempt, filtersOpen, browse.error, catalogFacets]);

  const suggestions = useMemo(() => browse.index && searchTerm.trim() && requestedList
    ? selectCatalogSuggestions(browse.index, requestedList, 8) : [], [browse.index, requestedList, searchTerm]);
  useEffect(() => {
    if (route.view !== "product") {
      setProductLoading(false);
      return;
    }

    let ignore = false;
    setProductLoading(true);
    setProductUnavailable(false);
    fetchCatalogProduct(route.sku, route.uom)
      .then((product) => {
        if (ignore) return;
        setActiveProduct(product);
        setProductLoading(false);
        if (product?.sku === route.sku) trackProductEvent("ViewContent", product.sku);
      })
      .catch((error) => {
        if (ignore) return;
        setActiveProduct(null);
        setProductUnavailable(!(error instanceof ResourceNotFound));
        setProductLoading(false);
      });

    return () => {
      ignore = true;
    };
  }, [route]);

  useEffect(() => {
    if (!basketRestored) return;
    try { window.localStorage.setItem("greenleaf.quoteLines", JSON.stringify(quoteLines)); } catch { /* The basket still works when browser storage is unavailable. */ }
  }, [basketRestored, quoteLines]);

  useEffect(() => {
    void purgeLegacyQuoteDetails();
  }, []);

  useEffect(() => {
    setQuoteEmail(account.session?.email || "");
    setQuoteCompany(account.session?.profile?.customerName || "");
    setBuyerPhone(account.session?.profile?.phone || "");
    setBuyerContact(account.session ? account.contact || "" : "");
    setDeliveryLocation("");
    setFijiConfirmed(false);
    setQuoteNotes("");
    setQuoteResult(null);
    setQuoteStatus("");
    if (account.session && new URLSearchParams(window.location.search).get("basket") === "1") showRequestedBasket(true);
  }, [account.session?.email]);

  const quoteCount = quoteLines.reduce((sum, line) => sum + line.qty, 0);

  const visibleCategories = useMemo(() => {
    return websiteNavigationCategories.map((category) => ({
      ...category,
      availableItemGroups: hasTaxonomy ? (menuRoutes.get("/catalog/" + category.id)?.categories || "").split(",").filter(Boolean) : category.itemGroups
    }));
  }, [hasTaxonomy, menuRoutes, websiteNavigationCategories]);

  const topFacetGroups = useMemo(() => itemGroups
    .filter(group => !group.isGroup && group.itemCount > 0)
    .sort((a, b) => b.itemCount - a.itemCount), [itemGroups]);

  const productCount = catalog.displayed?.data.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(productCount / PAGE_SIZE));

  function loadDocumentAcrossAdsBoundary(path: string, replace = false) {
    if (!needsFreshAdsDocument(new URL(path, window.location.href))) return false;
    if (replace) window.location.replace(path);
    else window.location.assign(path);
    return true;
  }

  function showRequestedBasket(afterSignIn: boolean) {
    const publicBasket = "/catalog?basket=1";
    if (account.session && needsFreshAdsDocument(new URL(publicBasket, window.location.href))) {
      if (quoteLines.length) {
        try { window.localStorage.setItem("greenleaf.quoteLines", JSON.stringify(quoteLines)); }
        catch {
          // Keep an in-memory basket available if it cannot survive a new document.
          setQuoteOpen(true);
          return;
        }
      }
      if (afterSignIn) window.location.replace(publicBasket);
      else window.location.assign(publicBasket);
      return;
    }
    setQuoteOpen(true);
  }

  const openQuoteBasket = () => showRequestedBasket(false);

  function navigate(path: string, nextRoute = parseStorefrontRoute(path, "")) {
    if (loadDocumentAcrossAdsBoundary(path)) return;
    if (catalogVisible) lastCatalogPath.current = location.pathname + location.search + location.hash;
    window.history.pushState({}, "", path);
    if (nextRoute.view === "product") {
      flushSync(() => {
        setRoute(nextRoute);
      });
      return;
    }
    setRoute(nextRoute);
  }

  function departmentHref(id: string) {
    const next = catalogActionPath(hasTaxonomy ? menuRoutes : null, documentPath, { type: "department", id });
    return next && next + (typeof location !== "undefined" && location.hash === "#catalog" ? "#catalog" : "");
  }

  function prepareDepartmentPhotos(id: string) {
    if (!browse.index || !requestedList) return;
    const href = departmentHref(id);
    const target = href && resolveCatalogSelection(menuRoutes, href);
    if (!target) return;
    const path = catalogProductsPath({ page: 1, pageSize: PAGE_SIZE, category: target.category,
      categories: target.categories, q: searchTerm.trim(), sort: sortOverride || (id || searchTerm.trim() ? "featured" : "popular") });
    if (path !== requestedList) setPhotoIntent(prior => prior.current === requestedList && prior.target === path
      ? prior : { current: requestedList, target: path });
  }

  function selectDepartment(id: string) {
    const href = departmentHref(id);
    if (!href) return;
    if (!browse.index && !starters && (location.pathname + location.search + location.hash !== href)) {
      location.assign(href);
      return;
    }
    changeCatalog({ type: "department", id });
  }

  function changeCatalog(action: CatalogAction, replace = action.type === "search") {
    const currentUrl = location.pathname + location.search;
    const nextUrl = catalogActionPath(hasTaxonomy ? menuRoutes : null, currentUrl, action);
    if (!nextUrl || nextUrl === currentUrl) return;
    const path = nextUrl + (location.hash === "#catalog" ? "#catalog" : "");
    if (loadDocumentAcrossAdsBoundary(path, replace)) return;
    const state = homeLayout ? { homeCatalogDocument: performance.timeOrigin } : {};
    if (replace) window.history.replaceState(state, "", path);
    else window.history.pushState(state, "", path);
    setRoute(parseStorefrontRoute(path, ""));
  }

  useEffect(() => {
    // A saved page can disappear when offers are withdrawn between visits.
    if (catalogState === "ready" && catalog.displayed?.path === requestedList && page > totalPages) {
      changeCatalog({ type: "page", value: totalPages }, true);
    }
  }, [catalogState, catalog.displayed?.path, requestedList, page, totalPages]);

  function openProductPreview(product: CatalogProduct) {
    setPreviewProduct(product);
  }

  function openProductPage(product: CatalogProduct) {
    setActiveProduct(product);
    navigate(productPath(product.sku, product.uom), { view: "product", sku: product.sku, uom: product.uom });
  }

  function selectCatalogSuggestion(suggestion: CatalogSuggestion) {
    if (suggestion.type === "wood" && suggestion.woodPath) {
      window.location.assign(suggestion.woodPath);
      return;
    }
    if (suggestion.type === "product" && suggestion.sku) {
      navigate(productPath(suggestion.sku, suggestion.uom), { view: "product", sku: suggestion.sku, uom: suggestion.uom });
      return;
    }

    if (suggestion.type === "department" && suggestion.departmentId) {
      changeCatalog({ type: "department", id: suggestion.departmentId, search: "" });
      return;
    }

    if (suggestion.type === "item_group" && suggestion.category) {
      changeCatalog({ type: "group", name: suggestion.category, search: "" });
    }
  }

  function backToCatalog() {
    navigate(lastCatalogPath.current);
  }

  function addToQuote(product: CatalogProduct) {
    // Reconfirming a saved unit or hitting a pack limit does not add a product.
    const key = offerKey(product);
    const needsUnit = !product.wood && quoteLines.some(line => !line.wood && !line.unitConfirmed && line.sku === product.sku);
    pendingCartAdd.current = needsUnit ? null : { key, before: quoteLines.find(line => offerKey(line) === key)?.qty ?? 0 };
    if (quoteResult) {
      try { window.localStorage.removeItem("greenleaf.lastQuoteRequest"); } catch { /* No persistent request cache. */ }
    }
    setQuoteResult(null);
    setQuoteLines((current) => {
      const unresolved = !product.wood && current.find((line) => !line.wood && !line.unitConfirmed && line.sku === product.sku);
      if (unresolved) {
        return current.map((line) => line === unresolved ? basketLine(product, line.qty, true) : line);
      }
      const existing = current.find((line) => offerKey(line) === key);
      if (existing) {
        return current.map((line) => (offerKey(line) === key ? basketLine(product, nextOrderQuantity(product, line.qty, 1), true) : line));
      }
      return [...current, basketLine(product, orderStep(product), true)];
    });
    setQuoteOpen(true);
  }

  function setLineQty(offer: string, qty: number) {
    setQuoteResult(null);
    setQuoteLines((current) =>
      current
        .map((line) => (offerKey(line) === offer ? { ...line, qty: Math.max(1, qty) } : line))
        .filter((line) => line.qty > 0)
    );
  }

  function removeLine(offer: string) {
    setQuoteResult(null);
    setQuoteLines((current) => current.filter((line) => offerKey(line) !== offer));
  }

  function validateQuoteForm(requireLines: boolean) {
    if (requireLines && quoteLines.some((line) => !line.unitConfirmed)) return "Select the current selling unit for each saved product.";
    if (requireLines && quoteLines.some((line) => line.packingUnit && line.qty % line.packingUnit !== 0)) {
      return "Adjust each quantity to the selling multiple shown in your cart.";
    }
    if (requireLines && !quoteLines.length) return "Add at least one product.";
    if (!quoteCompany.trim()) return "Company name is required.";
    if (!quoteEmail.trim()) return "Buyer email is required.";
    if (!isValidEmail(quoteEmail)) return "Enter a valid buyer email.";
    if (requireLines && !buyerContact.trim()) return "Contact name is required.";
    if (requireLines && !buyerPhone.trim()) return "Buyer phone is required.";
    if (requireLines && !deliveryLocation.trim()) return "Enter the delivery location in Fiji.";
    if (requireLines && !fijiConfirmed) return "Confirm that the delivery location is in Fiji.";
    return "";
  }

  async function submitQuote() {
    if (quoteSubmitting) return;
    if (!account.session) { setQuoteStatus("Sign in or create an account to request a quote. Your cart is saved."); return; }
    const validationError = validateQuoteForm(true);
    if (validationError) {
      setQuoteResult(null);
      setQuoteStatus(validationError);
      return;
    }

    const sessionIsCurrent = account.captureSession();
    const unconfirmed = "The request could not be confirmed. Your cart is saved. Try again from this tab to check the same request.";
    setQuoteSubmitting(true);
    setQuoteResult(null);
    setQuoteStatus("Sending your quote request...");
    try {
      const data = await createQuoteRequest({
        deliveryCountry: "FJ",
        customer: {
          company: quoteCompany,
          contact: buyerContact,
          email: account.session.email,
          phone: buyerPhone,
          location: deliveryLocation
        },
        lines: quoteLines.map((line) => ({
          sku: line.sku,
          qty: line.qty,
          uom: line.uom,
          ...(line.wood ? { wood: line.wood } : {})
        })),
        notes: quoteNotes || "Order basket from storefront"
      });

      if (!sessionIsCurrent()) return;
      const name = quotationName(data);
      if (name) setFijiConfirmed(false);
      if (name && typeof data.quotation !== "string") {
        setQuoteResult(quoteResultFromResponse(data, quoteEmail));
        setQuoteStatus("Request received. Green Leaf sales will confirm pricing, availability and delivery. Follow its progress in your account.");
        void account.refresh();
        setQuoteLines([]);
      } else if (name) {
        setQuoteResult(quoteResultFromResponse(data, quoteEmail, { reused: true }));
        setQuoteStatus("This quote request was already received. Its reference is shown above.");
        setQuoteLines([]);
      } else if (data.error === "not_authenticated") {
        account.expireSession();
      } else if (data.error === "customer_access_unavailable") {
        setQuoteStatus("Please contact Green Leaf sales to check your account details before submitting this request.");
      } else if (data.error === "fiji_delivery_required" || data.error === "confirm_fiji_delivery") {
        setFijiConfirmed(false);
        setQuoteStatus("Enter a location in Fiji or request collection in Fiji. For an ambiguous address, add Fiji at the end. Confirm the location or refresh if the checkbox is missing.");
      } else if (data.error === "invalid_wood_selection") {
        setQuoteStatus("A furniture option has changed. Remove the affected item, open its product page and choose the options again.");
      } else if (data.error === "invalid_pack_quantity") {
        const line = data.missing?.find((item) => item.reason === "invalid_pack_quantity");
        setQuoteStatus(`${line?.sku || "This item"} must be ordered in multiples of ${line?.packingUnit || "the displayed pack"}. Review its quantity in the cart.`);
      } else if (data.mode === "validation_failed") {
        setQuoteStatus("A selected product, pack or quantity has changed. Remove the affected line and choose a current selling unit from the catalog.");
      } else if (data.mode === "validated_dry_run") {
        setQuoteResult(quoteResultFromResponse(data, quoteEmail, { dryRun: true }));
        setQuoteStatus("Validated locally. ERPNext REST credentials are not configured.");
      } else {
        const errors: Record<string, string> = {
          erpnext_quote_unavailable: unconfirmed,
          account_login_required: "Your session has expired. Sign in again; your cart is saved.",
          authentication_required: "Your session has expired. Sign in again; your cart is saved.",
          account_email_mismatch: "Your account has changed. Reload this page before submitting your cart.",
          invalid_quote_lines: "Review the products and quantities in your cart.",
          invalid_customer_details: "Check your contact and delivery details."
        };
        setQuoteStatus(errors[data.error || ""] || "The request was not submitted. Check your cart and try again.");
      }
    } catch {
      if (!sessionIsCurrent()) return;
      setQuoteStatus(unconfirmed);
    } finally {
      setQuoteSubmitting(false);
    }
  }

  return (
    <OfferPrices scope={account.session?.scope || ""} salesEmail={storefront.customerCorner.salesEmail}>
    <main className="app">
      <SiteHeader
        quoteCount={quoteCount}
        theme={theme}
        onToggleTheme={toggleTheme}
        onOpenQuote={openQuoteBasket}
      />
      {homeLayout ? (
        <HeroSection banners={storefront.banners} />
      ) : null}
      {homeLayout && (
        <HomeCollection products={storefront.homeProducts} status={storefront.featuredStatus} onRetry={storefront.retryFeatured} />
      )}
      {route.view === "policy" ? (
        <PolicyPage policy={route.policy} />
      ) : route.view === "how-we-operate" ? (
        <HowWeOperatePage />
      ) : route.view === "about" ? (
        <AboutPage />
      ) : route.view === "not-found" ? (
        <NotFoundPage />
      ) : route.view === "payment-return" ? (
        <PaymentReturn
          key={account.session?.scope || "guest"}
          scope={account.session?.scope || ""}
          sessionReady={account.sessionReady}
          expireSession={account.expireSession}
          salesEmail={storefront.customerCorner.salesEmail}
        />
      ) : route.view === "account" ? (
        <AccountPage
          auth={account}
          email={account.email}
          password={account.password}
          quotes={account.quotes}
          account={account.session}
          status={account.status}
          isLoading={account.isLoading}
          isAuthenticated={Boolean(account.session)}
          settings={storefront.customerCorner}
          settingsLoading={storefront.sources.customerCorner === "loading"}
          onEmailChange={account.setEmail}
          onPasswordChange={account.setPassword}
          onLogin={account.login}
          onRefreshAccount={account.refresh}
          onLogout={account.logout}
          onOpenQuote={openQuoteBasket}
          detail={account.detail}
          isDetailLoading={account.isDetailLoading}
          onViewQuote={account.viewQuote}
          onViewOrder={account.viewOrder}
          onViewInvoice={account.viewInvoice}
          onCloseDetail={account.closeDetail}
        />
      ) : route.view === "wood" ? (
        <WoodenFurniturePage key={JSON.stringify(route)} route={route} onAdd={addToQuote} />
      ) : route.view === "product" ? (
        <ProductDetailPage
          product={activeProduct}
          isLoading={productLoading}
          unavailable={productUnavailable}
          onBackToCatalog={backToCatalog}
          onAddToQuote={addToQuote}
          onSelectRelated={openProductPage}
        />
      ) : (
        <>
          <CatalogSection
            catalogState={catalogState}
            photoFor={photoFor}
            onPrepareNext={prepareNextPhotos}
            onPrepareDepartment={prepareDepartmentPhotos}
            products={products}
            counts={catalog.counts}
            visibleCategories={visibleCategories}
            topFacetGroups={topFacetGroups}
            activeCategory={activeCategory}
            activeWebsiteCategory={activeWebsiteCategory}
            allProductsSelected={!catalogRoute?.categorySlug}
            searchTerm={searchTerm}
            sort={catalogSort}
            page={page}
            productCount={productCount}
            totalPages={totalPages}
            filtersOpen={filtersOpen}
            catalogFacets={catalogFacets}
            searchSuggestions={suggestions}
            suggestionsLoading={!browse.index && !browse.error}
            onRetry={() => setCatalogAttempt(previous => previous + 1)}
            onClear={() => changeCatalog({ type: "clear" })}
            onToggleFilters={() => setFiltersOpen((value) => !value)}
            departmentHref={departmentHref}
            onDepartmentChange={selectDepartment}
            onCategoryChange={name => changeCatalog({ type: "group", name, departmentId: activeWebsiteCategory })}
            onSearchChange={value => changeCatalog({ type: "search", value })}
            onSortChange={value => changeCatalog({ type: "sort", value })}
            onSelectSuggestion={selectCatalogSuggestion}
            onPageChange={value => changeCatalog({ type: "page", value })}
            onSelectProduct={openProductPreview}
            onAddToQuote={addToQuote}
          />
          {catalogVisible && !homeLayout && <HeroSection banners={storefront.banners} />}
          <CatalogServiceBand onOpenQuote={openQuoteBasket} />
        </>
      )}
      {catalogVisible && !homeLayout ? (
        <RecommendedProductsSection products={storefront.recommendedProducts} onSelectProduct={openProductPreview} />
      ) : null}
      {route.view === "catalog" && <>
        <BrandCatalogues catalogs={storefront.catalogs} loading={storefront.sources.catalogs === "loading"} />
        <LegacyContentSection manufacturers={storefront.manufacturers} />
      </>}
      {route.view === "how-we-operate" || route.view === "about" || route.view === "account" || route.view === "payment-return" ? null : (
        <ServiceContactSection onOpenQuote={openQuoteBasket} />
      )}
      <SiteFooter departments={websiteNavigationCategories} />
      {route.view !== "wood" && !previewProduct && !quoteOpen && (
        <WhatsAppLink product={route.view === "product" && route.sku === activeProduct?.sku ? activeProduct : null} />
      )}
      <ProductModal product={previewProduct} publishedOffers={browse.error ? null : browse.index?.products ?? null}
        stockDisplayRule={catalog.displayed?.data.categoryRule?.stockDisplay} onClose={() => setPreviewProduct(null)} onAddToQuote={addToQuote} onSelectRelated={openProductPage} />
      <QuoteDrawer
        isOpen={quoteOpen}
        onSelectRelated={openProductPage}
        isAuthenticated={Boolean(account.session)}
        isAccountLoading={!account.sessionReady}
        quoteLines={quoteLines}
        quoteCount={quoteCount}
        quoteCompany={quoteCompany}
        buyerContact={buyerContact}
        quoteEmail={quoteEmail}
        buyerPhone={buyerPhone}
        deliveryLocation={deliveryLocation}
        quoteNotes={quoteNotes}
        quoteStatus={quoteStatus}
        isSubmitting={quoteSubmitting}
        onClose={() => setQuoteOpen(false)}
        onCompanyChange={setQuoteCompany}
        onContactChange={setBuyerContact}
        onEmailChange={setQuoteEmail}
        onPhoneChange={setBuyerPhone}
        onDeliveryLocationChange={value => { setDeliveryLocation(value); setFijiConfirmed(false); }}
        fijiConfirmed={fijiConfirmed}
        onFijiChange={setFijiConfirmed}
        onNotesChange={setQuoteNotes}
        onSetLineQty={setLineQty}
        onRemoveLine={removeLine}
        onClear={() => {
          setFijiConfirmed(false);
          setQuoteResult(null);
          setQuoteLines([]);
        }}
        onNewQuote={() => {
          try { window.localStorage.removeItem("greenleaf.lastQuoteRequest"); } catch { /* No persistent request cache. */ }
          setQuoteResult(null);
          setQuoteStatus("");
          setQuoteLines([]);
        }}
        onSubmit={submitQuote}
        quoteResult={quoteResult}
      />
    </main>
    </OfferPrices>
  );
}
