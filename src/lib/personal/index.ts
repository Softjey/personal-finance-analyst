/**
 * The personal model: what makes the app fit one person. Categories and groups, rules, own accounts
 * that are not imported, and notes for the assistant. Server only; browsers import `types`,
 * `catalog` and `schemas` directly.
 */
export * from "./types";
export * from "./schemas";
export { buildCatalogData, createCatalog, PROTECTED_CATEGORIES, type Catalog } from "./catalog";
export * from "./store";
export { createMatcher, type MatchRow } from "./match";
export { createResolver, fromStored, loadResolver, type ActiveRule, type Resolved, type ResolveRow, type Resolver, type StoredRowColumns } from "./resolver";
export { mirrorRows, type Mirror } from "./virtual";
export { explainRow, previewRule, type Conflict, type Explanation, type PreviewRow, type RulePreview } from "./preview";
export { partId, splitAmounts, storedId, joinSplits } from "./split";
export { ruleStats, removalImpact, type Removal } from "./stats";
export { CATEGORY_PALETTE, suggestCategoryColor, suggestGroupColor } from "./palette";
