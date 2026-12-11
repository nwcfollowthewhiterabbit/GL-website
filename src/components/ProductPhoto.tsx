import type { CatalogProduct } from "../types";
import { productPhotoUrl, productPlaceholder } from "../lib/productPhoto.js";

type Props = {
  product: CatalogProduct;
  size: "thumbnail" | "card" | "detail";
  sizes?: string;
  eager?: boolean;
};

const widths = { thumbnail: 160, card: 480, detail: 960 } as const;

export function ProductPhoto({ product, size, sizes, eager = false }: Props) {
  const original = productPhotoUrl(product, undefined);
  const src = productPhotoUrl(product, widths[size]);
  // Static, supplier and furniture photos already have their own public URLs.
  const responsive = sizes && src !== original;
  const srcSet = responsive
    ? [160, 480, 960].map(width => productPhotoUrl(product, width).replace(/,/g, "%2C") + " " + width + "w").join(", ")
    : undefined;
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
