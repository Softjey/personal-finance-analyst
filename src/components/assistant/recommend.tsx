"use client";

import { BrandMark } from "@/components/mcp/brand-mark";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n-context";

/** For someone without an assistant of their own: ours is the weaker way, and here is the better one. */
export function Recommend({ onConnect }: { onConnect: () => void }) {
  const { t } = useI18n();
  return (
    <section className="flex flex-none flex-col gap-3 rounded-sheet bg-[#0f3d38] p-4.5 text-white max-md:p-3.5">
      <div className="flex items-center gap-3">
        <span className="flex flex-none gap-1.5">
          {(["claude", "chatgpt"] as const).map((id) => (
            <span key={id} className="grid size-10 place-items-center rounded-[10px] bg-white max-md:size-[34px]">
              <BrandMark assistant={id} className="size-7 border-0 max-md:size-[22px]" />
            </span>
          ))}
        </span>
        <h2 className="text-[17px] leading-[1.35] font-semibold text-balance max-md:text-[15px]">{t("asst.recommend.title")}</h2>
      </div>
      <p className="text-ui leading-relaxed text-white/85">{t("asst.recommend.body")}</p>
      <Button className="h-11 self-start border-0 bg-white px-5 text-sm font-semibold text-[#0f3d38] hover:bg-white/90 hover:text-[#0f3d38] max-md:self-stretch" onClick={onConnect}>
        {t("asst.recommend.action")}
      </Button>
    </section>
  );
}
