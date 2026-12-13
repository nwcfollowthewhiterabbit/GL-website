import { OfferPrice, TradeApplication } from "./OfferPrice";
import { flushSync } from "react-dom";
import { ProductPhoto } from "./ProductPhoto";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, Clock3, Layers3, Search, ShoppingCart, X } from "lucide-react";
import { availabilityLabel, availabilityTone, plainTextDescription, offerKey, sellingUnitLabel, productPlaceholder, purchaseFlowLabel } from "../lib/catalog";
import { fetchWoodCollection } from "../lib/api";
import { searchWood, woodPath } from "../lib/wood";
import type { WoodProduct, CatalogFacets, CatalogProduct, CatalogSuggestion, ItemGroup, WebsiteCategory } from "../types";

type WebsiteCategoryView = WebsiteCategory & {
  availableItemGroups: string[];
};

type CatalogSectionProps = {
  catalogState: "loading" | "ready" | "cached" | "unavailable";
  products: CatalogProduct[];
  photoFor: (product: CatalogProduct) => string | null | undefined;
  onPrepareNext: () => void;
  onPrepareDepartment: (id: string) => void;
  counts: { departmentCounts: Record<string, number>; groupCounts: Record<string, number> } | null;
  visibleCategories: WebsiteCategoryView[];
  topFacetGroups: ItemGroup[];
  activeCategory: string;
  activeWebsiteCategory: string;
  allProductsSelected: boolean;
  searchTerm: string;
  sort: string;
  page: number;
  productCount: number;
  totalPages: number;
  filtersOpen: boolean;
  catalogFacets: CatalogFacets | null;
  searchSuggestions: CatalogSuggestion[];
  suggestionsLoading: boolean;
  onRetry: () => void;
  onClear: () => void;
  onToggleFilters: () => void;
  departmentHref: (id: string) => string | null;
  onDepartmentChange: (categoryId: string) => void;
  onCategoryChange: (category: string) => void;
  onSearchChange: (value: string) => void;
  onSortChange: (value: string) => void;
  onSelectSuggestion: (suggestion: CatalogSuggestion) => void;
  onPageChange: (page: number) => void;
  onSelectProduct: (product: CatalogProduct) => void;
  onAddToQuote: (product: CatalogProduct) => void;
};

