"use client";

/** The step of a page's time charts: chosen to fit the period, switchable, remembered per page. */
import { useCallback, useSyncExternalStore } from "react";
import { Segmented, SegmentedItem } from "@/components/ui/segmented";
import { autoStep, stepsFor, type Span, type Step } from "@/lib/analytics/steps";
import { useI18n } from "@/lib/i18n-context";

const CHANGED = "pfa-step";

const subscribe = (notify: () => void) => {
  window.addEventListener(CHANGED, notify);
  return () => window.removeEventListener(CHANGED, notify);
};

export function useStep(page: string, span: Span | null) {
  const key = `pfa-step-${page}`;
  const stored = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    () => null
  );
  const options = span ? stepsFor(span) : [];
  // A remembered step that does not fit this period waits for one it does.
  const chosen = options.find((option) => option === stored) ?? null;
  const step: Step = chosen ?? (span ? autoStep(span) : "month");
  const choose = useCallback(
    (next: Step | null) => {
      try {
        if (next) localStorage.setItem(key, next);
        else localStorage.removeItem(key);
      } catch {
        return;
      }
      window.dispatchEvent(new Event(CHANGED));
    },
    [key]
  );
  return { step, chosen, options, choose };
}

export function StepControl({ step, chosen, options, choose }: ReturnType<typeof useStep>) {
  const { t } = useI18n();
  if (options.length < 2) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Segmented aria-label={t("step.label")} value={chosen ?? "auto"} onValueChange={(next) => choose(next === "auto" ? null : (next as Step))}>
        <SegmentedItem value="auto" className="max-sm:px-[9px]">
          {t("step.auto")}
          {!chosen && `: ${t(`step.${step}`).toLowerCase()}`}
        </SegmentedItem>
        {options.map((option) => (
          <SegmentedItem key={option} value={option} className="max-sm:px-[9px]">
            {t(`step.${option}`)}
          </SegmentedItem>
        ))}
      </Segmented>
    </div>
  );
}
