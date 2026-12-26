"use client";

/**
 * The one place the filters and charts take a category's name, group and colour from, so categories a
 * person adds or renames only have to be wired in here.
 */
import { useCallback } from "react";
import { getCategoryColor, groupOf } from "@/lib/categories";
import { useI18n } from "@/lib/i18n-context";

export interface CategoryInfo {
  id: string;
  name: string;
  group: string;
  color: string;
}

export function useCategoryInfo(): (id: string) => CategoryInfo {
  const { categoryName } = useI18n();
  return useCallback((id: string) => ({ id, name: categoryName(id), group: groupOf(id), color: getCategoryColor(id) }), [categoryName]);
}
