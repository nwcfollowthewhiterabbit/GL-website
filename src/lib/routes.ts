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

export function slugify(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const catalogSorts = ["popular", "featured", "name_asc", "name_desc"];

export function catalogPath(category?: string) {
  if (!category) return "/catalog";
  return `/catalog/${slugify(category)}`;
}

export function departmentCategoryPath(departmentId: string, category: string) {
  if (!departmentId) return catalogPath(category);
  return `/catalog/${departmentId}/${slugify(category)}`;
}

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
  const sort = params.get("sort") || "";
  const page = Number(params.get("page"));
  const catalogOptions = {
    ...(searchTerm ? { search: searchTerm } : {}),
    ...(catalogSorts.includes(sort) ? { sort } : {}),
    ...(Number.isSafeInteger(page) && page > 1 ? { page } : {})
  };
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

  if (path.startsWith("/catalog/")) {
    const [categorySlug, itemGroupSlug] = path
      .slice("/catalog/".length)
      .split("/")
      .filter(Boolean);
    return {
      view: "catalog",
      categorySlug,
      itemGroupSlug,
      ...catalogOptions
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

  if (path !== "/" && path !== "/catalog") return { view: "not-found" };

  if (path === "/" && !Object.keys(catalogOptions).length) return { view: "catalog", home: true };
  return { view: "catalog", ...catalogOptions };
}

export function findCategoryBySlug(categories: string[], slug?: string) {
  if (!slug) return "";
  return categories.find((category) => slugify(category) === slug) || "";
}
