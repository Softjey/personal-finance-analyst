"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n-context";
import { LANG_LOCALE } from "@/lib/i18n";
import { ANY_BANK_STEPS, BANKS, CHECKED_ON, countryOrder, likelyCountry, searchBanks, type Bank, type CountryCode, type Step } from "@/lib/banks";

/** "UA" -> 🇺🇦. The international group gets the globe. */
const flag = (code: CountryCode) =>
  code === "INT" ? "🌍" : String.fromCodePoint(...[...code].map((letter) => 0x1f1e6 + letter.charCodeAt(0) - 65));

const OTHER = "other";

export function BankGuides({ languages }: { languages: string[] }) {
  const { t, lang } = useI18n();
  const first = likelyCountry(languages, lang);
  const [country, setCountry] = useState<CountryCode>(first ?? "INT");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string | null>(null);

  const found = query.trim() ? searchBanks(query) : BANKS.filter((bank) => bank.country === country);
  const bank = BANKS.find((item) => item.id === picked);

  return (
    <section className="card banks" id="banks" aria-labelledby="banks-title">
      <h2 id="banks-title">{t("banks.title")}</h2>
      <p className="sub">{t("banks.body")}</p>
      <label className="field">
        <span>{t("banks.search")}</span>
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
      {!query.trim() && (
        <div className="chips banks-countries" role="group" aria-label={t("banks.country")}>
          {countryOrder(first).map((code) => (
            <button
              key={code}
              type="button"
              className={`chip ${code === country ? "accent" : ""}`}
              aria-pressed={code === country}
              onClick={() => {
                setCountry(code);
                setPicked(null);
              }}
            >
              <span aria-hidden="true">{flag(code)}</span> {t(`banks.country.${code}`)}
            </button>
          ))}
        </div>
      )}
      <ul className="banks-list">
        {found.map((item) => (
          <li key={item.id}>
            <button type="button" className={`banks-bank ${item.id === picked ? "on" : ""}`} aria-expanded={item.id === picked} onClick={() => setPicked(item.id === picked ? null : item.id)}>
              {query.trim() && <span aria-hidden="true">{flag(item.country)} </span>}
              {item.name}
            </button>
          </li>
        ))}
        <li>
          <button type="button" className={`banks-bank other ${picked === OTHER ? "on" : ""}`} aria-expanded={picked === OTHER} onClick={() => setPicked(picked === OTHER ? null : OTHER)}>
            {t("banks.other")}
          </button>
        </li>
      </ul>
      {query.trim() && !found.length && <p className="sub">{t("banks.none")}</p>}
      {bank && <Guide bank={bank} />}
      {picked === OTHER && (
        <div className="banks-guide">
          <h3>{t("banks.other")}</h3>
          <p>{t("banks.general")}</p>
          <Steps steps={ANY_BANK_STEPS} />
          <p className="sub">{t("banks.perAccount")}</p>
        </div>
      )}
    </section>
  );
}

function Guide({ bank }: { bank: Bank }) {
  const { t, lang } = useI18n();
  const [best, ...rest] = bank.formats;
  const checked = new Intl.DateTimeFormat(LANG_LOCALE[lang], { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(CHECKED_ON));
  return (
    <div className="banks-guide">
      <h3>{bank.name}</h3>
      <p className={`banks-confidence ${bank.confidence}`}>{t(`banks.confidence.${bank.confidence}`)}</p>
      <dl className="banks-facts">
        <dt>{t("banks.format.best")}</dt>
        <dd>
          <strong>{best}</strong> — {t(`banks.format.${best === "PDF" ? "pdf" : "table"}`)}
          {rest.length > 0 && <span className="sub"> {t("banks.format.also", { formats: rest.join(", ") })}</span>}
        </dd>
        <dt>{t("banks.period")}</dt>
        <dd>{bank.months ? t("banks.period.months", { count: bank.months }) : t("banks.period.unknown")}</dd>
      </dl>
      {bank.web && (
        <>
          <h4>{t("banks.web")}</h4>
          <Steps steps={bank.web} format={best} />
        </>
      )}
      {bank.app && (
        <>
          <h4>{t("banks.app")}</h4>
          <Steps steps={bank.app} format={best} />
        </>
      )}
      <ul className="banks-notes">
        {bank.notes?.map((note) => <li key={note}>{t(`banks.note.${note}`)}</li>)}
        <li>{t("banks.perAccount")}</li>
      </ul>
      <p className="sub banks-sources">
        {t("banks.sources", { date: checked })}{" "}
        {bank.sources.map((source, i) => (
          <a key={source} href={source} target="_blank" rel="noreferrer" className="way-link">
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
    <ol>
      {steps.map((step) => (
        <li key={step}>
          {step.startsWith("@") ? (
            t(`banks.step.${step.slice(1)}`, { format: format ?? "CSV / Excel" })
          ) : (
            <>
              {t("banks.press")} <bdi className="banks-label">{step}</bdi>
            </>
          )}
        </li>
      ))}
    </ol>
  );
}
