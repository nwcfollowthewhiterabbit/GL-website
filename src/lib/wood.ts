import type { WoodProduct, WoodSelection } from "../types";

export function woodPath(id = "", category = "", search = "") {
  const params = new URLSearchParams();
  if (id) params.set("id", id);
  if (category) params.set("category", category);
  if (search) params.set("q", search);
  return "/wooden-furniture" + (params.toString() ? `?${params}` : "");
}

function normalized(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function searchWood(products: WoodProduct[], query: string) {
  const text = normalized(query);
  if (!text) return products;
  const compact = text.replace(/ /g, "");
  const terms = text.split(" ");
  const ranked = products.map((product) => {
    const codes = [product.sku, product.legacySku || ""].map((value) => normalized(value).replace(/ /g, ""));
    const label = normalized(`wooden furniture ${product.category} ${product.name} ${product.sku} ${product.legacySku || ""}`);
    const rank = codes.includes(compact) ? 3 : codes.some((code) => code.startsWith(compact)) ? 2
      : terms.every((term) => label.includes(term)) ? 1 : 0;
    return { product, rank };
  });
  return ranked.filter(({ rank }) => rank).sort((a, b) => b.rank - a.rank).map(({ product }) => product);
}

// Only restore selections in the format the form can produce. Never downgrade a
// damaged configuration into a regular line for a similarly named product.
export function isWoodSelection(value: unknown): value is WoodSelection {
  if (!value || typeof value !== "object") return false;
  const { id, choices } = value as WoodSelection;
  return typeof id === "string" && !!id && !!choices && typeof choices === "object" && !Array.isArray(choices)
    && Object.values(choices).every((list) => Array.isArray(list) && list.every((v) => typeof v === "string"));
}
