import { readBrowseSnapshot } from "./browse-index.mjs";
import { firstCatalogPhoto } from "./catalog-first-photos.mjs";

const productsByOffer = new WeakMap();
function offerMap(index) {
  let map = productsByOffer.get(index);
  if (!map) {
    map = new Map(index.products.map(product => [JSON.stringify([product.sku, product.uom]), product]));
    productsByOffer.set(index, map);
  }
  return map;
}

// Accept only selling-unit identities. The current public snapshot supplies both publication and source.
export function cardPreviewsHandler(peek = readBrowseSnapshot.peek, photoFor = firstCatalogPhoto) {
  return (req, res) => {
    res.set("Cache-Control", "no-store");
    const offers = req.body?.offers;
    if (!Array.isArray(offers) || offers.length > 24 || !offers.every(pair =>
      Array.isArray(pair) && pair.length === 2 && pair.every(text => typeof text === "string" && text.length > 0 && text.length <= 180))) {
      return res.status(400).json({ error: "invalid_catalog_offers" });
    }
    const snapshot = peek();
    if (!snapshot) return res.status(503).set("Retry-After", "1").json({ error: "catalog_snapshot_unavailable" });
    const published = offerMap(snapshot.index);
    const photos = [];
    const native = [];
    let pending = false;
    for (const key of new Set(offers.map(pair => JSON.stringify(pair)))) {
      const product = published.get(key);
      if (!product?.image) continue;
      const data = photoFor(product, "small");
      if (data) photos.push({ sku: product.sku, uom: product.uom, image: product.image, data });
      else if (photoFor.pending(product)) pending = true;
      else if (!photoFor.supports(product)) native.push({ sku: product.sku, uom: product.uom, image: product.image });
    }
    return res.json({ photos, pending, native });
  };
}
