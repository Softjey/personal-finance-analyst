"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { Chips, Field as BoxField } from "@/components/bits";
import { DemoButton } from "@/components/demo-button";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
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

/** The layout of the forms that add or change entries. */
export const editForm = "flex flex-col items-start gap-3 text-left";
export const editGrid = "flex w-full flex-wrap gap-2.5";
/** The text boxes and lists inside a form's fields. Below 16px iOS zooms the page on focus. */
export const editInput = "min-h-[22px] w-full min-w-0 border-0 bg-transparent p-0 text-ui font-semibold outline-none disabled:text-muted-foreground max-[701px]:text-base";
export const editSelect = "max-[701px]:text-base";

export function Field({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <BoxField label={label} className={cn("min-w-0 flex-[1_1_140px]", wide && "flex-[2_1_220px]")}>
      {children}
    </BoxField>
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
    <Card as="div" className={editForm}>
      <strong>{t("edit.demoTitle")}</strong>
      <p className="text-ui text-muted-foreground">{t("edit.demoBody")}</p>
      <Chips>
        <DemoButton method="DELETE" after={ADD_ACCOUNT_PATH} variant="default" label={t("demo.remove")} />
        <Button onClick={onClose}>{t("edit.cancel")}</Button>
      </Chips>
    </Card>
  );
}
