import postcss from "postcss";

// These are the classes rendered by the catalog SSI fragment and its fallback
// navigation. Reuse their actual cascade, including mobile breakpoints and theme.
const previewClasses = new Set([
  "shell", "section", "catalog-preview-layout", "catalog-preview-menu", "catalog-nav-button",
  "product-grid", "product-card", "product-card__image", "product-card__body"
]);

export function catalogPreviewStyles(css) {
  const sheet = postcss.parse(css);
  sheet.walkRules(rule => {
    const selectors = rule.selectors.filter(selector => {
      const plain = selector.replace(/"[^"]*"|'[^']*'/g, "");
      return [...plain.matchAll(/\.([\w-]+)|#([\w-]+)/g)].every(([, name, id]) =>
        name ? previewClasses.has(name) : id === "root");
    });
    if (selectors.length) rule.selectors = selectors;
    else rule.remove();
  });
  sheet.walkAtRules(atRule => {
    // WebKit can suppress the first catalog paint while head-discovered font
    // faces load. The regular application stylesheet owns the branded fonts.
    if (atRule.name === "media" && atRule.nodes.length) return;
    atRule.remove();
  });
  return sheet.toString();
}
