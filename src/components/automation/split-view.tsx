"use client";

/** «Розділити суму»: the parts of a payment, each to a category or to a person's debt. */
import { XIcon } from "lucide-react";
import { useState, type ComponentProps } from "react";
import { Segmented, SegmentedItem } from "@/components/ui/segmented";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatNumber } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import type { Catalog } from "@/lib/personal/catalog";
import { cn } from "@/lib/utils";
import { CategorySelect } from "./category-select";
import type { SplitPart } from "./contract";
import { percentTotal, splitMode, switchMode, type SplitMode } from "./model";
import { boxed, boxField, iconButton, textAction } from "./ui";

const COLORS = ["#f97316", "#0f766e", "#6366f1", "#db2777", "#ca8a04", "#0ea5e9", "#7c3aed", "#65a30d", "#dc2626", "#64748b"];

export interface Debt {
  id: string;
  name: string;
}

/** Keeps what is being typed: "12," and "0." are not numbers yet and must not be rewritten. */
function NumberInput({ value, onText, ...props }: { value: number | ""; onText: (text: string) => void } & Omit<ComponentProps<"input">, "value" | "onChange">) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <input
      {...props}
      inputMode="decimal"
      value={typed ?? value}
      onChange={(event) => {
        const text = event.target.value;
        if (!/^\d*([.,]\d{0,2})?$/.test(text)) return;
        setTyped(text);
        onText(text);
      }}
      onBlur={() => setTyped(null)}
    />
  );
}

/** How much of the example payment each part gets; null where it cannot be told. */
const shares = (parts: readonly SplitPart[], total: number | null): (number | null)[] => {
  if (total === null) return parts.map(() => null);
  const fixed = parts.reduce((sum, part) => sum + (part.amount ?? 0), 0);
  return parts.map((part) => (part.rest ? Math.max(0, total - fixed) : part.percent !== undefined ? (total * part.percent) / 100 : (part.amount ?? 0)));
};

