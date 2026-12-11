import { createHash } from "node:crypto";
import { getBrowseOffers, getCatalogItemGroups, isCatalogFacetGroup } from "./catalog-service.mjs";
import { getWebsiteDepartments } from "./storefront-control-service.mjs";

export function assembleBrowseIndex({ products, orders }, allGroups, allDepartments) {
  const publicGroups = allGroups.filter(isCatalogFacetGroup);
  const publishedNames = new Set(publicGroups.map(group => group.name));
  const parents = new Map(allGroups.map(group => [group.name, group.parent]));
  const directCounts = new Map();
  for (const product of products) directCounts.set(product.category, (directCounts.get(product.category) || 0) + 1);
  const members = new Map(publicGroups.map(group => [group.name, []]));
  for (const name of directCounts.keys()) {
    let ancestor = name;
    const seen = new Set();
    while (ancestor && !seen.has(ancestor)) {
      members.get(ancestor)?.push(name);
      seen.add(ancestor);
      ancestor = parents.get(ancestor);
    }
  }
  const count = names => names.reduce((total, name) => total + (directCounts.get(name) || 0), 0);
  const groups = publicGroups.map(group => ({ ...group, itemCount: count(members.get(group.name)) }));
  const departments = allDepartments.map(dept => ({
    ...dept, itemGroups: [...new Set(dept.itemGroups.filter(name => publishedNames.has(name)))]
  }));
  return {
    version: 1, products, orders, groups, departments, groupMembers: Object.fromEntries(members),
    groupCounts: Object.fromEntries(groups.map(group => [group.name, group.itemCount])),
    departmentCounts: Object.fromEntries(departments.map(dept => [dept.id, count(dept.itemGroups)]))
  };
}

async function loadBrowseIndex() {
  const [offers, groups, { departments }] = await Promise.all([getBrowseOffers(), getCatalogItemGroups(), getWebsiteDepartments()]);
  return assembleBrowseIndex(offers, groups, departments);
}

// One rebuild per active API instance, irrespective of browsers or clicks. Expired data never earns a 304.
export function createBrowseSnapshot(load, now = Date.now) {
  let current;
  let loading;
  let retryAt = 0;
  return async () => {
    if (current && now() < current.expiresAt) return current;
    if (now() < retryAt) throw new Error("catalog_index_retry_later");
    if (!loading) {
      const expiresAt = now() + 15_000;
      loading = Promise.resolve().then(load).then(value => {
        const body = Buffer.from(JSON.stringify(value));
        const etag = 'W/"' + createHash("sha256").update(body).digest("base64url") + '"';
        if (now() >= expiresAt) throw new Error("catalog_index_expired");
        current = current?.etag === etag ? { ...current, expiresAt } : { index: value, body, etag, expiresAt };
        return current;
      }).catch(error => {
        retryAt = now() + 3000;
        throw error;
      }).finally(() => { loading = undefined; });
    }
    return loading;
  };
}

export const readBrowseSnapshot = createBrowseSnapshot(loadBrowseIndex);
export function browseIndexResponse(snapshot = readBrowseSnapshot, now = Date.now) {
  return async (req, res) => {
    try {
      const { body, etag, expiresAt } = await snapshot();
      res.set("Cache-Control", "private, no-cache").set("ETag", etag).set("X-Catalog-Max-Age-Ms", String(Math.max(0, expiresAt - now())));
      const validators = (req.get("If-None-Match") || "").split(",").map(t => t.trim().replace(/^W\//, ""));
      if (validators.includes("*") || validators.includes(etag.slice(2))) return res.status(304).end();
      return res.type("application/json").send(body);
    } catch {
      return res.status(503).set("Cache-Control", "no-store").set("Retry-After", "3").json({ error: "catalog_index_unavailable" });
    }
  };
}
