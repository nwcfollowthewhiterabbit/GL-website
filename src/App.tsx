import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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
import { NotFoundPage, PolicyPage, policyContent } from "./components/PolicyPage";
import { ProductDetailPage } from "./components/ProductDetailPage";
import { ProductModal } from "./components/ProductModal";
import { QuoteDrawer } from "./components/QuoteDrawer";
import { RecommendedProductsSection } from "./components/RecommendedProductsSection";
import { ServiceContactSection } from "./components/ServiceContactSection";
import { SiteFooter } from "./components/SiteFooter";
import { SiteHeader } from "./components/SiteHeader";
import { matchedItemGroups, websiteCategoryCount } from "./data/websiteCategories";
import { useCustomerAccount } from "./hooks/useCustomerAccount";
import { useStorefrontContent } from "./hooks/useStorefrontContent";
import { type CatalogSeed, useCatalogPage } from "./hooks/useCatalogPage";
import { useRouteScroll } from "./hooks/useRouteScroll";
import { useTheme } from "./hooks/useTheme";
import {
  ResourceNotFound,
  createQuoteRequest,
  purgeLegacyQuoteDetails,
  fetchCatalogProduct,
  fetchCatalogFacets,
  catalogProductsPath,
  fetchCatalogSuggestions,
  fetchItemGroups
} from "./lib/api";
import { catalogPath, departmentCategoryPath, findCategoryBySlug, parseStorefrontRoute, productPath, type StorefrontRoute } from "./lib/routes";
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
  const [itemGroups, setItemGroups] = useState<ItemGroup[]>([]);
  const [route, setRoute] = useState<StorefrontRoute>(() => initialRoute || parseStorefrontRoute());
  const catalogVisible = route.view === "catalog";
  const catalogRoute = route.view === "catalog" ? route : null;
  const searchTerm = catalogRoute?.search || "";
  const sortOverride = catalogRoute?.sort || "";
  const page = catalogRoute?.page || 1;
  const [searchFocused, setSearchFocused] = useState(false);
  const [facetsFailed, setFacetsFailed] = useState(false);
  const [activeProduct, setActiveProduct] = useState<CatalogProduct | null>(null);
  const [previewProduct, setPreviewProduct] = useState<CatalogProduct | null>(null);
  const [productLoading, setProductLoading] = useState(false);
  const [productUnavailable, setProductUnavailable] = useState(false);
  const [catalogFacets, setCatalogFacets] = useState<CatalogFacets | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [catalogSuggestions, setCatalogSuggestions] = useState<CatalogSuggestion[]>([]);
  const [suggestionsQuery, setSuggestionsQuery] = useState("");
  const [catalogSuggestionsLoading, setCatalogSuggestionsLoading] = useState(false);
  const [quoteSubmitting, setQuoteSubmitting] = useState(false);
  const [quoteResult, setQuoteResult] = useState<QuoteResult | null>(null);
  const storefront = useStorefrontContent(catalogVisible, route.view === "catalog" && !!route.home);
  const account = useCustomerAccount(route.view === "account");
  const { theme, toggleTheme } = useTheme();
  const websiteNavigationCategories = storefront.departments;

  useEffect(() => {
    window.history.scrollRestoration = "manual";
    const handlePopState = () => setRoute(parseStorefrontRoute());
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useRouteScroll(route);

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

  const slug = catalogRoute?.categorySlug;
  const seedMatchesDocument = seed && typeof location !== "undefined" && seed.documentPath === location.pathname + location.search;
  const department = websiteNavigationCategories.find(entry => entry.id === slug);
  const departmentId = department?.id || (seedMatchesDocument ? seed.departmentId : "");
  const groupSlug = departmentId ? catalogRoute?.itemGroupSlug : slug;
  const groupNames = department ? matchedItemGroups(department, itemGroups) : itemGroups.map(group => group.name);
  const activeCategory = findCategoryBySlug(groupNames, groupSlug) || (seedMatchesDocument ? seed.category : "");
  const activeWebsiteCategory = departmentId;
  const departmentGroups = department && itemGroups.length ? matchedItemGroups(department, itemGroups).join(",")
    : seedMatchesDocument ? seed.categories : "";
  const unresolved = Boolean((groupSlug && !activeCategory) || (departmentId && !activeCategory && !departmentGroups));
  const invalidCategory = unresolved && (facetsFailed || itemGroups.length > 0);
  const catalogSort = sortOverride || (slug || searchTerm.trim() ? "featured" : "popular");

  function listPath(category: string, categories: string, requestedPage: number, filtered: boolean) {
    return catalogProductsPath({
      page: requestedPage, pageSize: PAGE_SIZE, q: searchTerm.trim(), category,
      categories: category ? "" : categories, sort: sortOverride || (filtered || searchTerm.trim() ? "featured" : "popular")
    });
  }
  const requestedList = catalogVisible && !unresolved ? listPath(activeCategory, departmentGroups, page, Boolean(slug)) : "";
  const catalog = useCatalogPage(requestedList, seed, Boolean(searchTerm.trim()), catalogAttempt);
  const products = catalog.displayed?.data.products || [];
  const catalogState = invalidCategory ? "unavailable" : catalog.state;
  const lastCatalogPath = useRef("/catalog");

  useEffect(() => {
    if (!catalogVisible) return;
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
            const visible = groups.filter((group: ItemGroup) => group.itemCount > 0);
            setItemGroups(visible);
            setFacetsFailed(!visible.length);
          })
          .catch(() => { if (current) setFacetsFailed(true); });
      });
    return () => { current = false; };
  }, [catalogVisible, catalogAttempt]);

  useEffect(() => {
    const q = searchTerm.trim();
    if (!catalogVisible || !searchFocused || !q) {
      setCatalogSuggestions([]);
      setCatalogSuggestionsLoading(false);
      return;
    }

    let ignore = false;
    setCatalogSuggestionsLoading(true);
    const timer = window.setTimeout(() => {
      fetchCatalogSuggestions(q, 8)
        .then((suggestions) => {
          if (ignore) return;
          const lower = q.toLowerCase();
          const departmentSuggestions = websiteNavigationCategories
            .filter((department) => department.label.toLowerCase().includes(lower))
            .slice(0, 3)
            .map((department) => ({
              id: `department:${department.id}`,
              type: "department" as const,
              label: department.label,
              detail: "Department",
              departmentId: department.id
            }));
          setSuggestionsQuery(q);
          setCatalogSuggestions([...departmentSuggestions, ...suggestions].slice(0, 8));
        })
        .catch(() => {
          if (!ignore) setCatalogSuggestions([]);
        })
        .finally(() => {
          if (!ignore) setCatalogSuggestionsLoading(false);
        });
    }, 120);

    return () => {
      ignore = true;
      window.clearTimeout(timer);
    };
  }, [catalogVisible, searchFocused, searchTerm, websiteNavigationCategories]);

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
    if (account.session && new URLSearchParams(window.location.search).get("basket") === "1") setQuoteOpen(true);
  }, [account.session?.email]);

  const quoteCount = quoteLines.reduce((sum, line) => sum + line.qty, 0);

  const visibleCategories = useMemo(() => {
    return websiteNavigationCategories.map((category) => ({
      ...category,
      itemCount: websiteCategoryCount(category, itemGroups),
      availableItemGroups: matchedItemGroups(category, itemGroups)
    }));
  }, [itemGroups, websiteNavigationCategories]);

  const topFacetGroups = useMemo(() => {
    const activeDepartment = websiteNavigationCategories.find((category) => category.id === activeWebsiteCategory);
    if (activeDepartment) {
      const allowed = new Set(matchedItemGroups(activeDepartment, itemGroups));
      return itemGroups
        .filter((group) => allowed.has(group.name) && group.itemCount > 0)
        .sort((a, b) => b.itemCount - a.itemCount);
    }
    return itemGroups.filter((group) => !group.isGroup && group.itemCount > 0).sort((a, b) => b.itemCount - a.itemCount);
  }, [activeWebsiteCategory, itemGroups, websiteNavigationCategories]);

  const productCount = catalog.displayed?.data.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(productCount / PAGE_SIZE));

  function navigate(path: string, nextRoute = parseStorefrontRoute(path, "")) {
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

  function changeCatalog(pathname: string, search: string, sort: string, nextPage = 1, replace = false) {
    const params = new URLSearchParams();
    if (search) params.set("q", search);
    if (sort) params.set("sort", sort);
    if (nextPage > 1) params.set("page", String(nextPage));
    const path = pathname + (params.size ? "?" + params : "") + "#catalog";
    if (replace) {
      window.history.replaceState({}, "", path);
      setRoute(parseStorefrontRoute(path, ""));
    } else navigate(path);
  }

  function categoryPath(category: string) {
    return department?.itemGroups.includes(category) ? departmentCategoryPath(department.id, category) : catalogPath(category);
  }
  function setCategory(category: string, search = searchTerm) {
    changeCatalog(categoryPath(category), search, sortOverride);
  }
  function setDepartment(id: string, search = searchTerm) {
    changeCatalog(id ? "/catalog/" + id : "/catalog", search, sortOverride);
  }
  const currentCatalogPath = catalogRoute?.categorySlug
    ? "/catalog/" + catalogRoute.categorySlug + (catalogRoute.itemGroupSlug ? "/" + catalogRoute.itemGroupSlug : "") : "/catalog";
  function setSearch(value: string) {
    changeCatalog(location.pathname === "/" ? "/" : currentCatalogPath, value, sortOverride, 1, true);
  }
  function setSort(value: string) {
    changeCatalog(currentCatalogPath, searchTerm, value);
  }
  function setPage(value: number) {
    changeCatalog(currentCatalogPath, searchTerm, sortOverride, value);
  }
  function prefetchDepartment(id: string) {
    const next = websiteNavigationCategories.find(entry => entry.id === id);
    const categories = next ? matchedItemGroups(next, itemGroups).join(",") : "";
    if (!id || categories) catalog.prefetch(listPath("", categories, 1, Boolean(id)));
  }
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
      setDepartment(suggestion.departmentId, "");
      return;
    }

    if (suggestion.type === "item_group" && suggestion.category) {
      setCategory(suggestion.category, "");
    }
  }

  function backToCatalog() {
    navigate(lastCatalogPath.current);
  }

  function addToQuote(product: CatalogProduct) {
    if (quoteResult) {
      try { window.localStorage.removeItem("greenleaf.lastQuoteRequest"); } catch { /* No persistent request cache. */ }
    }
    setQuoteResult(null);
    setQuoteLines((current) => {
      const unresolved = !product.wood && current.find((line) => !line.wood && !line.unitConfirmed && line.sku === product.sku);
      if (unresolved) {
        return current.map((line) => line === unresolved ? basketLine(product, line.qty, true) : line);
      }
      const key = offerKey(product);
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
      return "Adjust each quantity to the selling multiple shown in your basket.";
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
    if (!account.session) { setQuoteStatus("Sign in or create an account to request a quote. Your basket is saved."); return; }
    const validationError = validateQuoteForm(true);
    if (validationError) {
      setQuoteResult(null);
      setQuoteStatus(validationError);
      return;
    }

    const sessionIsCurrent = account.captureSession();
    const unconfirmed = "The request could not be confirmed. Your basket is saved. Try again from this tab to check the same request.";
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
        setQuoteStatus(`${line?.sku || "This item"} must be ordered in multiples of ${line?.packingUnit || "the displayed pack"}. Review its quantity in the basket.`);
      } else if (data.mode === "validation_failed") {
        setQuoteStatus("A selected product, pack or quantity has changed. Remove the affected line and choose a current selling unit from the catalog.");
      } else if (data.mode === "validated_dry_run") {
        setQuoteResult(quoteResultFromResponse(data, quoteEmail, { dryRun: true }));
        setQuoteStatus("Validated locally. ERPNext REST credentials are not configured.");
      } else {
        const errors: Record<string, string> = {
          erpnext_quote_unavailable: unconfirmed,
          account_login_required: "Your session has expired. Sign in again; your basket is saved.",
          authentication_required: "Your session has expired. Sign in again; your basket is saved.",
          account_email_mismatch: "Your account has changed. Reload this page before submitting your basket.",
          invalid_quote_lines: "Review the products and quantities in your basket.",
          invalid_customer_details: "Check your contact and delivery details."
        };
        setQuoteStatus(errors[data.error || ""] || "The request was not submitted. Check your basket and try again.");
      }
    } catch {
      if (!sessionIsCurrent()) return;
      setQuoteStatus(unconfirmed);
    } finally {
      setQuoteSubmitting(false);
    }
  }

  return (
    <main className="app">
      <SiteHeader
        departments={websiteNavigationCategories}
        quoteCount={quoteCount}
        theme={theme}
        onToggleTheme={toggleTheme}
        onOpenQuote={() => setQuoteOpen(true)}
      />
      {route.view === "catalog" && route.home ? (
        <HeroSection banners={storefront.banners} />
      ) : null}
      {route.view === "catalog" && route.home && (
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
          onOpenQuote={() => setQuoteOpen(true)}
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
            reference={catalogState === "ready" ? catalog.displayed?.data.reference || null : null}
            catalogState={catalogState}
            products={products}
            itemGroups={itemGroups}
            visibleCategories={visibleCategories}
            topFacetGroups={topFacetGroups}
            activeCategory={activeCategory}
            activeWebsiteCategory={activeWebsiteCategory}
            searchTerm={searchTerm}
            sort={catalogSort}
            page={page}
            productCount={productCount}
            totalPages={totalPages}
            filtersOpen={filtersOpen}
            catalogFacets={catalogFacets}
            searchSuggestions={suggestionsQuery === searchTerm.trim() ? catalogSuggestions : []}
            suggestionsLoading={catalogSuggestionsLoading}
            onRetry={() => setCatalogAttempt(previous => previous + 1)}
            onClear={() => changeCatalog("/catalog", "", "")}
            onDepartmentIntent={prefetchDepartment}
            onCategoryIntent={name => catalog.prefetch(listPath(name, "", 1, true))}
            onPageIntent={value => catalog.prefetch(listPath(activeCategory, departmentGroups, value, Boolean(slug)))}
            onToggleFilters={() => setFiltersOpen((value) => !value)}
            onDepartmentChange={setDepartment}
            onCategoryChange={setCategory}
            onSearchChange={setSearch}
            onSearchFocus={() => setSearchFocused(true)}
            onSortChange={setSort}
            onSelectSuggestion={selectCatalogSuggestion}
            onPageChange={setPage}
            onSelectProduct={openProductPreview}
            onAddToQuote={addToQuote}
          />
          {catalogVisible && !catalogRoute?.home && <HeroSection banners={storefront.banners} />}
          <CatalogServiceBand onOpenQuote={() => setQuoteOpen(true)} />
        </>
      )}
      {route.view === "catalog" && !route.home ? (
        <RecommendedProductsSection products={storefront.recommendedProducts} onSelectProduct={openProductPreview} />
      ) : null}
      {route.view === "catalog" ? <LegacyContentSection manufacturers={storefront.manufacturers} /> : null}
      {route.view === "how-we-operate" || route.view === "about" || route.view === "account" || route.view === "payment-return" ? null : (
        <ServiceContactSection onOpenQuote={() => setQuoteOpen(true)} />
      )}
      <SiteFooter departments={websiteNavigationCategories} />
      <ProductModal product={previewProduct} onClose={() => setPreviewProduct(null)} onAddToQuote={addToQuote} onSelectRelated={openProductPage} />
      <QuoteDrawer
        isOpen={quoteOpen}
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
  );
}
