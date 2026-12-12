import { productDescription } from "./productDescription.mjs";

function normalized(value) {
  return String(value || "").normalize("NFKC").toLowerCase().trim()
    .replace(/(\d)\s*[x×]\s*(?=\d)/g, "$1x").replace(/\s+/g, " ");
}

// A new snapshot owns new product objects. No earlier descriptions or offers
// survive an index replacement, and subsequent keystrokes reuse normalized text.
const searchFields = new WeakMap();
function fieldsFor(product) {
  let fields = searchFields.get(product);
  if (!fields) {
    const sku = normalized(product.sku);
    const name = normalized(product.name);
    const caption = sku + " " + name;
    const description = product.description || "";
    const plain = /[<&]/.test(description) ? productDescription(description, "") : description;
    fields = { sku, name, caption, text: [caption, normalized(product.brand), normalized(product.uom), normalized(product.category), normalized(plain)].join(" ") };
    searchFields.set(product, fields);
  }
  return fields;
}

function matchRank(product, text, terms) {
  const fields = fieldsFor(product);
  if (fields.sku === text) return 0;
  if (fields.name === text) return 1;
  if (fields.sku.includes(text) || fields.name.includes(text)) return 2;
  if (terms.every(term => fields.caption.includes(term))) return 3;
  return terms.every(term => fields.text.includes(term)) ? 4 : -1;
}

// The results grid and autocomplete normally ask for the same selection in one
// render. Keep only that selection per snapshot, regardless of the page number.
const lastSelection = new WeakMap();
function selectOffers(index, query) {
  const text = normalized((query.get("q") || "").trim().slice(0, 100));
  const category = query.get("category") || "";
  const categories = query.get("categories") || "";
  const sort = query.get("sort") || (text || category || categories ? "featured" : "popular");
  const prior = lastSelection.get(index);
  if (prior && prior.text === text && prior.category === category && prior.categories === categories && prior.sort === sort) return prior;

  const members = category ? new Set(Object.prototype.hasOwnProperty.call(index.groupMembers, category) ? index.groupMembers[category] : [])
    : categories ? new Set(categories.split(",").map(name => name.trim())) : null;
  const rule = category ? index.groups.find(group => group.name === category) : undefined;
  const order = sort === "popular" ? null : index.orders[sort === "name_asc" || sort === "name_desc" ? sort : "featured"];
  const terms = text.split(" ");
  const matches = [];
  const ranks = [[], [], [], [], []];
  for (let i = 0; i < index.products.length; i++) {
    const product = index.products[order ? order[i] : i];
    if (members && !members.has(product.category)) continue;
    if (text) {
      const rank = matchRank(product, text, terms);
      if (rank === -1) continue;
      ranks[rank].push(product);
    }
    matches.push(product);
  }
  const ranked = text ? ranks.flat() : matches;
  const selection = { text, category, categories, sort, terms, members, rule,
    offers: text && sort === "featured" ? ranked : matches, ranked, exact: ranks[0].length + ranks[1].length };
  lastSelection.set(index, selection);
  return selection;
}

export function selectCatalogPage(index, path) {
  if (!path) return null;
  const query = new URLSearchParams(path.split("?")[1]);
  const page = Math.max(1, Number(query.get("page")) || 1);
  const pageSize = Math.max(1, Number(query.get("pageSize")) || 12);
  const { offers, rule } = selectOffers(index, query);
  const start = (page - 1) * pageSize;
  const products = offers.slice(start, start + pageSize);
  return { page, pageSize, total: offers.length, categoryRule: rule,
    products: rule ? products.map(product => ({ ...product, stockDisplay: product.stockDisplayOverride || rule.stockDisplay })) : products };
}

function productSuggestion(product) {
  return {
    id: JSON.stringify(["product", product.sku, product.uom]),
    type: "product", label: product.name, detail: [product.sku, product.uom, product.category].filter(Boolean).join(" · "),
    uom: product.uom, sku: product.sku, category: product.category, image: product.image || null
  };
}

export function selectCatalogSuggestions(index, path, limit = 8) {
  if (!path || limit < 1) return [];
  const query = new URLSearchParams(path.split("?")[1]);
  if (!query.get("q")?.trim()) return [];
  const { ranked, exact, terms, members, category } = selectOffers(index, query);
  const matchesName = name => {
    const label = normalized(name);
    return terms.every(term => label.includes(term));
  };
  const navigation = [];
  if (!members) {
    for (const department of index.departments) {
      if (index.departmentCounts[department.id] && matchesName(department.label)) {
        navigation.push({ id: "department:" + department.id, type: "department", label: department.label,
          detail: "Department", departmentId: department.id });
      }
    }
  }
  for (const group of index.groups) {
    const inScope = category ? group.name === category : !members || members.has(group.name);
    const count = index.groupCounts[group.name];
    if (inScope && count > 0 && matchesName(group.name)) {
      navigation.push({ id: "item_group:" + group.name, type: "item_group", label: group.name, category: group.name,
        detail: count.toLocaleString() + (count === 1 ? " offer" : " offers") });
    }
  }
  const products = ranked.slice(0, limit).map(productSuggestion);
  return [...products.slice(0, exact), ...navigation.slice(0, 4), ...products.slice(exact)].slice(0, limit);
}
