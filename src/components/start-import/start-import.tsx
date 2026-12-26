"use client";

import Link from "next/link";
import { useState } from "react";
import { AllowanceNotice, useAllowance } from "@/components/chat/allowance";
import { useI18n } from "@/lib/i18n-context";
import { BankGuides } from "./bank-guides";
import { WAY_COOKIE, WAYS, type Way } from "./logic";
import { OwnAi, type OwnAiProps } from "./own-ai";
import { remember } from "./remember";

export function StartImport({ initialWay, languages, own }: { initialWay: Way | null; languages: string[]; own: OwnAiProps }) {
  const { t } = useI18n();
  const [way, setWay] = useState(initialWay);
  const { allowance } = useAllowance();
  const off = allowance !== null && !allowance.available;

  const choose = (next: Way) => {
    setWay(next);
    remember(WAY_COOKIE, next);
  };

  return (
    <div className="stack way">
      {way === null ? (
        <section aria-labelledby="way-question">
          <h2 id="way-question" className="way-question">
            {t("way.question")}
          </h2>
          <div className="way-cards">
            {WAYS.map((id) => (
              <button key={id} type="button" className={`card way-card ${id}`} onClick={() => choose(id)}>
                {id === "own" && <span className="chip good">{t("way.recommended")}</span>}
                <strong>{t(`way.${id}.title`)}</strong>
                <span className="sub">{t(`way.${id}.body`)}</span>
                {id === "ours" && off && <span className="sub negative">{t("way.ours.off")}</span>}
              </button>
            ))}
          </div>
        </section>
      ) : (
        <div className="seg way-switch" role="group" aria-label={t("way.question")}>
          {WAYS.map((id) => (
            <button key={id} type="button" className={way === id ? "on" : ""} aria-pressed={way === id} onClick={() => choose(id)}>
              {t(`way.${id}.short`)}
            </button>
          ))}
        </div>
      )}

      {way === "own" && <OwnAi {...own} />}

      {way === "ours" && (
        <section className="card way-step" aria-labelledby="way-ours">
          <h2 id="way-ours">{t("way.ours.heading")}</h2>
          <p>{t("way.ours.honest")}</p>
          <AllowanceNotice allowance={allowance} />
          {off && (
            <>
              <p>{t("way.ours.try")}</p>
              <button type="button" className="btn primary way-action" onClick={() => choose("own")}>
                {t("way.own.short")}
              </button>
            </>
          )}
          {/* Statements of a known layout are imported without AI, so the chat stays open. */}
          <Link href="/chat" className={`btn way-action ${off ? "" : "primary"}`}>
            {t("way.ours.go")}
          </Link>
        </section>
      )}

      <BankGuides languages={languages} />
    </div>
  );
}
