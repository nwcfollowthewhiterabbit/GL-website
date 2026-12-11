export const EXCLUDED_STOREFRONT_GROUPS = [
  "Expences",
  "Freight",
  "Fuel",
  "Labor",
  "Office Expences",
  "Raw Material",
  "Sub Assemblies",
  "TAXES",
  "Utility",
  "All Item Groups",
  "Products",
  "Construction project activities"
];
const hiddenGroups = new Set(EXCLUDED_STOREFRONT_GROUPS);
export function isPublicCatalogGroup(group) {
  return group.showOnStorefront !== false && !hiddenGroups.has(group.name) && !hiddenGroups.has(group.parent);
}

const sorts = new Set(["popular", "featured", "name_asc", "name_desc"]);
const all = Object.freeze({ departmentId: "", category: "", categories: "" });

export function slugify(value) {
  return String(value || "").toLowerCase().trim().replaceAll("&", "and").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
export function catalogPath(category = "") {
  return category ? "/catalog/" + slugify(category) : "/catalog";
}
export function departmentCategoryPath(departmentId, category) {
  return departmentId ? "/catalog/" + departmentId + (category ? "/" + slugify(category) : "") : catalogPath(category);
}

// Entries supplied here come from public navigation. A published group may currently have zero offers.
export function catalogRouteMap(groups, departments, { includeLegacy = false } = {}) {
  const names = new Set(groups.filter(group => includeLegacy ? group.showOnStorefront !== false : isPublicCatalogGroup(group)).map(group => group.name));
  const routes = new Map();
  for (const name of names) {
    const path = catalogPath(name);
    if (!routes.has(path)) routes.set(path, { ...all, category: name });
  }
  for (const department of departments) {
    const path = departmentCategoryPath(department.id, "");
    const members = [...new Set(department.itemGroups.filter(name => names.has(name)))];
    routes.set(path, { ...all, departmentId: department.id, label: department.label, categories: members.join(",") });
    for (const category of members) {
      const child = departmentCategoryPath(department.id, category);
      if (!routes.has(child)) routes.set(child, { ...all, departmentId: department.id, category });
    }
  }
  return routes;
}

export function parseCatalogLocation(input, additionalSearch = "") {
  const withoutHash = input.split("#")[0];
  const mark = withoutHash.indexOf("?");
  const query = mark === -1 ? additionalSearch.split("#")[0] : withoutHash.slice(mark);
  const rawPath = mark === -1 ? withoutHash : withoutHash.slice(0, mark);
  const pathname = rawPath.replace(/\/+$/, "") || "/";
  if (pathname !== "/" && !/^\/catalog(?:\/[^/]+){0,2}$/.test(pathname)) return null;
  const [, , categorySlug, itemGroupSlug] = pathname.split("/");
  const params = new URLSearchParams(query);
  const search = params.get("q") || "";
  const rawSort = params.get("sort") || "";
  const rawPage = params.get("page") || "1";
  const page = Number(rawPage);
  const validPage = Number.isSafeInteger(page) && page >= 1 && page <= 1000;
  return { documentPath: rawPath + query, pathname, categorySlug, itemGroupSlug, search, sort: sorts.has(rawSort) ? rawSort : "",
    page: validPage ? page : 1, validQuery: search.length <= 100 && (!rawSort || sorts.has(rawSort)) && validPage };
}

export function resolveCatalogSelection(routes, documentPath, seed) {
  const parsed = parseCatalogLocation(documentPath);
  if (!parsed) return null;
  if (!parsed.categorySlug) return all;
  const selected = routes ? routes.get(parsed.pathname) : seed?.documentPath === parsed.documentPath ? seed : null;
  if (!selected || selected.selectable === false || (!selected.category && !selected.categories)) return null;
  if (!routes && departmentCategoryPath(selected.departmentId, selected.category) !== parsed.pathname) return null;
  return selected;
}

export function catalogUrl(pathname, search = "", sort = "", page = 1) {
  const params = new URLSearchParams();
  if (search) params.set("q", search);
  if (sort && sorts.has(sort)) params.set("sort", sort);
  if (page > 1) params.set("page", String(page));
  return pathname + (params.size ? "?" + params : "");
}

// Input and output are regular shareable URLs. History changes belong to the caller.
export function catalogActionPath(routes, currentUrl, action) {
  const current = parseCatalogLocation(currentUrl);
  if (!current) return null;
  if (action.type === "clear") return "/catalog";
  let { pathname, search, sort, page } = current;
  const active = resolveCatalogSelection(routes, currentUrl);
  switch (action.type) {
    case "all":
    case "department": {
      const dept = action.type === "department" ? action.id : "";
      const target = departmentCategoryPath(dept, "");
      if (dept && routes && resolveCatalogSelection(routes, target)?.departmentId !== dept) return null;
      if (target !== pathname && !(pathname === "/" && !dept)) { pathname = target; page = 1; }
      break;
    }
    case "group": {
      const name = action.name;
      const dept = active?.departmentId || action.departmentId || (current.itemGroupSlug ? current.categorySlug : "");
      const nested = dept ? departmentCategoryPath(dept, name) : "";
      let target = nested && (!routes || !name || resolveCatalogSelection(routes, nested)?.category === name) ? nested : catalogPath(name);
      if (!name && pathname === "/" && !dept) target = "/";
      if (name && routes && resolveCatalogSelection(routes, target)?.category !== name) return null;
      if (target !== pathname) { pathname = target; page = 1; }
      break;
    }
    case "search":
      if (action.value !== search) { search = action.value; page = 1; }
      break;
    case "sort":
      if (!sorts.has(action.value)) return null;
      if (action.value !== (sort || (current.categorySlug || search.trim() ? "featured" : "popular"))) { sort = action.value; page = 1; }
      break;
    case "page":
      if (!Number.isSafeInteger(action.value) || action.value < 1 || action.value > 1000) return null;
      page = action.value;
      break;
    default:
      return null;
  }
  if ("search" in action && action.search !== undefined && action.search !== search) { search = action.search; page = 1; }
  if (pathname === current.pathname && search === current.search && sort === current.sort && page === current.page) return current.documentPath;
  return catalogUrl(pathname, search, sort, page);
}
