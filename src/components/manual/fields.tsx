"use client";

import type { ReactNode } from "react";
import { DemoButton } from "@/components/demo-button";
import { CATEGORY_COLORS, groupOf } from "@/lib/categories";
import { useI18n } from "@/lib/i18n-context";
import type { TransactionCategory } from "@/types/bank";

const CATEGORIES = Object.keys(CATEGORY_COLORS) as TransactionCategory[];
const GROUPS = [...new Set(CATEGORIES.map(groupOf))];

/** Options for a category `<select>`, grouped the way the dashboard groups them. */
export function CategoryOptions() {
  const { categoryName } = useI18n();
  return GROUPS.map((group) => {
    const members = CATEGORIES.filter((category) => groupOf(category) === group);
    const options = members.map((category) => (
      <option key={category} value={category}>
        {categoryName(category)}
      </option>
    ));
    return members.length === 1 ? (
      options
    ) : (
      <optgroup key={group} label={categoryName(group)}>
        {options}
      </optgroup>
    );
  });
}

export function Field({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <label className={`field ${wide ? "wide" : ""}`}>
      <span>{label}</span>
      {children}
    </label>
  );
}

/** "1 234,50" or "1234.5" as a number; null when it is not one. */
export const parseMoney = (value: string): number | null => {
  const text = value.replace(/\s/g, "").replace(",", ".").replace("−", "-");
  return /^-?(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(text) ? Number(text) : null;
};

export const today = (): string => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

/** Shown instead of a form while demo data is loaded: own entries never mix with it. */
export function DemoNotice({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  return (
    <div className="card edit-form">
      <strong>{t("edit.demoTitle")}</strong>
      <p className="sub">{t("edit.demoBody")}</p>
      <div className="chips">
        <DemoButton method="DELETE" className="btn primary" label={t("demo.remove")} />
        <button type="button" className="btn" onClick={onClose}>
          {t("edit.cancel")}
        </button>
      </div>
    </div>
  );
}
