import type { BuiltInCategory, CategoryGroup } from "@/types/bank";

/**
 * Stable colour per category so that every chart, legend and table cell
 * uses the same hue for the same category.
 */
export const CATEGORY_COLORS: Record<BuiltInCategory, string> = {
  Income: "#16a34a",
  "Other Income": "#65a30d",
  "Internal Transfer": "#64748b",
  Partner: "#db2777",
  Family: "#a16207",
  Friends: "#78716c",
  Housing: "#0ea5e9",
  Groceries: "#0d9488",
  Dining: "#f97316",
  Vending: "#fb923c",
  Transport: "#6366f1",
  Investments: "#9333ea",
  "Subscriptions & Apps": "#d946ef",
  Education: "#4338ca",
  "Bank Fees": "#a16207",
  "Taxes & Gov": "#475569",
  Shopping: "#ec4899",
  Travel: "#0891b2",
  Entertainment: "#e11d48",
  Utilities: "#2563eb",
  Healthcare: "#dc2626",
  Donations: "#facc15",
  Insurance: "#14b8a6",
  "Personal Care": "#f472b6",
  "Business Services": "#8b5cf6",
  "Online Payments": "#a8a29e",
  "Clothing & Shoes": "#be185d",
  Electronics: "#0284c7",
  "Home & Household": "#b45309",
  "Coffee & Bakery": "#c2410c",
  "Fast Food": "#ea580c",
  "Food Delivery": "#fdba74",
  "Sports & Fitness": "#059669",
  "Phone & Internet": "#1d4ed8",
  "Cloud & Dev": "#c026d3",
  "AI Tools": "#a21caf",
  "Social Security": "#334155",
  "Income Tax & VAT": "#64748b",
  Accounting: "#94a3b8",
  "Cash & ATM": "#ca8a04",
  "Other Expense": "#94a3b8",
};

/** The group a (fine) category belongs to; categories without a parent are their own group. */
export const groupOf = (category: string): string =>
  (CATEGORY_GROUPS as Record<string, string | undefined>)[category] ?? category;

/** The group of a row's category, as this person arranged it (the dataset sets it). */
export const rowGroup = (row: { category: string; categoryGroup?: string }): string => row.categoryGroup ?? groupOf(row.category);

/** Which group each expense category rolls up into. Income / transfer categories are not grouped. */
export const CATEGORY_GROUPS: Partial<Record<BuiltInCategory, CategoryGroup>> = {
  Housing: "Housing",
  Utilities: "Bills & Utilities",
  "Phone & Internet": "Bills & Utilities",
  Insurance: "Bills & Utilities",
  Groceries: "Food & Drink",
  Dining: "Food & Drink",
  "Fast Food": "Food & Drink",
  "Coffee & Bakery": "Food & Drink",
  "Food Delivery": "Food & Drink",
  Vending: "Food & Drink",
  Shopping: "Shopping",
  "Clothing & Shoes": "Shopping",
  Electronics: "Shopping",
  "Home & Household": "Shopping",
  Transport: "Transport & Travel",
  Travel: "Transport & Travel",
  "Subscriptions & Apps": "Software & Online",
  "Cloud & Dev": "Software & Online",
  "AI Tools": "Software & Online",
  "Business Services": "Software & Online",
  "Taxes & Gov": "Taxes & Admin",
  "Social Security": "Taxes & Admin",
  "Income Tax & VAT": "Taxes & Admin",
  Accounting: "Taxes & Admin",
  Education: "Education",
  Healthcare: "Health & Wellness",
  "Personal Care": "Health & Wellness",
  "Sports & Fitness": "Health & Wellness",
  Entertainment: "Leisure",
  Donations: "Leisure",
  Partner: "Transfers to People",
  Family: "Transfers to People",
  Friends: "Transfers to People",
  Investments: "Investments",
  "Bank Fees": "Banking",
  "Cash & ATM": "Banking",
  "Online Payments": "Other",
  "Other Expense": "Other",
};

export const GROUP_COLORS: Record<CategoryGroup, string> = {
  Housing: "#0ea5e9",
  "Bills & Utilities": "#2563eb",
  "Food & Drink": "#f97316",
  Shopping: "#ec4899",
  "Transport & Travel": "#6366f1",
  "Software & Online": "#d946ef",
  "Taxes & Admin": "#475569",
  Education: "#4338ca",
  "Health & Wellness": "#dc2626",
  Leisure: "#e11d48",
  "Transfers to People": "#78716c",
  Investments: "#9333ea",
  Banking: "#a16207",
  Other: "#94a3b8",
};

/**
 * Company-cost categories handled by the "withhold company taxes from company income" toggle.
 * They have their own dedicated toggle, so they are not offered in the category-exclusion list.
 */
export const TAX_CATEGORIES: ReadonlySet<string> = new Set([
  "Taxes & Admin",
  "Taxes & Gov",
  "Social Security",
  "Income Tax & VAT",
  "Accounting",
]);

export const FALLBACK_PALETTE = [
  "#0369a1",
  "#0d9488",
  "#7c3aed",
  "#dc2626",
  "#ea580c",
  "#16a34a",
  "#db2777",
  "#0891b2",
  "#9333ea",
  "#ca8a04",
  "#475569",
  "#2563eb",
];

export const getCategoryColor = (category: string, index = 0): string =>
  CATEGORY_COLORS[category as BuiltInCategory] ??
  GROUP_COLORS[category as CategoryGroup] ??
  FALLBACK_PALETTE[index % FALLBACK_PALETTE.length];
