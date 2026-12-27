"use client";

import { Segmented, SegmentedItem } from "@/components/ui/segmented";
import { LANGS, LANG_LABELS, langButtonProps, type Lang } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";

/** The three languages; it stays on one line everywhere. */
export function LanguageSwitch({ className }: { className?: string }) {
  const { t, lang, setLang } = useI18n();
  return (
    <Segmented className={cn("flex-none max-xs:flex-nowrap max-md:p-px", className)} aria-label={t("lang.switch")} value={lang} onValueChange={(next) => setLang(next as Lang)}>
      {LANGS.map((option) => (
        // The item is a radio and says "checked" itself; "pressed" is not allowed on one.
        <SegmentedItem key={option} value={option} className="px-2.5" {...langButtonProps(option, lang)} aria-pressed={undefined}>
          {LANG_LABELS[option]}
        </SegmentedItem>
      ))}
    </Segmented>
  );
}
