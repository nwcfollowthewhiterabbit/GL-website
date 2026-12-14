import { readFileSync } from "node:fs";
import { greenLeaf } from "./legacy-sync-rules.mjs";
import { reviewedSpecSql } from "./reviewed-product-specs.mjs";
import { imageReadySql, reviewedDescriptionMatchSql, reviewedDescriptionSql, reviewedImageSql } from "./catalog-verified-content.mjs";
import { getErpPool } from "./erpnext-db.mjs";

export { EXCLUDED_STOREFRONT_GROUPS } from "../src/lib/catalogNavigation.mjs";

// Decision 4B, 2026-12-12 workbook, “Cookware details” rows marked only
// “Product details needed”. A renamed SKU or a move to another group ends the exception.
const cookwareSkus = JSON.parse(readFileSync(new URL("./cookware-description-exceptions.json", import.meta.url), "utf8"));
if (cookwareSkus.length !== 120 || new Set(cookwareSkus).size !== 120 ||
    !cookwareSkus.every(sku => typeof sku === "string" && /^[A-Za-z0-9._-]+$/.test(sku))) {
  throw new Error("Invalid approved Cookware item codes");
}
// Use byte-exact comparisons even on ERP tables with case-insensitive collations.
const approvedCookware = greenLeaf ? `(
  HEX(i.item_group) = HEX('Cookware')
  AND TRIM(IFNULL(i.item_name, '')) <> ''
  AND HEX(i.name) IN (${cookwareSkus.map(sku => `HEX('${sku}')`).join(", ")})
)` : "FALSE";

let publicationSql;

export async function getCatalogPublicationSql() {
  if (publicationSql) return publicationSql;

  const [rows] = await getErpPool().execute(
    `
      SELECT COLUMN_NAME
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'tabItem'
        AND COLUMN_NAME IN ('description', 'web_long_description', 'thumbnail', 'woocommerce_description', 'manufacturer', 'manufacturer_part_no', 'stock_uom', 'image')
    `
  );
  const columns = new Set(rows.map((row) => row.COLUMN_NAME));
  const primaryDescription = columns.has("web_long_description")
    ? "COALESCE(NULLIF(i.web_long_description, ''), NULLIF(i.description, ''), '')"
    : "COALESCE(NULLIF(i.description, ''), '')";
  const descriptionValue = columns.has("woocommerce_description") ? reviewedDescriptionSql(primaryDescription) : primaryDescription;
  const imageValue = columns.has("thumbnail") ? reviewedImageSql("i") : "i.image";
  const imageReady = imageReadySql("i", columns.has("thumbnail"));
  const priceImageReady = imageReadySql("item", columns.has("thumbnail"));
  const cleanDescription = `
    TRIM(
      REGEXP_REPLACE(
        ${primaryDescription},
        '<[^>]*>',
        ' '
      )
    )
  `;
  const cleanPrimaryReady = `
    CHAR_LENGTH(${cleanDescription}) >= 24
    AND LOWER(${cleanDescription}) <> LOWER(TRIM(COALESCE(NULLIF(i.item_name, ''), i.name)))
  `;
  const primaryReady = columns.has("woocommerce_description")
    ? `((${cleanPrimaryReady}) OR (${reviewedDescriptionMatchSql(primaryDescription)}))`
    : cleanPrimaryReady;

  const specMatch = reviewedSpecSql(columns);
  const descriptionReady = `((${primaryReady}) OR ${specMatch})`;

  publicationSql = {
    hasThumbnail: columns.has("thumbnail"),
    hasSpecFields: columns.has("manufacturer") && columns.has("manufacturer_part_no"),
    specMatch,
    primaryReady,
    imageValue,
    priceImageReady,
    descriptionValue,
    descriptionReady,
    productReady: `
      (${imageReady})
      AND price.item_code IS NOT NULL
      AND (${descriptionReady} OR ${approvedCookware})
    `
  };
  return publicationSql;
}