export function SplitView({
  parts,
  onChange,
  catalog,
  debts,
  example,
}: {
  parts: SplitPart[];
  onChange: (parts: SplitPart[]) => void;
  catalog: Catalog;
  debts: Debt[];
  /** A payment the rule matches, to show what each part comes to. */
  example: number | null;
}) {
  const { t } = useI18n();
  const mode = splitMode(parts);
  const set = (index: number, next: SplitPart) => onChange(parts.map((part, at) => (at === index ? next : part)));
  const amounts = shares(parts, example === null ? null : Math.abs(example));
  const sign = example !== null && example < 0 ? "−" : "";
  const name = (index: number) => (index === 0 ? t("auto.split.mine") : index === 1 ? t("auto.split.second") : t("auto.split.nth", { n: index + 1 }));

  return (
    <>
      <Segmented className="flex-none self-start rounded-[10px] bg-muted" aria-label={t("auto.split.mode")} value={mode} onValueChange={(next) => onChange(switchMode(parts, next as SplitMode))}>
        <SegmentedItem value="percent" className="min-h-[30px] min-w-16 rounded-lg py-0 text-xs font-semibold max-md:min-h-9">{t("auto.split.percent")}</SegmentedItem>
        <SegmentedItem value="amount" className="min-h-[30px] min-w-16 rounded-lg py-0 text-xs font-semibold max-md:min-h-9">{t("auto.split.amount")}</SegmentedItem>
      </Segmented>
      {mode === "percent" && (
        <div aria-hidden="true" className="flex h-2.5 flex-none gap-0.5 overflow-hidden rounded-full bg-muted">
          {parts.map((part, index) => (
            <span key={index} style={{ width: `${part.percent ?? 0}%`, background: COLORS[index % COLORS.length] }} />
          ))}
        </div>
      )}
      {parts.map((part, index) => {
        const debt = part.debtAccountId !== undefined;
        const share = amounts[index];
        const person = debts.find((item) => item.id === part.debtAccountId)?.name;
        return (
          <fieldset key={`${parts.length}:${index}`} className={cn(boxed, "m-0 flex-none border-0")}>
            <legend className="sr-only">{name(index)}</legend>
            <div className="flex items-center justify-between gap-2 text-ui">
              <span className="flex items-center gap-2 font-semibold">
                <span aria-hidden="true" className="size-2.5 rounded-full" style={{ background: COLORS[index % COLORS.length] }} />
                {name(index)}
              </span>
              <span className="flex items-center gap-1 text-muted-foreground">
                {share !== null && (debt && person ? t("auto.split.owes", { name: person, amount: formatNumber(share) }) : `${sign}${formatNumber(share)}`)}
                {parts.length > 2 && (
                  <button type="button" className={cn(iconButton, "-my-2 -mr-2")} aria-label={t("auto.split.remove", { name: name(index) })} onClick={() => onChange(parts.filter((_, at) => at !== index))}>
                    <XIcon aria-hidden="true" className="size-4" />
                  </button>
                )}
              </span>
            </div>
            <div className="grid grid-cols-[72px_1fr] gap-1.5 sm:grid-cols-[72px_1fr_1fr]">
              <label className="relative flex items-center">
                <span className="sr-only">{t(`auto.split.${mode}`)}</span>
                <NumberInput
                  // Another way of dividing starts from its own numbers.
                  key={mode}
                  className={cn(boxField, "num font-semibold", mode === "percent" && "pr-7")}
                  placeholder={mode === "amount" && part.rest ? t("auto.split.rest") : "0"}
                  value={mode === "percent" ? (part.percent || "") : part.rest ? "" : (part.amount || "")}
                  onText={(text) => {
                    const value = Number(text.replace(",", ".")) || 0;
                    const to = debt ? { debtAccountId: part.debtAccountId } : { category: part.category };
                    // An emptied amount takes what is left.
                    set(index, mode === "percent" ? { ...to, percent: value } : text === "" ? { ...to, rest: true } : { ...to, amount: value });
                  }}
                />
                {mode === "percent" && <span aria-hidden="true" className="pointer-events-none absolute right-2.5 text-ui text-muted-foreground">%</span>}
              </label>
              <Select
                value={debt ? "debt" : "category"}
                onValueChange={(kind) => {
                  const { percent, amount, rest } = part;
                  const much = percent !== undefined ? { percent } : rest ? { rest } : { amount };
                  set(index, kind === "debt" ? { ...much, debtAccountId: "" } : { ...much, category: "" });
                }}
              >
                <SelectTrigger aria-label={t("auto.split.to")} className={cn(boxField, "border-0")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="category">{t("auto.action.category")}</SelectItem>
                  <SelectItem value="debt">{t("auto.action.debt")}</SelectItem>
                </SelectContent>
              </Select>
              <div className="col-span-2 min-w-0 sm:col-span-1">
                {debt ? (
                  <Select value={part.debtAccountId || undefined} onValueChange={(id) => set(index, { ...part, debtAccountId: id })}>
                    <SelectTrigger aria-label={t("auto.action.debt")} className={cn(boxField, "border-0")}>
                      <SelectValue placeholder={t("auto.editor.pickPerson")} />
                    </SelectTrigger>
                    <SelectContent>
                      {debts.map((item) => (
                        <SelectItem key={item.id} value={item.id}>
                          {item.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <CategorySelect catalog={catalog} label={t("auto.action.category")} value={part.category ?? ""} onChange={(id) => set(index, { ...part, category: id })} />
                )}
              </div>
            </div>
          </fieldset>
        );
      })}
      {debts.length === 0 && parts.some((part) => part.debtAccountId !== undefined) && <p className="text-xs text-muted-foreground">{t("auto.editor.noDebts")}</p>}
      <div className="flex items-center justify-between gap-3">
        {parts.length < 10 ? (
          <button type="button" className={textAction} onClick={() => onChange([...parts, mode === "percent" ? { percent: 0, category: "" } : { amount: 0, category: "" }])}>
            + {t("auto.split.add")}
          </button>
        ) : (
          <span />
        )}
        {mode === "percent" && (
          <span role="status" className={cn("text-ui text-muted-foreground", percentTotal(parts) !== 100 && "text-bad")}>
            {t("auto.split.total", { value: formatNumber(percentTotal(parts)) })}
          </span>
        )}
      </div>
    </>
  );
}
