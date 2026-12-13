import { slugify } from "../src/lib/catalogNavigation.mjs";

// Older ERP rows used a generic Source Label and included the edition in Title.
// Editors can now use the same Source Label (brand) for each new edition.
function catalogueBrand(title, label) {
  const source = label?.trim();
  if (source && !/^(?:(?:company|product|manufacturer|supplier|brand)\s+)?catalog(?:ue)?s?$/i.test(source)) return source;
  return title.replace(/\b(?:catalog(?:ue)?s?|(?:19|20)\d{2}|v\d+)\b/gi, " ")
    .replace(/\s+/g, " ").replace(/^[\s–—-]+|[\s–—-]+$/g, "") || title;
}

function pdfUrl(value) {
  const url = value.trim();
  try {
    const parsed = url.startsWith("/files/")
      ? new URL(url, "https://" + (process.env.ERPNEXT_SITE_NAME || "erp.greenleafpacific.com"))
      : new URL(url, "https://greenleafpacific.com");
    const path = decodeURIComponent(parsed.pathname);
    if (!/^(https:\/\/|\/(?:files|catalogues|image\/catalogues)\/)/i.test(url) ||
      parsed.protocol !== "https:" || parsed.username || parsed.password ||
      !/\.pdf$/i.test(path) || /(?:^|\/)private\/|[\\%]|\/\.\.?\//i.test(path)) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

// Rows arrive in display order, with a separate publication timestamp for picking an edition.
export function publishedCatalogues(rows) {
  const brands = new Map();
  for (const row of rows) {
    const title = row.title.trim() || row.name;
    const brand = catalogueBrand(title, row.source_label);
    const key = brand.toLowerCase();
    const fileUrl = pdfUrl(row.file_url);
    if (!fileUrl) continue;
    const previous = brands.get(key);
    if (!previous || row.modified > previous.row.modified) brands.set(key, { row, brand, title, fileUrl });
  }
  return Array.from(brands.values(), ({ row, brand, title, fileUrl }) => ({
    id: slugify(row.catalog_id || row.name), brand, title,
    description: row.description || "", fileUrl,
    coverImage: row.cover_image || "", sourceLabel: row.source_label || "Catalogue"
  }));
}
