"use client";

/** A category's name, group and colour, from the person's own catalog. */
import { useCallback } from "react";
import { useCatalog } from "@/lib/catalog-context";
import { useI18n } from "@/lib/i18n-context";

export interface CategoryInfo {
  id: string;
  name: string;
  group: string;
  color: string;
}

export function useCategoryInfo(): (id: string) => CategoryInfo {
  const { categoryName } = useI18n();
  const catalog = useCatalog();
  return useCallback(
    (id: string) => ({ id, name: categoryName(id), group: catalog.groupOf(id), color: catalog.color(id) }),
    [categoryName, catalog]
  );
}
