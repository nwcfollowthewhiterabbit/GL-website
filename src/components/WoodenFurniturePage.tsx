import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Search, ShoppingCart } from "lucide-react";
import { fetchWoodCollection, fetchWoodProduct, ResourceNotFound } from "../lib/api";
import { productPlaceholder } from "../lib/catalog";
import type { StorefrontRoute } from "../lib/routes";
import { searchWood, woodPath } from "../lib/wood";
import { trackProductEvent } from "../lib/metaPixel.mjs";
import { WhatsAppLink } from "./WhatsAppLink";
import type { CatalogProduct, WoodDetail, WoodProduct, WoodSelection } from "../types";

type Props = {
  route: Extract<StorefrontRoute, { view: "wood" }>;
  onAdd: (product: CatalogProduct) => void;
};

function Photo({ src, alt = "", lazy = true }: { src: string; alt?: string; lazy?: boolean }) {
  return <img src={src || productPlaceholder} alt={alt} loading={lazy ? "lazy" : "eager"} decoding="async"
    onError={(event) => {
      if (event.currentTarget.getAttribute("src") !== productPlaceholder) event.currentTarget.src = productPlaceholder;
    }} />;
}

export function WoodenFurniturePage({ route, onAdd }: Props) {
  const [products, setProducts] = useState<WoodProduct[] | null>(null);
  const [detail, setDetail] = useState<WoodDetail | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setError("");
    setSlow(false);
    const timer = window.setTimeout(() => setSlow(true), 8000);
    const request = route.id
      ? fetchWoodProduct(route.id, signal).then(({ product }) => {
          if (signal.aborted) return;
          document.title = `${product.name} | Wooden Furniture | Green Leaf Pacific`;
          setDetail(product);
          trackProductEvent("ViewContent", product.sku);
        })
      : fetchWoodCollection({cardPreviews:true, signal}).then(({ products }) => {
          if (!signal.aborted) setProducts(products);
        });
    request.catch((reason) => {
      if (!signal.aborted) setError(reason instanceof ResourceNotFound ? "This product is unavailable." : "The collection could not be loaded.");
    }).finally(() => window.clearTimeout(timer));
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [route.id, attempt]);

  return (
    <section className="shell section wood">
      <WhatsAppLink product={detail} />
      <nav className="wood-crumbs" aria-label="Breadcrumb">
        <a href="/catalog#catalog">Catalog</a><span aria-hidden="true">/</span>
        {route.id ? <a href={woodPath("", route.category, route.search)}>Wooden Furniture</a> : <span>Wooden Furniture</span>}
      </nav>
      {!route.id && <header className="wood-intro">
        <h1>Wooden Furniture</h1>
        <p>Explore furniture, joinery and serving pieces. Choose a design and add it to your cart. Our team will confirm finishes, availability and delivery.</p>
      </header>}
      {error ? <div role="alert"><p>{error}</p>
          <button className="secondary-button" type="button" onClick={() => setAttempt(count => count + 1)}>Try again</button>
          {route.id && <a className="wood-back" href={woodPath()}>Browse Wooden Furniture</a>}
        </div>
        : detail ? <Product product={detail} onAdd={onAdd} back={woodPath("", route.category, route.search)} />
        : products ? <Collection products={products} route={route} />
        : <div><p role="status">Loading Wooden Furniture…</p>
            {slow && <button className="secondary-button" type="button" onClick={() => setAttempt(count => count + 1)}>Retry loading</button>}
          </div>}
    </section>
  );
}

function Collection({ products, route }: { products: WoodProduct[]; route: Props["route"] }) {
  const [category, setCategory] = useState(route.category);
  const [search, setSearch] = useState(route.search);
  const [shown, setShown] = useState(24);
  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of products) counts.set(item.category, (counts.get(item.category) || 0) + 1);
    return Array.from(counts).sort(([a], [b]) => a.localeCompare(b));
  }, [products]);
  const results = useMemo(() => searchWood(products.filter((item) => !category || item.category === category), search), [products, category, search]);

  function filter(nextCategory: string, nextSearch: string) {
    setCategory(nextCategory);
    setSearch(nextSearch);
    setShown(24);
    window.history.replaceState(window.history.state, "", woodPath("", nextCategory, nextSearch));
  }

  return <>
    <div className="wood-layout">
      <nav className="wood-categories" aria-label="Furniture categories">
        <h2>Browse by category</h2>
        {([["", products.length], ...categories] as [string, number][]).map(([name, count]) => (
          <button type="button" key={name} aria-pressed={category === name} onClick={() => filter(name, search)}>
            {name || "All pieces"} <span>{count}</span>
          </button>
        ))}
      </nav>
      <div className="wood-results">
        <div className="wood-controls">
          <label className="wood-category-select">Category
            <select value={category} onChange={(event) => filter(event.target.value, search)}>
              <option value="">All pieces ({products.length})</option>
              {categories.map(([name, count]) => <option value={name} key={name}>{name} ({count})</option>)}
            </select>
          </label>
          <label className="wood-search"><Search size={19} aria-hidden="true" />
            <input type="search" aria-label="Search Wooden Furniture" placeholder="Search by name, material or SKU" value={search}
              onChange={(event) => filter(category, event.target.value)} />
          </label>
        </div>
        <div className="wood-result-count">
          <span role="status">{category || "All pieces"} · {results.length} {results.length === 1 ? "product" : "products"}</span>
          {(category || search) && <button type="button" onClick={() => filter("", "")}>Clear filters</button>}
        </div>
        {!results.length && <p>Try a different search or select another category.</p>}
        <div className="wood-grid">
          {results.slice(0, shown).map((item, index) => (
            <a key={item.id} className="wood-card" href={woodPath(item.id, category, search)}>
              <Photo src={item.cardImage || item.image} lazy={index >= 3} />
              <div>
                <span>{item.category}</span>
                <h2>{item.name}</h2>
                <small>{item.sku}</small>
              </div>
              <span className="wood-card-link">View details <ArrowRight size={16} aria-hidden="true" /></span>
            </a>
          ))}
        </div>
        {shown < results.length && <button className="secondary-button wood-more" type="button"
          onClick={() => setShown(count => count + 24)}>Show more products</button>}
      </div>
    </div>
  </>;
}

