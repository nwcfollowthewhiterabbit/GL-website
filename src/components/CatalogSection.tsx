import { ProductPhoto } from "./ProductPhoto";
import { type PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, Clock3, Layers3, Search, ShoppingCart, X } from "lucide-react";
import { availabilityLabel, availabilityTone, plainTextDescription, offerKey, sellingUnitLabel, productPlaceholder, purchaseFlowLabel } from "../lib/catalog";
import { fetchWoodCollection } from "../lib/api";
import { searchWood, woodPath } from "../lib/wood";
import type { WoodProduct, CatalogFacets, CatalogProduct, CatalogReference, CatalogSuggestion, ItemGroup, WebsiteCategory } from "../types";

type WebsiteCategoryView = WebsiteCategory & {
  itemCount: number;
  availableItemGroups: string[];
};

type CatalogSectionProps = {
  reference: CatalogReference | null;
  catalogState: "loading" | "ready" | "unavailable";
  products: CatalogProduct[];
  itemGroups: ItemGroup[];
  visibleCategories: WebsiteCategoryView[];
  topFacetGroups: ItemGroup[];
  activeCategory: string;
  activeWebsiteCategory: string;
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
  onDepartmentIntent: (id: string) => void;
  onCategoryIntent: (name: string) => void;
  onPageIntent: (page: number) => void;
  onToggleFilters: () => void;
  onDepartmentChange: (categoryId: string) => void;
  onCategoryChange: (category: string) => void;
  onSearchFocus: () => void;
  onSearchChange: (value: string) => void;
  onSortChange: (value: string) => void;
  onSelectSuggestion: (suggestion: CatalogSuggestion) => void;
  onPageChange: (page: number) => void;
  onSelectProduct: (product: CatalogProduct) => void;
  onAddToQuote: (product: CatalogProduct) => void;
};

