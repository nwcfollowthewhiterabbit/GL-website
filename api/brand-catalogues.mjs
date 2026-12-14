// Older catalogues predate the "Category: … | Brand: …" description convention.
function legacyBrand(title) {
  return title.split(/\s+—\s+/)[0].replace(/\b(?:catalog(?:ue)?s?|(?:19|20)\d{2}|v\d+)\b/gi, " ")
    .replace(/\s+/g, " ").replace(/^[\s–—-]+|[\s–—-]+$/g, "") || title;
}

function publicResource(value) {
  const url = value.trim();
  if (!/^(https:\/\/|\/(?:files|catalogues|image\/catalogues)\/)/i.test(url) || /[\\\r\n]/.test(url)) return null;
  try {
    const parsed = url.startsWith("/files/")
      ? new URL(url, "https://" + (process.env.ERPNEXT_SITE_NAME || "erp.greenleafpacific.com"))
      : new URL(url, "https://greenleafpacific.com");
    const path = decodeURIComponent(parsed.pathname);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password ||
      /(?:^|\/)private\/|[\\%]|\/\.\.?\//i.test(path)) return null;
    return { fileUrl: parsed.href, isPdf: /\.pdf$/i.test(path) };
  } catch {
    return null;
  }
}

// ERP owns selection and sort order. A brand may have several ranges, parts of
// one PDF catalogue, or a link to the same site under different categories.
export function publishedCatalogues(rows) {
  const result = [];
  for (const row of rows) {
    const link = publicResource(row.file_url);
    if (!link) continue;
    const title = row.title.trim() || row.name;
    const description = row.description || "";
    const category = description.match(/(?:^|\|)\s*category\s*:\s*([^|]+)/i)?.[1].trim() || "General";
    const brand = description.match(/(?:^|\|)\s*brand\s*:\s*([^|]+)/i)?.[1].trim() || legacyBrand(title);
    result.push({
      id: row.catalog_id || row.name, category, brand, title, description, ...link,
      coverImage: row.cover_image || "",
      sourceLabel: row.source_label?.trim() || (link.isPdf ? "Download" : "Visit website")
    });
  }
  return result;
}
