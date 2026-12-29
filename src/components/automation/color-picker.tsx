"use client";

/** The suggested colour, the palette and any colour of one's own. */
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";
import { CATEGORY_PALETTE as PALETTE } from "@/lib/personal/palette";
import { label } from "./ui";

export function ColorPicker({ value, suggested, onChange, paletteOnly }: { value: string; suggested?: string; onChange: (color: string) => void; paletteOnly?: boolean }) {
  const { t } = useI18n();
  const swatch = (color: string, name: string, pressed: boolean) => (
    <button
      key={color}
      type="button"
      aria-label={name}
      aria-pressed={pressed}
      onClick={() => onChange(color)}
      className={cn("size-[30px] flex-none cursor-pointer place-self-center rounded-full border-0 max-md:size-9", pressed && "ring-2 ring-offset-2")}
      style={{ background: color, ["--tw-ring-color" as string]: color }}
    />
  );
  return (
    <fieldset className="m-0 flex flex-col gap-2.5 border-0 p-0">
      <legend className={cn(label, "mb-2 p-0")}>{t("auto.color")}</legend>
      {suggested && (
        <button type="button" aria-pressed={value === suggested} onClick={() => onChange(suggested)} className="flex cursor-pointer items-center gap-3 rounded-xl border-0 bg-muted px-3.5 py-2.5 text-left">
          <span aria-hidden="true" className="size-[30px] flex-none rounded-full ring-2 ring-offset-2" style={{ background: suggested, ["--tw-ring-color" as string]: value === suggested ? suggested : "transparent" }} />
          <span className="flex flex-col">
            <span className="text-ui font-semibold">{t("auto.color.suggested")}</span>
            <span className="text-xs text-muted-foreground">{t("auto.color.suggestedHint")}</span>
          </span>
        </button>
      )}
      <div className="grid grid-cols-6 gap-3 p-1 sm:grid-cols-8">
        {PALETTE.map((color, index) => swatch(color, t("auto.color.n", { n: index + 1 }), value.toLowerCase() === color))}
      </div>
      {/* A colour already outside the palette stays visible. */}
      {(!paletteOnly || !PALETTE.includes(value.toLowerCase())) && (
        <label className="flex min-h-9 cursor-pointer items-center gap-2.5 text-ui font-medium">
          <input type="color" className="size-8 cursor-pointer border-0 bg-transparent p-0" value={value} onChange={(event) => onChange(event.target.value)} />
          {t("auto.color.own")}
        </label>
      )}
    </fieldset>
  );
}
