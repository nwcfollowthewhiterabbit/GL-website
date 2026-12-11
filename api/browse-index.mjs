import { warmFirstCatalogPhotos } from "./catalog-first-photos.mjs";
import { createHash } from "node:crypto";
import { getBrowseOffers } from "./catalog-service.mjs";
import { getWebsiteDepartments } from "./storefront-control-service.mjs";
import { getBrowseGroupMetadata } from "./storefront-rules.mjs";
import { isPublicCatalogGroup } from "../src/lib/catalogNavigation.mjs";

export function assembleBrowseIndex({ products, orders }, allGroups, allDepartments) {
  const directCounts = new Map();
  for (const product of products) directCounts.set(product.category, (directCounts.get(product.category) || 0) + 1);
  const publicGroups = allGroups.filter(group => directCounts.has(group.name) && isPublicCatalogGroup(group));
  const publishedNames = new Set(publicGroups.map(group => group.name));
  const parents = new Map(allGroups.map(group => [group.name, group.parent]));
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
  const [offers, groups, { departments }] = await Promise.all([getBrowseOffers(), getBrowseGroupMetadata(), getWebsiteDepartments()]);
  const index = assembleBrowseIndex(offers, groups, departments);
  warmFirstCatalogPhotos(index);
  return index;
}

// One rebuild per active API instance, irrespective of browsers or clicks. Expired data never earns a 304.
export function createBrowseSnapshot(load, now = Date.now, { schedule = setTimeout, continuous = false } = {}) {
  let current;
  let loading;
  let retryAt = 0;
  let warmUntil = 0;
  let timer;
  let warming = false;
  let backgroundRetry = 3000;

  function arm(delay) {
    if (timer || !warming || (!continuous && now() + delay > warmUntil)) return;
    timer = schedule(() => {
      timer = undefined;
      rebuild().catch(() => {
        arm(backgroundRetry);
        backgroundRetry = Math.min(60_000, backgroundRetry * 2);
      });
    }, Math.max(1, delay));
    timer?.unref?.();
  }

  async function rebuild() {
    if (now() < retryAt) throw new Error("catalog_index_retry_later");
    if (!loading) {
      const expiresAt = now() + 15_000;
      loading = Promise.resolve().then(load).then(value => {
        const body = Buffer.from(JSON.stringify(value));
        const etag = 'W/"' + createHash("sha256").update(body).digest("base64url") + '"';
        if (now() >= expiresAt) throw new Error("catalog_index_expired");
        current = current?.etag === etag ? { ...current, expiresAt } : { index: value, body, etag, expiresAt };
        // Start the next build early enough to overlap the two validity windows.
        // Keep the original expiry when a refresh fails or takes too long.
        const duration = now() - (expiresAt - 15_000);
        backgroundRetry = 3000;
        arm(Math.max(1000, expiresAt - now() - Math.min(5000, Math.max(1500, duration + 500))));
        return current;
      }).catch(error => {
        retryAt = now() + 3000;
        throw error;
      }).finally(() => { loading = undefined; });
    }
    return loading;
  }

  async function read() {
    warmUntil = now() + 45_000;
    if (current && now() < current.expiresAt) {
      if (!loading) arm(Math.max(1, current.expiresAt - now() - 1500));
      return current;
    }
    return rebuild();
  }

  // Only the listening API starts background work. CLI imports remain passive.
  read.peek = () => current && now() < current.expiresAt ? current : null;
  read.startWarmup = () => {
    warming = true;
    warmUntil = now() + 45_000;
    arm(1);
  };
  return read;
}

export const readBrowseSnapshot = createBrowseSnapshot(loadBrowseIndex, Date.now, {
  // Keep the primary storefront ready between visitors. Other instances stop when idle.
  continuous: process.env.STORE_PUBLIC_URL?.replace(/\/+$/, "") === "https://greenleafpacific.com"
});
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
