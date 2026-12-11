import { useEffect, useState } from "react";
import type { CatalogProduct } from "../types";
import { productPhotoUrl, productPlaceholder } from "../lib/productPhoto.js";

type Props = {
  product: CatalogProduct;
  size: "thumbnail" | "card" | "detail";
  sizes?: string;
  eager?: boolean;
  preview?: string;
};

const widths = { thumbnail: 160, card: 480, detail: 960 } as const;

// Keep the embedded picture painted while the ordinary responsive image downloads and decodes.
function PreviewPhoto({ preview, src, srcSet, sizes }: { preview: string; src: string; srcSet?: string; sizes?: string }) {
  const [decoded, setDecoded] = useState("");
  useEffect(() => {
    let active = true;
    const image = new Image();
    if (srcSet && sizes) image.sizes = sizes;
    if (srcSet) image.srcset = srcSet;
    image.src = src;
    image.decode().then(() => { if (active) setDecoded(image.currentSrc || src); }).catch(() => {});
    return () => { active = false; };
  }, [src, srcSet, sizes]);
  return <img src={decoded || preview} alt="" decoding="async" onError={() => setDecoded("")} />;
}

export function ProductPhoto({ product, size, sizes, eager = false, preview }: Props) {
  const original = productPhotoUrl(product, undefined);
  const src = productPhotoUrl(product, widths[size]);
  // Static, supplier and furniture photos already have their own public URLs.
  const responsive = sizes && src !== original;
  const srcSet = responsive
    ? [160, 480, 960].map(width => productPhotoUrl(product, width).replace(/,/g, "%2C") + " " + width + "w").join(", ")
    : undefined;
  if (preview) return <PreviewPhoto key={src + preview} preview={preview} src={src} srcSet={srcSet} sizes={sizes} />;
  return (
    <img
      src={src}
      srcSet={srcSet}
      sizes={srcSet ? sizes : undefined}
      alt=""
      loading={eager ? "eager" : "lazy"}
      fetchPriority={eager && size === "detail" ? "high" : undefined}
      decoding="async"
      onError={({ currentTarget: image }) => {
        const failed = image.getAttribute("src");
        image.removeAttribute("srcset");
        if (failed !== original && failed !== productPlaceholder) image.src = original;
        else if (failed !== productPlaceholder) image.src = productPlaceholder;
      }}
    />
  );
}
