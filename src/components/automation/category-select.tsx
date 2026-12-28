"use client";

/** A drop-down of categories under their groups. */
import { useMemo } from "react";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { categoryTree } from "@/lib/category-tree";
import { useI18n } from "@/lib/i18n-context";
import type { Catalog } from "@/lib/personal/catalog";
import { cn } from "@/lib/utils";
import { boxField } from "./ui";

export function CategorySelect({ catalog, value, onChange, label, className }: { catalog: Catalog; value: string; onChange: (id: string) => void; label: string; className?: string }) {
  const { t, categoryName } = useI18n();
  const tree = useMemo(() => categoryTree(catalog, categoryName), [catalog, categoryName]);
  const listed = tree.some((group) => group.categories.some((category) => category.id === value));
  return (
    <Select value={value || undefined} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className={cn(boxField, "border-0", className)}>
        <SelectValue placeholder={t("auto.editor.pickCategory")} />
      </SelectTrigger>
      <SelectContent className="max-h-80">
        {/* A rule made before may point at one the tree leaves out. */}
        {value && !listed && <SelectItem value={value}>{categoryName(value)}</SelectItem>}
        {tree.map((group) => (
          <SelectGroup key={group.id}>
            <SelectLabel>{group.name}</SelectLabel>
            {group.categories.map((category) => (
              <SelectItem key={category.id} value={category.id}>
                {category.name}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}
