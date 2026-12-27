"use client";

import Link from "next/link";
import { useState } from "react";
import { AllowanceNotice, useAllowance } from "@/components/chat/allowance";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Segmented, SegmentedItem } from "@/components/ui/segmented";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";
import { BankGuides } from "./bank-guides";
import { WAY_COOKIE, WAYS, type Way } from "./logic";
import { OwnAi, type OwnAiProps } from "./own-ai";
import { remember } from "./remember";
import { step, wayAction } from "./styles";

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
    <div className="flex min-w-0 flex-col gap-5">
      {way === null ? (
        <section aria-labelledby="way-question">
          <h2 id="way-question" className="mb-3.5 text-xl font-bold">
            {t("way.question")}
          </h2>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(260px,100%),1fr))] gap-4">
            {WAYS.map((id) => (
              <button
                key={id}
                type="button"
                className={cn(
                  "flex min-h-[180px] min-w-0 cursor-pointer flex-col items-start gap-2.5 rounded-card border bg-card p-6 text-left hover:border-primary max-sm:p-4.5",
                  id === "own" && "border-2 border-primary"
                )}
                onClick={() => choose(id)}
              >
                {id === "own" && <Badge variant="good">{t("way.recommended")}</Badge>}
                <strong className="font-num text-[19px]">{t(`way.${id}.title`)}</strong>
                <span className="text-ui text-muted-foreground">{t(`way.${id}.body`)}</span>
                {id === "ours" && off && <span className="text-ui text-bad">{t("way.ours.off")}</span>}
              </button>
            ))}
          </div>
        </section>
      ) : (
        <Segmented className="flex-wrap self-start" aria-label={t("way.question")} value={way} onValueChange={(next) => choose(next as Way)}>
          {WAYS.map((id) => (
            <SegmentedItem key={id} value={id}>
              {t(`way.${id}.short`)}
            </SegmentedItem>
          ))}
        </Segmented>
      )}

      {way === "own" && <OwnAi {...own} />}

      {way === "ours" && (
        <Card className={step} aria-labelledby="way-ours">
          <CardTitle id="way-ours">{t("way.ours.heading")}</CardTitle>
          <p>{t("way.ours.honest")}</p>
          <AllowanceNotice allowance={allowance} />
          {off && (
            <>
              <p>{t("way.ours.try")}</p>
              <Button variant="default" className={wayAction} onClick={() => choose("own")}>
                {t("way.own.short")}
              </Button>
            </>
          )}
          {/* Statements of a known layout are imported without AI, so the chat stays open. */}
          <Button asChild variant={off ? "outline" : "default"} className={wayAction}>
            <Link href="/chat">{t("way.ours.go")}</Link>
          </Button>
        </Card>
      )}

      <BankGuides languages={languages} />
    </div>
  );
}
