import type { WebsiteCategory } from "../types";
import { websiteCategories as websiteCategoryData } from "./websiteCategoriesSeed.mjs";

export const websiteCategories = websiteCategoryData as WebsiteCategory[];

export function findWebsiteCategory(id: string) {
  return websiteCategories.find((category) => category.id === id);
}
