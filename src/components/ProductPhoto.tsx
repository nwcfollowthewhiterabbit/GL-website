import { useEffect, useRef, useState } from "react";
import { decodeCatalogPhoto, upgradeNearViewport, watchNativeCard } from "../lib/catalogPhotoViewport";
import type { CatalogProduct } from "../types";
import { productPhotoUrl, productPlaceholder } from "../lib/productPhoto.js";

type Props = {
  product: CatalogProduct;
  size: "thumbnail" | "card" | "detail";
  sizes?: string;
  eager?: boolean;
  preview?: string | null;
};

const widths = { thumbnail: 160, card: 480, detail: 960 } as const;

// Keep the embedded picture painted while the ordinary responsive image downloads and decodes.
function PreviewPhoto({ preview, src, srcSet, sizes }: { preview: string; src: string; srcSet?: string; sizes?: string }) {
  const [decoded, setDecoded] = useState("");
  const node = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (!node.current) return;
    let mounted = true;
    const stop = upgradeNearViewport(node.current, async signal => {
      const decoded = await decodeCatalogPhoto(src, signal, srcSet, sizes);
      if (mounted) setDecoded(decoded);
    });
    return () => { mounted = false; stop(); };
  }, [src, srcSet, sizes]);
  return <img ref={node} src={decoded || preview} alt="" decoding="async" onError={() => setDecoded("")} />;
}

export function ProductPhoto({ product, size, sizes, eager = false, preview }: Props) {
  const original = productPhotoUrl(product, undefined);
  const src = productPhotoUrl(product, widths[size]);
  // Static, supplier and furniture photos already have their own public URLs.
  const responsive = sizes && src !== original;
  const srcSet = responsive
    ? [160, 480, 960].map(width => productPhotoUrl(product, width).replace(/,/g, "%2C") + " " + width + "w").join(", ")
    : undefined;
  const loaded = useRef("");
  const native = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (native.current && preview === null && size === "card" && !eager &&
        matchMedia("(max-width: 680px) and (pointer: coarse)").matches) {
      return watchNativeCard(native.current);
    }
  }, [src, preview, size, eager]);
  if (preview && loaded.current !== src) return <PreviewPhoto key={src} preview={preview} src={src} srcSet={srcSet} sizes={sizes} />;
  return (
    <img
      ref={native}
      src={src}
      srcSet={srcSet}
      sizes={srcSet ? sizes : undefined}
      alt=""
      loading={eager ? "eager" : "lazy"}
      fetchPriority={eager && size === "detail" ? "high" : undefined}
      decoding="async"
      onLoad={({ currentTarget: image }) => {
        if (image.naturalWidth && image.getAttribute("src") !== productPlaceholder) loaded.current = src;
      }}
      onError={({ currentTarget: image }) => {
        const failed = image.getAttribute("src");
        image.removeAttribute("srcset");
        if (failed !== original && failed !== productPlaceholder) image.src = original;
        else if (failed !== productPlaceholder) image.src = productPlaceholder;
      }}
    />
  );
}
