import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { whenBannerDecoded } from "../lib/bannerTransition.mjs";
import { productPlaceholder } from "../lib/catalog";
import type { WebsiteBanner } from "../types";

// Responsive copies of the original campaign artwork shipped with this storefront.
const compactImages: Record<string, string> = {
  "/legacy/slider/iced3.jpg": "/legacy/slider/iced3-small.webp",
  "/legacy/slider/trex.jpg": "/legacy/slider/trex-small.webp",
  "/legacy/slider/karcher_slider.jpg": "/legacy/slider/karcher_slider-small.webp",
  "/legacy/slider/buffet.jpg": "/legacy/slider/buffet-small.webp"
};

type HeroSectionProps = {
  banners: WebsiteBanner[];
};

function artworkKey(slide: WebsiteBanner) {
  return JSON.stringify([slide.id, slide.image, slide.mobileImage]);
}

export function HeroSection({ banners }: HeroSectionProps) {
  const [selection, setSelection] = useState({ banners, index: 0 });
  const [shown, setShown] = useState<WebsiteBanner | undefined>(banners[0]);
  const imageRef = useRef<HTMLImageElement>(null);
  const pendingRef = useRef<HTMLImageElement>(null);
  const index = selection.banners === banners ? selection.index : 0;
  const target = banners[index] || banners[0];
  const pending = shown && target && artworkKey(shown) !== artworkKey(target) ? target : undefined;
  const slide = pending ? shown : target;

  useEffect(() => {
    if (!shown && target) setShown(target);
  }, [shown, target]);

  useEffect(() => {
    const image = pendingRef.current;
    if (!image || !pending) return;
    return whenBannerDecoded(image, () => {
      if (pendingRef.current === image) setShown(pending);
    });
  }, [pending]);

  useEffect(() => {
    const image = imageRef.current;
    if (!image || pending || banners.length <= 1) return;
    let timer: number | undefined;
    function startDisplayTime() {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        setSelection(previous => {
          const current = previous.banners === banners ? previous.index : 0;
          return current === index ? { banners, index: (index + 1) % banners.length } : previous;
        });
      }, 6500);
    }
    image.addEventListener("load", startDisplayTime);
    if (image.complete && image.naturalWidth > 0) startDisplayTime();
    return () => {
      window.clearTimeout(timer);
      image.removeEventListener("load", startDisplayTime);
    };
  }, [slide, pending, banners, index]);

  function step(offset: number) {
    setSelection(previous => {
      const from = previous.banners === banners ? previous.index : 0;
      return { banners, index: (from + offset + banners.length) % banners.length };
    });
  }

  if (!slide) return null;
  const pictures = pending ? [slide, pending] : [slide];

  return (
    <section className="shell hero">
      <div className="hero-slider" aria-label="Featured Green Leaf campaigns">
        <a
          className="hero-slide"
          aria-label={[slide.title, slide.copy].filter(Boolean).join(" ")}
          href={slide.href || "/catalog"}
          target={slide.openInNewTab ? "_blank" : undefined}
          rel={slide.openInNewTab ? "noreferrer" : undefined}
        >
          {pictures.map(item => {
            const preparing = item === pending;
            const mobileSources = item.mobileImage
              ? `${item.mobileImage}?w=480 480w, ${item.mobileImage}?w=960 960w`
              : compactImages[item.image];
            return (
              <picture key={artworkKey(item)} style={preparing ? { display: "none" } : undefined}>
                {mobileSources && <source media="(max-width: 980px)" srcSet={mobileSources} sizes="100vw" />}
                <img ref={preparing ? pendingRef : imageRef} src={item.image} alt="" width={1920} height={500} fetchPriority="high"
                  onError={(event) => {
                    const image = event.currentTarget;
                    const source = image.parentElement?.querySelector("source");
                    if (source?.srcset && window.matchMedia(source.media).matches) source.srcset = "";
                    else if (image.getAttribute("src") !== productPlaceholder) image.src = productPlaceholder;
                  }}
                />
              </picture>
            );
          })}
          <span className="hero-slide__caption">
            <strong>{slide.title}</strong>
            {slide.copy && <span>{slide.copy} <ArrowRight size={16} aria-hidden="true" /></span>}
          </span>
        </a>
        {banners.length > 1 ? (
          <div className="hero-slider__controls">
            <button type="button" className="icon-button" onClick={() => step(-1)} aria-label="Previous hero slide">
              <ArrowLeft />
            </button>
            <div className="hero-slider__dots" aria-label="Select hero slide">
              {banners.map((item, index) => (
                <button
                  type="button"
                  className={artworkKey(item) === artworkKey(slide) ? "is-active" : ""}
                  key={item.id || item.label}
                  onClick={() => setSelection({ banners, index })}
                  aria-label={`Show ${item.label || item.title}`}
                />
              ))}
            </div>
            <button type="button" className="icon-button" onClick={() => step(1)} aria-label="Next hero slide">
              <ArrowRight />
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
