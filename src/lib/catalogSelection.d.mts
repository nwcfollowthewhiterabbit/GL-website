import type { CatalogProductsResponse, CatalogSuggestion } from "../types";
import type { CatalogBrowseIndex } from "./catalogBrowse";

export function selectCatalogPage(index: CatalogBrowseIndex, path: string): CatalogProductsResponse | null;
export function selectCatalogSuggestions(index: CatalogBrowseIndex, path: string, limit?: number): CatalogSuggestion[];
