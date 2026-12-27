"use client";

import { NativeSelect } from "@/components/ui/native-select";
import { LANG_NAMES, LANGS, type Lang } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";

/** The language of a guest page: the browser's own list, with the full names. */
export function LanguageSelect() {
  const { t, lang, setLang } = useI18n();
  return (
    <NativeSelect
      variant="bare"
      wrapperClassName="flex-none [&>svg]:right-3 [&>svg]:size-4 [&>svg]:text-muted-foreground"
      className="h-9 min-h-0 rounded-lg pr-9 pl-3 text-right text-sm font-normal outline-offset-2 [field-sizing:content] focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring max-sm:h-11"
      aria-label={t("lang.switch")}
      value={lang}
      onChange={(event) => setLang(event.target.value as Lang)}
    >
      {LANGS.map((option) => (
        <option key={option} value={option} lang={option}>
          {LANG_NAMES[option]}
        </option>
      ))}
    </NativeSelect>
  );
}
