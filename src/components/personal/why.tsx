"use client";

/** Why a transaction has its category, in one line under its edit form. */
import { useEffect, useState } from "react";
import { describeConditions } from "@/components/personal/describe";
import { useI18n } from "@/lib/i18n-context";
import type { Explanation } from "@/lib/personal/preview";

export function Why({ id }: { id: string }) {
  const { t, categoryName } = useI18n();
  const [explanation, setExplanation] = useState<Explanation | null>(null);

  useEffect(() => {
    let stale = false;
    void fetch(`/api/personal/explain?id=${encodeURIComponent(id)}`)
      .then((response) => (response.ok ? (response.json() as Promise<{ explanation: Explanation }>) : null))
      .then((body) => !stale && setExplanation(body?.explanation ?? null))
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [id]);

  if (!explanation) return null;
  const rule = explanation.matchingRules.find((item) => item.id === explanation.ruleId);
  const reason =
    explanation.source === "manual"
      ? t("rules.why.manual", { original: categoryName(explanation.importCategory) })
      : explanation.source === "rule" && rule
        ? t(rule.id.startsWith("own:") ? "rules.why.ownAccount" : "rules.why.rule", {
            rule: describeConditions(rule.conditions, { t, category: categoryName, account: () => "" }),
          })
        : t("rules.why.import");
  return (
    <p className="text-ui text-muted-foreground">
      <strong>{t("rules.why.title", { category: categoryName(explanation.category) })}</strong> {reason}
      {explanation.replaced && ` ${t("rules.why.replaced", { category: categoryName(explanation.replaced) })}`}
    </p>
  );
}
