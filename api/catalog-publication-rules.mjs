import { reviewedSpecSql } from "./reviewed-product-specs.mjs";
import { imageReadySql, reviewedDescriptionMatchSql, reviewedDescriptionSql, reviewedImageSql } from "./catalog-verified-content.mjs";
import { getErpPool } from "./erpnext-db.mjs";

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
      AND IFNULL(price.price_list_rate, 0) > 0
      AND ${descriptionReady}
    `
  };
  return publicationSql;
}
