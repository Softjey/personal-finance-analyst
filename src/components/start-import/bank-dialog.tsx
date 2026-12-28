"use client";

/** "Як отримати виписку в банку": three banks of three countries, and a search for all the others. */
import { useState } from "react";
import { ResponsiveDialog } from "@/components/shared/responsive-dialog";
import { Input } from "@/components/ui/input";
import { ANY_BANK_STEPS, BANKS, FEATURED, likelyCountry, searchBanks, type Bank, type Step } from "@/lib/banks";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";

const byId = (id: string) => BANKS.find((bank) => bank.id === id);
/** The mockup's short name: the country above it already says which ING. */
const shortName = (bank: Bank) => (bank.id === "ing-de" ? "ING" : bank.name);

/** The bank to open with: the first of the visitor's country that has steps for the website. */
const firstBank = (languages: string[], lang: string): string | undefined => {
  const country = likelyCountry(languages, lang);
  return FEATURED.find((group) => group.country === country)?.ids.find((id) => byId(id)?.web);
};

export interface BankDialogProps {
  /** A bank's id, "list" for none chosen yet, null while closed. */
  selected: string | null;
  languages: string[];
  onSelect: (id: string) => void;
  onClose: () => void;
}

export function BankDialog({ selected, languages, onSelect, onClose }: BankDialogProps) {
  const { t, lang } = useI18n();
  const [query, setQuery] = useState("");
  const searching = Boolean(query.trim());
  const found = searching ? searchBanks(query, (code) => t(`banks.country.${code}`)) : [];
  const id = selected === "list" ? firstBank(languages, lang) : selected;
  const bank = id ? byId(id) : undefined;

  const chip = (item: Bank, label = item.name) => (
    <button
      key={item.id}
      type="button"
      aria-pressed={item.id === bank?.id}
      className={cn(
        "min-h-8.5 cursor-pointer rounded-full border-0 px-3.5 text-xs font-semibold max-md:min-h-11",
        item.id === bank?.id ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"
      )}
      onClick={() => onSelect(item.id)}
    >
      {label}
    </button>
  );
  const group = (label: string, chips: React.ReactNode) => (
    <div key={label} role="group" aria-label={label} className="flex flex-col gap-1.5">
      <span className="text-xs font-semibold text-muted-foreground">{label}</span>
      <div className="flex flex-wrap gap-1.5">{chips}</div>
    </div>
  );

  return (
    <ResponsiveDialog title={t("impage.banks.open")} size="lg" className="md:w-[640px]" open={selected !== null} onOpenChange={(open) => !open && onClose()}>
      <Input type="search" className="min-h-11 flex-none" aria-label={t("banks.search")} placeholder={t("impage.banks.search")} value={query} onChange={(event) => setQuery(event.target.value)} />
      {!searching &&
        FEATURED.map(({ country, ids }) =>
          group(
            t(`banks.country.${country}`),
            ids.map((item) => chip(byId(item)!, shortName(byId(item)!)))
          )
        )}
      {searching && found.length > 0 && <div className="flex max-h-44 flex-none flex-wrap content-start gap-1.5 overflow-y-auto">{found.map((item) => chip(item))}</div>}
      {searching && !found.length && (
        <>
          <p className="text-ui text-muted-foreground">{t("banks.none")}</p>
          <p className="text-ui">{t("banks.general")}</p>
          <StepList title={t("banks.other")} steps={ANY_BANK_STEPS} />
        </>
      )}
      {bank && (!searching || found.includes(bank)) ? <Guide bank={bank} /> : !searching && <p className="text-ui text-muted-foreground">{t("impage.banks.pick")}</p>}
    </ResponsiveDialog>
  );
}

/** Only the instructions this bank really has. */
function Guide({ bank }: { bank: Bank }) {
  const { t } = useI18n();
  const [best] = bank.formats;
  return (
    <>
      <h3 className="text-sm font-bold">{bank.name}</h3>
      {bank.confidence === "unconfirmed" && <p className="rounded-lg bg-warn-soft px-2.5 py-1.5 text-ui">{t("banks.confidence.unconfirmed")}</p>}
      <div className={cn("grid items-start gap-2.5", bank.web && bank.app && "md:grid-cols-2")}>
        {bank.web && <StepList title={t("banks.web")} steps={bank.web} format={best} />}
        {bank.app && <StepList title={t("banks.app")} steps={bank.app} format={best} />}
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        {[
          ...(bank.notes?.map((item) => t(`banks.note.${item}`)) ?? []),
          ...(bank.months ? [`${t("banks.period")}. ${t("banks.period.months", { count: bank.months })}.`] : []),
          t("impage.banks.format", { format: best }),
        ].join(" ")}
      </p>
      <p className="text-xs leading-relaxed text-muted-foreground">
        {bank.confidence !== "unconfirmed" && `${t(`banks.confidence.${bank.confidence}`)}. `}
        {t("banks.checked", { date: bank.checkedOn })}
        {bank.help && (
          <>
            {" "}
            <a className="font-semibold text-primary underline" href={bank.help} target="_blank" rel="noreferrer">
              {t("banks.help")}
            </a>
          </>
        )}
      </p>
    </>
  );
}

/** Our own sentences, and between them the bank's button names exactly as the bank writes them. */
function StepList({ title, steps, format }: { title: string; steps: readonly Step[]; format?: string }) {
  const { t } = useI18n();
  return (
    <div className="flex min-w-0 flex-none flex-col gap-2.5 rounded-2xl bg-subtle p-3.5 [overflow-wrap:anywhere]">
      <h4 className="text-sm font-bold">{title}</h4>
      <ol className="flex flex-col gap-2">
        {steps.map((item, index) => {
          const { do: step, at, unsure } = typeof item === "string" ? { do: item, at: undefined, unsure: undefined } : item;
          const where = at && t(`banks.hint.${at}`);
          return (
            <li key={index} className="flex gap-2.5">
              <span aria-hidden="true" className="grid size-5.5 flex-none place-items-center rounded-full bg-brand-soft text-2xs font-bold text-primary">
                {index + 1}
              </span>
              <span className="text-ui leading-relaxed">
                {step.startsWith("@") ? (
                  t(`banks.step.${step.slice(1)}`, {
                    format: format ?? "CSV / Excel",
                  })
                ) : (
                  <>
                    {t("banks.press")} «<bdi>{step}</bdi>»{where && ` ${where}`}.
                  </>
                )}
                {where && step.startsWith("@") && <span className="text-muted-foreground"> {where}</span>}
                {unsure && <span className="text-muted-foreground italic"> {t("banks.unsure")}</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
