"use client";

import { useState } from "react";
import { Chips, Field, inFieldInput } from "@/components/bits";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";
import { LANG_LOCALE } from "@/lib/i18n";
import { ANY_BANK_STEPS, BANKS, CHECKED_ON, countryOrder, likelyCountry, searchBanks, type Bank, type CountryCode, type Step } from "@/lib/banks";

/** "UA" -> 🇺🇦. The international group gets the globe. */
const flag = (code: CountryCode) =>
  code === "INT" ? "🌍" : String.fromCodePoint(...[...code].map((letter) => 0x1f1e6 + letter.charCodeAt(0) - 65));

const OTHER = "other";

const bankButton = "min-h-11 w-full cursor-pointer rounded-[10px] border bg-card px-3 py-2 text-left";
const chosenBank = "border-primary bg-brand-soft";
const guide = "flex flex-col gap-2.5 border-t pt-3.5 [overflow-wrap:anywhere]";
const note = "text-ui text-muted-foreground";

export function BankGuides({ languages }: { languages: string[] }) {
  const { t, lang } = useI18n();
  const first = likelyCountry(languages, lang);
  const [country, setCountry] = useState<CountryCode>(first ?? "INT");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string | null>(null);

  const found = query.trim() ? searchBanks(query) : BANKS.filter((bank) => bank.country === country);
  const bank = BANKS.find((item) => item.id === picked);

  return (
    <Card className="flex scroll-mt-4 flex-col gap-3.5" id="banks" aria-labelledby="banks-title">
      <CardTitle id="banks-title">{t("banks.title")}</CardTitle>
      <p className={note}>{t("banks.body")}</p>
      <Field label={t("banks.search")}>
        <input type="search" className={inFieldInput} value={query} onChange={(event) => setQuery(event.target.value)} />
      </Field>
      {!query.trim() && (
        <Chips role="group" aria-label={t("banks.country")}>
          {countryOrder(first).map((code) => (
            <Button
              key={code}
              variant={code === country ? "accent" : "chip"}
              size="chip"
              aria-pressed={code === country}
              onClick={() => {
                setCountry(code);
                setPicked(null);
              }}
            >
              <span aria-hidden="true">{flag(code)}</span> {t(`banks.country.${code}`)}
            </Button>
          ))}
        </Chips>
      )}
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(150px,100%),1fr))] gap-2">
        {found.map((item) => (
          <li key={item.id}>
            <button type="button" className={cn(bankButton, item.id === picked && chosenBank)} aria-expanded={item.id === picked} onClick={() => setPicked(item.id === picked ? null : item.id)}>
              {query.trim() && <span aria-hidden="true">{flag(item.country)} </span>}
              {item.name}
            </button>
          </li>
        ))}
        <li>
          <button type="button" className={cn(bankButton, "border-dashed", picked === OTHER && chosenBank)} aria-expanded={picked === OTHER} onClick={() => setPicked(picked === OTHER ? null : OTHER)}>
            {t("banks.other")}
          </button>
        </li>
      </ul>
      {query.trim() && !found.length && <p className={note}>{t("banks.none")}</p>}
      {bank && <Guide bank={bank} />}
      {picked === OTHER && (
        <div className={guide}>
          <h3 className="text-lg font-bold">{t("banks.other")}</h3>
          <p>{t("banks.general")}</p>
          <Steps steps={ANY_BANK_STEPS} />
          <p className={note}>{t("banks.perAccount")}</p>
        </div>
      )}
    </Card>
  );
}

function Guide({ bank }: { bank: Bank }) {
  const { t, lang } = useI18n();
  const [best, ...rest] = bank.formats;
  const checked = new Intl.DateTimeFormat(LANG_LOCALE[lang], { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(CHECKED_ON));
  return (
    <div className={guide}>
      <h3 className="text-lg font-bold">{bank.name}</h3>
      <p className={cn("self-start rounded-lg bg-line-soft px-2.5 py-1 text-ui", bank.confidence === "official" && "bg-good-soft", bank.confidence === "unconfirmed" && "bg-bad-soft")}>
        {t(`banks.confidence.${bank.confidence}`)}
      </p>
      <dl className="[&>dd]:mb-2 [&>dt]:text-xs [&>dt]:font-semibold [&>dt]:text-muted-foreground">
        <dt>{t("banks.format.best")}</dt>
        <dd>
          <strong>{best}</strong> — {t(`banks.format.${best === "PDF" ? "pdf" : "table"}`)}
          {rest.length > 0 && <span className={note}> {t("banks.format.also", { formats: rest.join(", ") })}</span>}
        </dd>
        <dt>{t("banks.period")}</dt>
        <dd>{bank.months ? t("banks.period.months", { count: bank.months }) : t("banks.period.unknown")}</dd>
      </dl>
      {bank.web && (
        <>
          <h4 className="mt-1 text-sm font-semibold">{t("banks.web")}</h4>
          <Steps steps={bank.web} format={best} />
        </>
      )}
      {bank.app && (
        <>
          <h4 className="mt-1 text-sm font-semibold">{t("banks.app")}</h4>
          <Steps steps={bank.app} format={best} />
        </>
      )}
      <ul className="list-disc pl-5 leading-[1.6]">
        {bank.notes?.map((item) => <li key={item}>{t(`banks.note.${item}`)}</li>)}
        <li>{t("banks.perAccount")}</li>
      </ul>
      <p className={note}>
        {t("banks.sources", { date: checked })}{" "}
        {bank.sources.map((source, i) => (
          <a key={source} href={source} target="_blank" rel="noreferrer" className="text-primary underline">
            {new URL(source).hostname.replace(/^www\./, "")}
            {i < bank.sources.length - 1 ? ", " : ""}
          </a>
        ))}
      </p>
    </div>
  );
}

/** Our own sentences, and between them the bank's button names exactly as the bank writes them. */
function Steps({ steps, format }: { steps: readonly Step[]; format?: string }) {
  const { t } = useI18n();
  return (
    <ol className="list-decimal pl-5 leading-[1.6]">
      {steps.map((step) => (
        <li key={step}>
          {step.startsWith("@") ? (
            t(`banks.step.${step.slice(1)}`, { format: format ?? "CSV / Excel" })
          ) : (
            <>
              {t("banks.press")} <bdi className="rounded-md bg-line-soft px-1.5 py-px font-semibold">{step}</bdi>
            </>
          )}
        </li>
      ))}
    </ol>
  );
}