export function CatalogSection({
  catalogState,
  products,
  photoFor, onPrepareNext, onPrepareDepartment,
  counts,
  visibleCategories,
  topFacetGroups,
  activeCategory,
  activeWebsiteCategory,
  allProductsSelected,
  searchTerm,
  sort,
  page,
  productCount,
  totalPages,
  filtersOpen,
  catalogFacets,
  searchSuggestions: standardSuggestions,
  suggestionsLoading,
  onRetry, onClear,
  onToggleFilters,
  departmentHref, onDepartmentChange,
  onCategoryChange,
  onSearchChange,
  onSortChange,
  onSelectSuggestion,
  onPageChange,
  onSelectProduct,
  onAddToQuote
}: CatalogSectionProps) {
  const [wood, setWood] = useState<WoodProduct[]>([]);
  const searching = Boolean(searchTerm.trim());
  const [searchActivated, setSearchActivated] = useState(false);
  const needsFurniture = searchActivated || searching;
  useEffect(() => {
    if (!needsFurniture) return;
    let active = true;
    fetchWoodCollection().then(({ products }) => { if (active) setWood(products); }).catch(() => {
      // The ordinary catalog remains usable when the separate collection is offline.
    });
    return () => { active = false; };
  }, [needsFurniture]);
  const matches = useMemo(() => searching ? searchWood(wood, searchTerm) : [], [wood, searchTerm, searching]);
  const woodSuggestions: CatalogSuggestion[] = matches.slice(0, 3).map((item) => ({
    type: "wood", id: "wood-" + item.id, label: item.name, detail: item.sku, woodPath: woodPath(item.id, "", searchTerm)
  }));
  const collectionQuery = searching && "wooden furniture".startsWith(searchTerm.trim().toLowerCase());
  if (collectionQuery) woodSuggestions.unshift({
    type: "wood", id: "wood-collection", label: "Wooden Furniture", woodPath: woodPath()
  });
  const exactWood = matches.some((item) => [item.sku, item.legacySku].some((code) => code?.toLowerCase() === searchTerm.trim().toLowerCase()));
  const searchSuggestions = collectionQuery || exactWood
    ? [...woodSuggestions, ...standardSuggestions].slice(0, 8)
    : [...standardSuggestions.slice(0, 4), ...woodSuggestions, ...standardSuggestions.slice(4)].slice(0, 8);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const activeDepartment = visibleCategories.find((category) => category.id === activeWebsiteCategory);
  const hasActiveFilters = Boolean(activeCategory || activeWebsiteCategory || searchTerm || sort !== "popular");
  const cached = catalogState === "cached";
  const changing = catalogState === "loading" || catalogState === "unavailable";
  const code = searchTerm.trim();
  const currentCode = standardSuggestions.some(item => item.sku?.toLowerCase() === code.toLowerCase());
  const previousCodeLink = !changing && !activeWebsiteCategory && !activeCategory && page === 1 &&
    !exactWood && !currentCode && code.length > 0 && code.length <= 100 && !/^\.+$/.test(code) &&
    (!products.length || !/\s/.test(code))
    ? <a className="secondary-button" href={`/products/${encodeURIComponent(code)}`}>Look up this item code in the previous catalog</a>
    : null;
  const activeItemGroupNames = new Set(activeDepartment?.availableItemGroups || []);
  const groupNames = activeDepartment?.availableItemGroups ?? topFacetGroups.slice(0, 18).map(group => group.name);
  const categoryChoices = activeCategory && !groupNames.includes(activeCategory) ? [activeCategory, ...groupNames] : groupNames;
  const categoryHeading = activeDepartment ? `Categories in ${activeDepartment.label}` : "Product categories";
  // Counts cover a whole filter. Search results have their own exact total.
  const departmentCounts = searching ? undefined : counts?.departmentCounts;
  const groupCounts = searching ? undefined : counts?.groupCounts;
  const shouldShowSuggestions = suggestionsOpen && searchTerm.trim().length >= 1 && catalogState !== "unavailable";
  const pageWindow = paginationWindow(page, totalPages);

  useEffect(() => {
    if (!searchTerm.trim()) setSuggestionsOpen(false);
  }, [searchTerm]);

  function selectSuggestion(suggestion: CatalogSuggestion) {
    setSuggestionsOpen(false);
    searchInputRef.current?.blur();
    onSelectSuggestion(suggestion);
  }

  const gridRef = useRef<HTMLDivElement>(null);
  const paginationRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!paginationRef.current || page >= totalPages) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) onPrepareNext();
    }, { rootMargin: "1600px 0px" });
    observer.observe(paginationRef.current);
    return () => observer.disconnect();
  }, [page, totalPages, changing, onPrepareNext]);

  function choosePage(next: number) {
    if (next === page) return;
    flushSync(() => onPageChange(next));
    const grid = gridRef.current;
    if (grid) {
      grid.style.scrollMarginTop = ((document.querySelector<HTMLElement>(".nav")?.offsetHeight || 0) + 12) + "px";
      grid.focus({ preventScroll: true });
      grid.scrollIntoView({ block: "start", behavior: "instant" });
    }
  }

  function categoryButtons(className: string) {
    return ["", ...categoryChoices].map(name => (
      <button
        key={name}
        type="button"
        className={className}
        aria-pressed={activeCategory === name}
        onClick={() => onCategoryChange(name)}
      >
        <span>{name || "All categories"}</span>
        {name && <strong>{groupCounts?.[name]?.toLocaleString()}</strong>}
      </button>
    ));
  }

  return (
    <section className="shell section" id="catalog" tabIndex={-1}>
      <div className="section-heading">
        <div>
          <h1>Commercial catalog</h1>
          <TradeApplication />
          <p>Choose products and selling units for your cart. Sales will confirm pricing, availability and delivery.</p>
        </div>
        <a className="secondary-button wood-entry" href="/wooden-furniture">Wooden Furniture <ChevronRight size={17} /></a>
      </div>

      <div className="catalog-layout">
        <aside className="catalog-sidebar" aria-label="Catalog filters">
          <div className="catalog-sidebar__head" id="department-filter-heading">Departments</div>
          <div className="department-choices" role="group" aria-labelledby="department-filter-heading">
            {[{ id: "", label: "All products" }, ...visibleCategories].map(department => {
              const href = departmentHref(department.id);
              const active = department.id ? activeWebsiteCategory === department.id : allProductsSelected;
              return <a className="catalog-nav-button" key={department.id} href={href || undefined}
                onPointerEnter={() => onPrepareDepartment(department.id)} onFocus={() => onPrepareDepartment(department.id)}
                aria-current={active ? "page" : undefined} aria-disabled={href ? undefined : true}
                onClick={event => {
                  if (!href || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
                  event.preventDefault();
                  onDepartmentChange(department.id);
                }}>
                <span>{department.label}</span>
                {department.id && <strong>{departmentCounts?.[department.id]?.toLocaleString()}</strong>}
              </a>;
            })}
          </div>
          {categoryChoices.length > 0 && (
            <div className="catalog-sidebar__groups" role="group" aria-label={categoryHeading}>
              <span>{categoryHeading}</span>
              {categoryButtons("catalog-subcategory")}
            </div>
          )}
        </aside>

        <div className="catalog-main">
          <div className="catalog-tools">
            <div className="search-shell" onBlur={event => {
              if (!event.currentTarget.contains(event.relatedTarget)) setSuggestionsOpen(false);
            }}>
              <label className="search">
                <Search size={18} />
                <input
                  ref={searchInputRef}
                  maxLength={100}
                  placeholder="Search by name, brand, SKU or dimensions"
                  value={searchTerm}
                  onFocus={() => {
                    setSearchActivated(true);
                    if (searchTerm.trim()) setSuggestionsOpen(true);
                  }}
                  onChange={(event) => {
                    onSearchChange(event.target.value);
                    setSuggestionsOpen(Boolean(event.target.value.trim()));
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      setSuggestionsOpen(false);
                      return;
                    }
                    if (event.key === "Enter" && !suggestionsLoading && searchSuggestions[0]) {
                      event.preventDefault();
                      selectSuggestion(searchSuggestions[0]);
                    }
                  }}
                />
              </label>
              {shouldShowSuggestions ? (
                <div className="search-suggestions" role="listbox" aria-label="Search suggestions">
                  {suggestionsLoading ? (
                    <div className="search-suggestions__status">Searching...</div>
                  ) : searchSuggestions.length ? (
                    searchSuggestions.map((suggestion) => (
                      <button
                        type="button"
                        className="search-suggestion"
                        key={suggestion.id}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => selectSuggestion(suggestion)}
                      >
                        <span className="search-suggestion__type">
                          {suggestion.type === "wood" ? "Furniture" : suggestion.type === "product" ? "Product" : suggestion.type === "department" ? "Department" : "Category"}
                        </span>
                        <strong>{suggestion.label}</strong>
                        {suggestion.detail ? <small>{suggestion.detail}</small> : null}
                      </button>
                    ))
                  ) : (
                    <div className="search-suggestions__status">No suggestions</div>
                  )}
                </div>
              ) : null}
            </div>
            <div className="catalog-sort-panel" aria-label="Catalog sorting">
              <label>
                <span>Sort</span>
                <select value={sort} onChange={(event) => onSortChange(event.target.value)}>
                  <option value="popular">Most purchased</option>
                  <option value="featured">Catalog order</option>
                  <option value="name_asc">Name A-Z</option>
                  <option value="name_desc">Name Z-A</option>
                </select>
              </label>
            </div>
            <div className="catalog-tools__actions">
              <button type="button" className="secondary-button catalog-filter-button" aria-controls="catalog-filters" aria-expanded={filtersOpen} onClick={onToggleFilters}>
                <Layers3 size={18} /> Categories
              </button>
              {hasActiveFilters ? (
                <button
                  type="button"
                  className="secondary-button catalog-clear-button"
                  onClick={onClear}
                >
                  <X size={18} /> Clear
                </button>
              ) : null}
            </div>
          </div>

          {filtersOpen ? (
            <div className="filter-panel" id="catalog-filters">
              <div className="filter-panel__section">
                <label className="filter-panel__label" htmlFor="filter-department">Department</label>
                <select id="filter-department" value={activeWebsiteCategory} onChange={(event) => onDepartmentChange(event.target.value)}>
                  <option value="">All departments</option>
                  {visibleCategories.map((department) => (
                    <option key={department.id} value={department.id} disabled={Boolean(counts) && !department.availableItemGroups.length}>{department.label}</option>
                  ))}
                </select>
                <span className="filter-panel__label">{categoryHeading}</span>
                <div className="facet-chip-row" role="group" aria-label={categoryHeading}>
                  {categoryButtons("facet-chip")}
                </div>
              </div>
              <div className="filter-panel__section filter-panel__section--rules">
                <div>
                  <span className="filter-panel__label">Availability</span>
                  <p>{catalogFacets?.rules.includedWarehouses?.length
                    ? "Only items in stock at Shops 1, 2, 3, 8 or the showroom are listed."
                    : "Sales will confirm availability and delivery."}</p>
                </div>
              </div>
            </div>
          ) : null}

          {matches.length > 0 && <section className="wood-matches" aria-label="Wooden Furniture results">
            <a className="wood-matches-title" href={woodPath("", "", searchTerm)}>Wooden Furniture · View all {matches.length} <ChevronRight size={16} /></a>
            <div>{matches.slice(0, 3).map((item) => (
              <a key={item.id} href={woodPath(item.id, "", searchTerm)}>
                <img src={item.image || productPlaceholder} alt="" loading="lazy" />
                <span>{item.name}<small>{item.sku}</small></span>
              </a>
            ))}</div>
          </section>}
          {!changing && (
            <p className="catalog-result-count" role="status">
              {activeCategory || activeDepartment?.label || "All products"} · {productCount.toLocaleString()} {productCount === 1 ? "result" : "results"}
            </p>
          )}
          {cached && <div className="catalog-update" role="status">
            <span>Showing saved catalog matches. Availability needs updating.</span>
            <button type="button" className="secondary-button" onClick={onRetry}>Try again</button>
          </div>}
          {changing && (
            <div className="catalog-update" role="status" aria-live="polite">
              {catalogState === "unavailable" ? <>
                <span>The catalog is temporarily unavailable.{products.length ? " Previous results are shown below." : ""}</span>
                <button type="button" className="secondary-button" onClick={onRetry}>Try again</button>
              </> : products.length
                ? "Updating your selection. Previous results are shown below."
                : "Finding matching products…"}
            </div>
          )}
          {products.length ? (
            <div className="product-grid" ref={gridRef} tabIndex={-1} role="region" aria-label="Catalog products" aria-busy={changing}>
              {products.map((product, index) => (
                <article className="product-card" key={offerKey(product)}>
                  <button
                    type="button"
                    disabled={changing}
                    className="product-card__image"
                    onClick={() => onSelectProduct(product)}
                    aria-label={`Open details for ${product.name}`}
                  >
                    <ProductPhoto product={product} preview={photoFor(product)} size="card" sizes="(max-width: 680px) 95vw, (max-width: 1100px) 43vw, 24vw" eager={index < 3} />
                    <span className="tag">{changing || activeCategory ? product.category : activeItemGroupNames.has(product.category) ? activeDepartment?.label : product.category}</span>
                  </button>
                  <div className="product-card__body">
                    <div className="product-card__badges">
                      <span className={`availability-badge is-${availabilityTone(product)}`}>{availabilityLabel(product)}</span>
                      <span className="sku-chip">{product.sku}</span>
                    </div>
                    <h3>{product.name}</h3>
                    <p>{plainTextDescription(product, "Contact sales for product details and availability.")}</p>
                    <OfferPrice product={product} />
                <div className="product-card__footer">
                      <div>
                        <strong className="selling-unit">{sellingUnitLabel(product)}</strong>
                        <small>
                          <Clock3 size={14} /> {purchaseFlowLabel(product)}
                        </small>
                      </div>
                      <div className="product-card__actions">
                        <button type="button" className="secondary-button" disabled={changing} onClick={() => onSelectProduct(product)}>
                          Details
                        </button>
                        <button type="button" className="primary-button" disabled={changing || cached} onClick={() => onAddToQuote(product)}>
                          <ShoppingCart size={18} /> Add to cart
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ) : changing || matches.length ? null : (
            <div className="catalog-empty">
              <strong>No products found</strong>
              <p>Try another search term or clear the active catalog filters.</p>
              {previousCodeLink}
              {hasActiveFilters ? (
                <button
                  type="button"
                  className="secondary-button"
                  onClick={onClear}
                >
                  <X size={18} /> Clear filters
                </button>
              ) : null}
            </div>
          )}

          {products.length > 0 && previousCodeLink}
          {!changing && productCount > 0 && <div className="pagination" ref={paginationRef}>
            <button className="pagination__arrow" disabled={page <= 1} onClick={() => choosePage(Math.max(1, page - 1))} aria-label="Previous page">
              Prev
            </button>
            <div className="pagination__pages" aria-label="Catalog pages">
              {pageWindow.map((item, index) =>
                item === "ellipsis" ? (
                  <span className="pagination__ellipsis" key={`ellipsis-${index}`}>...</span>
                ) : (
                  <button
                    type="button"
                    className={`pagination__page ${item === page ? "is-active" : ""}`}
                    key={item}
                    onClick={() => choosePage(item)}
                    aria-current={item === page ? "page" : undefined}
                  >
                    {item.toLocaleString()}
                  </button>
                )
              )}
            </div>
            <span className="pagination__summary">
              Page {page} of {totalPages.toLocaleString()}
            </span>
            <button className="pagination__arrow" disabled={page >= totalPages} onFocus={onPrepareNext} onPointerEnter={onPrepareNext} onClick={() => choosePage(page + 1)} aria-label="Next page">
              Next
            </button>
          </div>}
        </div>
      </div>
    </section>
  );
}

function paginationWindow(current: number, total: number): Array<number | "ellipsis"> {
  if (total <= 11) return Array.from({ length: total }, (_, index) => index + 1);

  const pages = new Set<number>([1, total]);
  for (let page = current - 3; page <= current + 3; page += 1) {
    if (page > 1 && page < total) pages.add(page);
  }
  if (current <= 5) {
    for (let page = 2; page <= 8; page += 1) pages.add(page);
  }
  if (current >= total - 4) {
    for (let page = total - 7; page < total; page += 1) pages.add(page);
  }

  const sorted = [...pages].filter((page) => page >= 1 && page <= total).sort((a, b) => a - b);
  return sorted.flatMap((page, index) => {
    const previous = sorted[index - 1];
    if (index > 0 && previous !== undefined && page - previous > 1) return ["ellipsis", page];
    return [page];
  });
}