export function CatalogSection({
  reference,
  catalogState,
  products,
  itemGroups,
  visibleCategories,
  topFacetGroups,
  activeCategory,
  activeWebsiteCategory,
  searchTerm,
  sort,
  page,
  productCount,
  totalPages,
  filtersOpen,
  catalogFacets,
  searchSuggestions: standardSuggestions,
  suggestionsLoading,
  onRetry, onClear, onDepartmentIntent, onCategoryIntent, onPageIntent,
  onToggleFilters,
  onDepartmentChange,
  onCategoryChange,
  onSearchFocus,
  onSearchChange,
  onSortChange,
  onSelectSuggestion,
  onPageChange,
  onSelectProduct,
  onAddToQuote
}: CatalogSectionProps) {
  const [wood, setWood] = useState<WoodProduct[]>([]);
  const searching = Boolean(searchTerm.trim());
  useEffect(() => {
    if (!searching || wood.length) return;
    let active = true;
    fetchWoodCollection().then(({ products }) => { if (active) setWood(products); }).catch(() => {
      // The ordinary catalog remains usable when the separate collection is offline.
    });
    return () => { active = false; };
  }, [searching, wood.length]);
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
  const activeLabel = activeCategory || activeDepartment?.label || "All products";
  const hasActiveFilters = Boolean(activeCategory || activeWebsiteCategory || searchTerm || sort !== "popular");
  const changing = catalogState !== "ready";
  const activeItemGroupNames = new Set(activeDepartment?.availableItemGroups || []);
  const itemGroupByName = new Map(itemGroups.map((group) => [group.name, group]));
  const sidebarGroups = activeDepartment
    ? activeDepartment.availableItemGroups
        .map((name) => itemGroupByName.get(name))
        .filter((group): group is ItemGroup => Boolean(group))
        .sort((a, b) => b.itemCount - a.itemCount)
    : topFacetGroups.slice(0, 18);
  const subcategoryButtons = activeDepartment ? (
    <div className="catalog-nav-subcategories" aria-label={`${activeDepartment.label} subcategories`}>
      {sidebarGroups.map((group) => (
        <button
          className={`catalog-subcategory ${activeCategory === group.name ? "is-active" : ""}`}
          key={group.name}
          {...intent(() => onCategoryIntent(group.name))}
          onClick={() => onCategoryChange(group.name)}
        >
          <span>{group.name}</span>
          <strong>{group.itemCount.toLocaleString()}</strong>
        </button>
      ))}
    </div>
  ) : null;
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

  function intent(callback: () => void) {
    return {
      onPointerMove: (event: PointerEvent<HTMLButtonElement>) => {
        if (event.pointerType === "mouse" && (event.movementX || event.movementY)) callback();
      },
      onFocus: callback,
      onPointerDown: callback
    };
  }

  return (
    <section className="shell section" id="catalog" tabIndex={-1}>
      <div className="section-heading">
        <div>
          <h1>Commercial catalog</h1>
          <p>Choose products and selling units for your quote basket. Sales will confirm pricing, availability and delivery.</p>
        </div>
        <a className="secondary-button wood-entry" href="/wooden-furniture">Wooden Furniture <ChevronRight size={17} /></a>
      </div>

      <div className="catalog-layout">
        <aside
          className="catalog-sidebar"
          aria-label="Catalog navigation"
        >
          <div className="catalog-sidebar__head">
            <span>Departments</span>
            <strong>{activeLabel}</strong>
          </div>
          <button className={`catalog-nav-button ${!activeCategory && !activeWebsiteCategory ? "is-active" : ""}`} {...intent(() => onDepartmentIntent(""))} onClick={() => onDepartmentChange("")}>
            <span>All products</span>
            <ChevronRight size={16} />
          </button>
          {visibleCategories.map((category) => (
            <div className="catalog-nav-group" key={category.id}>
              <button
                className={`catalog-nav-button ${activeWebsiteCategory === category.id ? "is-active" : ""}`}
                {...intent(() => onDepartmentIntent(category.id))}
                onClick={() => onDepartmentChange(category.id)}
              >
                <span>{category.label}</span>
                {itemGroups.length > 0 && <strong>{category.itemCount.toLocaleString()}</strong>}
              </button>
              {activeWebsiteCategory === category.id ? subcategoryButtons : null}
            </div>
          ))}

          {!activeDepartment ? (
            <div className="catalog-sidebar__groups">
              <span>Popular categories</span>
              {sidebarGroups.map((group) => (
                <button
                  className={`catalog-subcategory ${activeCategory === group.name ? "is-active" : ""}`}
                  key={group.name}
                  {...intent(() => onCategoryIntent(group.name))}
                  onClick={() => onCategoryChange(group.name)}
                >
                  <span>{group.name}</span>
                  <strong>{group.itemCount.toLocaleString()}</strong>
                </button>
              ))}
            </div>
          ) : null}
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
                  placeholder="Search product name, SKU, dimensions"
                  value={searchTerm}
                  onFocus={() => {
                    onSearchFocus();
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
                    <option key={department.id} value={department.id}>{department.label}</option>
                  ))}
                </select>
                <span className="filter-panel__label">Product categories</span>
                <div className="facet-chip-row">
                  {(activeDepartment ? sidebarGroups : topFacetGroups.slice(0, 24)).map((group) => (
                    <button
                      className={`facet-chip ${activeCategory === group.name ? "is-active" : ""}`}
                      key={group.name}
                      {...intent(() => onCategoryIntent(group.name))}
                      onClick={() => onCategoryChange(group.name)}
                    >
                      <span>{group.name}</span>
                      <strong>{group.itemCount.toLocaleString()}</strong>
                    </button>
                  ))}
                </div>
              </div>
              <div className="filter-panel__section filter-panel__section--rules">
                <div>
                  <span className="filter-panel__label">Excluded warehouses</span>
                  <p>{catalogFacets?.rules.excludedWarehouses.join(", ") || "Showroom warehouses excluded"}</p>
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
          {reference && products.length > 0 && (
            <div className="catalog-empty">
              <strong>{reference.name}</strong>
              <a className="secondary-button" href={`/products/${encodeURIComponent(reference.sku)}`}>View {reference.sku}</a>
            </div>
          )}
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
            <div className="product-grid" aria-busy={changing}>
              {products.map((product, index) => (
                <article className="product-card" key={offerKey(product)}>
                  <button
                    type="button"
                    disabled={changing}
                    className="product-card__image"
                    onClick={() => onSelectProduct(product)}
                    aria-label={`Open details for ${product.name}`}
                  >
                    <ProductPhoto product={product} size="card" sizes="(max-width: 680px) 95vw, (max-width: 1100px) 43vw, 24vw" eager={index < 3} />
                    <span className="tag">{changing || activeCategory ? product.category : activeItemGroupNames.has(product.category) ? activeDepartment?.label : product.category}</span>
                  </button>
                  <div className="product-card__body">
                    <div className="product-card__badges">
                      <span className={`availability-badge is-${availabilityTone(product)}`}>{availabilityLabel(product)}</span>
                      <span className="sku-chip">{product.sku}</span>
                    </div>
                    <h3>{product.name}</h3>
                    <p>{plainTextDescription(product, "Contact sales for product details and availability.")}</p>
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
                        <button type="button" className="primary-button" disabled={changing} onClick={() => onAddToQuote(product)}>
                          <ShoppingCart size={18} /> Add to basket
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ) : changing || matches.length ? null : reference ? (
            <div className="catalog-empty">
              <strong>{reference.name}</strong>
              <p>SKU {reference.sku}</p>
              <a className="secondary-button" href={`/products/${encodeURIComponent(reference.sku)}`}>View product details</a>
            </div>
          ) : (
            <div className="catalog-empty">
              <strong>No products found</strong>
              <p>Try another search term or clear the active catalog filters.</p>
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

          {catalogState === "ready" && productCount > 0 && <div className="pagination">
            <button className="pagination__arrow" {...intent(() => { if (page > 1) onPageIntent(page - 1); })} disabled={page <= 1} onClick={() => onPageChange(Math.max(1, page - 1))} aria-label="Previous page">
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
                    {...intent(() => onPageIntent(item))}
                    onClick={() => onPageChange(item)}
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
            <button className="pagination__arrow" {...intent(() => { if (page < totalPages) onPageIntent(page + 1); })} disabled={page >= totalPages} onClick={() => onPageChange(page + 1)} aria-label="Next page">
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
