import { serveImageVariant } from "./product-photo.mjs";

// Resolve only public files on this store's ERP. Never fetch the URL stored in a banner.
export function bannerFilename(image, site = process.env.ERPNEXT_SITE_NAME || "erp.greenleafpacific.com") {
  if (typeof image !== "string") return null;
  const prefix = image.startsWith("/files/") ? "/files/" : `https://${site}/files/`;
  if (!image.startsWith(prefix)) return null;
  try {
    const filename = decodeURIComponent(image.slice(prefix.length));
    if (!filename || filename.length > 255 || /[/\\%?#\x00-\x1f\x7f]/.test(filename)) return null;
    return /\.(?:jpe?g|png|webp)$/i.test(filename) ? filename : null;
  } catch {
    return null;
  }
}

export function bannerImages(name, image) {
  const filename = bannerFilename(image);
  if (!filename) return { image };
  const mobileImage = `/api/storefront/banners/${encodeURIComponent(name)}/image`;
  const desktopImage = image.startsWith("/files/")
    ? `https://${process.env.ERPNEXT_SITE_NAME || "erp.greenleafpacific.com"}/files/${encodeURIComponent(filename)}`
    : image;
  return { image: desktopImage, mobileImage };
}

export function bannerImageHandler(getEnabledImage) {
  return async (req, res) => {
    res.set("Cache-Control", "no-store");
    const { w = "480" } = req.query;
    if (w !== "480" && w !== "960") return res.sendStatus(400);
    const { id } = req.params;
    if (!id || id.length > 140) return res.sendStatus(404);
    const filename = bannerFilename(await getEnabledImage(id));
    if (!filename) return res.sendStatus(404);
    if (!await serveImageVariant(filename, res, Number(w))) {
      return res.set("Retry-After", "2").sendStatus(503);
    }
  };
}
