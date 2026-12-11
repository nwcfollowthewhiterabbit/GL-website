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
    const keys = [...new Set(offers.map(pair => JSON.stringify(pair)))];
    function read() {
      const snapshot = peek();
      if (!snapshot) return;
      const published = offerMap(snapshot.index);
      const photos = [], native = [], waiting = [];
      for (const key of keys) {
        const product = published.get(key);
        if (!product?.image) continue;
        const data = photoFor(product, "small");
        const identity = { sku: product.sku, uom: product.uom, image: product.image };
        if (data) photos.push({ ...identity, data });
        else if (photoFor.pending(product)) waiting.push(product);
        else native.push(identity);
      }
      return { photos, native, waiting };
    }
    function send(result) {
      if (!result) return res.status(503).set("Retry-After", "1").json({ error: "catalog_snapshot_unavailable" });
      return res.json({ photos: result.photos, native: result.native, pending: result.waiting.length > 0 });
    }
    const result = read();
    // The asynchronous batch can return a useful subset while slower sources continue in the background.
    if (result && !result.photos.length && result.waiting.length && photoFor.waitFor) {
      return photoFor.waitFor(result.waiting, 900, { partial: true }).then(() => send(read()));
    }
    return send(result);
  };
}
