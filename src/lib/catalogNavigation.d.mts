import type { ItemGroup, WebsiteCategory } from "../types";
export const EXCLUDED_STOREFRONT_GROUPS: string[];
export function isPublicCatalogGroup(group: Pick<ItemGroup, "name" | "showOnStorefront"> & { parent?: string | null }): boolean;
export type CatalogSelection = { departmentId: string; category: string; categories: string; label?: string; selectable?: boolean };
export type CatalogRouteMap = Map<string, CatalogSelection>;
export type CatalogAction = { type: "all" | "clear"; search?: string } | { type: "department"; id: string; search?: string }
  | { type: "group"; name: string; departmentId?: string; search?: string } | { type: "search" | "sort"; value: string } | { type: "page"; value: number };
export function slugify(value: string): string;
export function catalogPath(category?: string): string;
export function departmentCategoryPath(departmentId: string, category: string): string;
export function catalogRouteMap(groups: Pick<ItemGroup,"name"|"showOnStorefront">[], departments: Pick<WebsiteCategory,"id"|"itemGroups"|"label">[], options?: { includeLegacy?: boolean }): CatalogRouteMap;
export function parseCatalogLocation(input: string, additionalSearch?: string): { documentPath: string; pathname: string; categorySlug?: string; itemGroupSlug?: string; search: string; sort: string; page: number; validQuery: boolean } | null;
export function resolveCatalogSelection(routes: CatalogRouteMap | null, documentPath: string, seed?: (CatalogSelection & { documentPath: string }) | null): CatalogSelection | null;
export function catalogUrl(pathname: string, search?: string, sort?: string, page?: number): string;
export function catalogActionPath(routes: CatalogRouteMap | null, currentUrl: string, action: CatalogAction): string | null;
