"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { DemoButton } from "@/components/demo-button";
import { useAccount } from "@/lib/account-context";
import { useCatalog } from "@/lib/catalog-context";
import { ADD_ACCOUNT_PATH, signInHref } from "@/lib/demo/start";
import { useI18n } from "@/lib/i18n-context";

/** Options for a category `<select>`, grouped the way the person groups them. `current` stays listed even when hidden. */
export function CategoryOptions({ current }: { current?: string }) {
  const { categoryName } = useI18n();
  const catalog = useCatalog();
  const offered = catalog.categories.filter((item) => item.id === current || (!item.hidden && !item.removed));
  return [...new Set(offered.map((item) => item.group))].map((group) => {
    const members = offered.filter((item) => item.group === group);
    const options = members.map((item) => (
      <option key={item.id} value={item.id}>
        {categoryName(item.id)}
      </option>
    ));
    return members.length === 1 && members[0].id === group ? (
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

/** The oldest date the API accepts. */
export const MIN_DATE = "1990-01-01";

export const today = (): string => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

/** What an "add" button does: opens its form, or first gets an account for a visitor who could not save it. */
export function useAddEntry(open: () => void, back: string): () => void {
  const router = useRouter();
  const { signedIn } = useAccount();
  return signedIn ? open : () => router.push(signInHref(back, "signup"));
}

/** Shown instead of a form while demo data is loaded: own entries never mix with it. */
export function DemoNotice({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  return (
    <div className="card edit-form">
      <strong>{t("edit.demoTitle")}</strong>
      <p className="sub">{t("edit.demoBody")}</p>
      <div className="chips">
        <DemoButton method="DELETE" after={ADD_ACCOUNT_PATH} className="btn primary" label={t("demo.remove")} />
        <button type="button" className="btn" onClick={onClose}>
          {t("edit.cancel")}
        </button>
      </div>
    </div>
  );
}
