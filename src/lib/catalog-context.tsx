"use client";

import { createContext, useContext, useMemo } from "react";
import { createCatalog, type Catalog } from "@/lib/personal/catalog";
import type { CatalogData } from "@/lib/personal/types";

const builtIn = createCatalog();
const CatalogContext = createContext<Catalog>(builtIn);

/** The person's categories for everything below it; without one, the built-in list applies. */
export function CatalogProvider({ data, children }: { data?: CatalogData; children: React.ReactNode }) {
  const catalog = useMemo(() => (data ? createCatalog(data) : builtIn), [data]);
  return <CatalogContext.Provider value={catalog}>{children}</CatalogContext.Provider>;
}

export const useCatalog = (): Catalog => useContext(CatalogContext);
