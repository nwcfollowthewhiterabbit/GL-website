import { parseCatalogLocation } from "./catalogNavigation.mjs";
export { catalogPath, departmentCategoryPath, slugify } from "./catalogNavigation.mjs";

export type StorefrontRoute =
  | { view: "catalog"; home?: true; categorySlug?: string; itemGroupSlug?: string; search?: string; sort?: string; page?: number }
  | { view: "product"; sku: string; uom?: string }
  | { view: "wood"; id: string; category: string; search: string }
  | { view: "account" }
  | { view: "payment-return" }
  | { view: "about" }
  | { view: "how-we-operate" }
  | { view: "policy"; policy: PolicySlug }
  | { view: "not-found" };

export type PolicySlug = "privacy" | "terms" | "shipping" | "returns" | "payment-security";

const policyPaths = new Map<string, PolicySlug>([
  ["/privacy", "privacy"],
  ["/privacy-policy", "privacy"],
  ["/terms", "terms"],
  ["/terms-and-conditions", "terms"],
  ["/shipping", "shipping"],
  ["/delivery", "shipping"],
  ["/returns", "returns"],
  ["/refunds", "returns"],
  ["/cancellation", "returns"],
  ["/payment-security", "payment-security"],
  ["/checkout", "payment-security"]
]);

export function productPath(sku: string, uom?: string) {
  const query = uom ? `?${new URLSearchParams({ uom })}` : "";
  return `/products/${encodeURIComponent(sku)}${query}`;
}

export function parseStorefrontRoute(pathname = window.location.pathname, search = window.location.search): StorefrontRoute {
  const [pathAndQuery] = pathname.split("#");
  const queryIndex = pathAndQuery.indexOf("?");
  const routePath = queryIndex >= 0 ? pathAndQuery.slice(0, queryIndex) : pathAndQuery;
  const query = queryIndex >= 0 ? pathAndQuery.slice(queryIndex) : search;
  const params = new URLSearchParams(query);
  const searchTerm = params.get("q") || undefined;
  const path = routePath.replace(/\/+$/, "") || "/";

  if (path === "/wooden-furniture") {
    const params = new URLSearchParams(query);
    return { view: "wood", id: params.get("id") || "", category: params.get("category") || "", search: searchTerm || "" };
  }

  if (path.startsWith("/products/")) {
    return {
      view: "product",
      sku: decodeURIComponent(path.slice("/products/".length)),
      uom: new URLSearchParams(query).get("uom") || undefined
    };
  }

  const catalog = parseCatalogLocation(pathname, search);
  if (catalog) {
    if (catalog.pathname === "/" && !catalog.search && !catalog.sort && catalog.page === 1) return { view: "catalog", home: true };
    return {
      view: "catalog",
      ...(catalog.categorySlug ? { categorySlug: catalog.categorySlug } : {}),
      ...(catalog.itemGroupSlug ? { itemGroupSlug: catalog.itemGroupSlug } : {}),
      ...(catalog.search ? { search: catalog.search } : {}),
      ...(catalog.sort ? { sort: catalog.sort } : {}),
      ...(catalog.page > 1 ? { page: catalog.page } : {})
    };
  }

  if (["/payment/approved", "/payment/declined", "/payment/cancelled"].includes(path)) {
    return { view: "payment-return" };
  }

  if (path === "/account") {
    return { view: "account" };
  }

  if (path === "/about-us" || path === "/about") {
    return { view: "about" };
  }

  if (path === "/how-we-operate") {
    return { view: "how-we-operate" };
  }

  const policy = policyPaths.get(path);
  if (policy) return { view: "policy", policy };

  return { view: "not-found" };
}