function Product({ product, onAdd, back }: { product: WoodDetail; onAdd: Props["onAdd"]; back: string }) {
  const photos = product.images.length ? Array.from(new Set(product.images)) : [product.image];
  const [photo, setPhoto] = useState(photos[0] || productPlaceholder);
  const [choices, setChoices] = useState<WoodSelection["choices"]>({});
  const [missing, setMissing] = useState<string[]>([]);
  const form = useRef<HTMLFormElement>(null);

  function choose(label: string, value: string, multiple: boolean) {
    const selected = choices[label] || [];
    const next = selected.includes(value) ? selected.filter((v) => v !== value) : multiple ? [...selected, value] : [value];
    const updated = { ...choices };
    if (next.length) updated[label] = next;
    else delete updated[label];
    setChoices(updated);
    if (next.length) setMissing((labels) => labels.filter((name) => name !== label));
  }

  function add() {
    const required = product.options.filter((option) => option.required && !choices[option.label]?.length);
    setMissing(required.map((option) => option.label));
    if (required.length) {
      const index = product.options.indexOf(required[0]);
      form.current?.querySelector<HTMLInputElement>(`input[name="wood-${index}"]`)?.focus();
      return;
    }
    onAdd({ sku: product.sku, name: product.name, category: product.category, image: product.image, uom: product.uom, wood: { id: product.id, choices } });
  }

  return <>
    <a className="wood-back" href={back}><ArrowLeft size={16} /> Back to collection</a>
    <article className="wood-detail">
      <div className="wood-gallery">
        <a className="wood-main-photo" href={photo} target="_blank" rel="noreferrer" aria-label="Open full-size photo in a new tab">
          <Photo src={photo} alt={product.name} lazy={false} />
        </a>
        {photos.length > 1 && <div className="wood-thumbs" role="group" aria-label="Product photos">
          {photos.map((src, index) => <button type="button" key={src} aria-label={`Show photo ${index + 1}`} aria-pressed={photo === src} onClick={() => setPhoto(src)}>
            <Photo src={src} />
          </button>)}
        </div>}
      </div>
      <div className="wood-info">
        <a className="wood-category" href={woodPath("", product.category)}>{product.category}</a>
        <h1>{product.name}</h1>
        <p className="wood-code">SKU {product.sku} · {product.uom}</p>
        {product.description && product.description !== product.name && <p className="wood-description">{product.description}</p>}
        <form ref={form} onSubmit={(event) => { event.preventDefault(); add(); }}>
          {product.options.map((option, index) => (
            <fieldset key={option.label} aria-describedby={missing.includes(option.label) ? `wood-error-${index}` : undefined}>
              <legend>{option.label} <small>{option.required ? "Required" : "Optional"}{option.multiple ? " · Choose all that apply" : ""}</small></legend>
              <div className="wood-options">
                {option.values.map(({ value, image }) => (
                  <label key={value}>
                    <input type={option.multiple ? "checkbox" : "radio"} name={`wood-${index}`} value={value}
                      checked={choices[option.label]?.includes(value) || false} onChange={() => choose(option.label, value, option.multiple)} />
                    {image && <Photo src={image} />}
                    <span>{value}</span>
                  </label>
                ))}
              </div>
              {!option.multiple && !option.required && choices[option.label]?.length > 0 &&
                <button type="button" className="wood-clear" onClick={() => choose(option.label, choices[option.label][0], false)}>Clear selection</button>}
              {missing.includes(option.label) && <p className="wood-error" role="alert" id={`wood-error-${index}`}>Choose an option for {option.label}.</p>}
            </fieldset>
          ))}
          <button className="primary-button" type="submit"><ShoppingCart size={18} /> Add to cart</button>
          <p className="wood-hint">Adjust the quantity in your cart. Sales will confirm pricing, availability and delivery before you order.</p>
        </form>
        {product.specifications.length > 0 && <section className="wood-specs">
          <h2>Product details</h2>
          <dl>{product.specifications.map(({ label, value }, index) => <div key={index}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        </section>}
      </div>
    </article>
  </>;
}
