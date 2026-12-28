"use client";

/** Ask about a chart, change it, or have a broken one fixed: through the person's assistant. */
import { BarChart3Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { startChat } from "@/components/chat/store";
import { OUR_CHAT } from "@/components/shared/assistant-choices";
import { ResponsiveDialog } from "@/components/shared/responsive-dialog";
import { Textarea } from "@/components/ui/textarea";
import { builtinChart } from "@/lib/dashboard/registry";
import type { ChartId } from "@/lib/dashboard/types";
import { useI18n } from "@/lib/i18n-context";
import { AssistantButtons } from "./assistant-buttons";

export const REQUEST_CHARS = 1000;

export interface ChartDialogProps {
  chartId: ChartId;
  title: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What the page's period button says, for the line under the title. */
  periodLabel?: string;
}

type Kind = "ask" | "change" | "fix";

function ChartDialog({ kind, ...props }: ChartDialogProps & { kind: Kind }) {
  const { t } = useI18n();
  return (
    <ResponsiveDialog title={t(`charts.dialog.${kind}`)} open={props.open} onOpenChange={props.onOpenChange}>
      {/* Mounted only while open, so each opening starts empty. */}
      <Request kind={kind} {...props} />
    </ResponsiveDialog>
  );
}

function Request({ kind, chartId, title, periodLabel, onOpenChange }: ChartDialogProps & { kind: Kind }) {
  const { t } = useI18n();
  const router = useRouter();
  const [text, setText] = useState("");
  const prompt = t(`charts.prompt.${kind}`, { title, text: text.trim() }).trim();
  const seen = t("charts.dialog.seen");
  // A change with nothing written asks for nothing.
  const disabled = kind === "change" && !text.trim();
  const close = () => onOpenChange(false);

  return (
    <>
      <div className="flex items-center gap-3 rounded-xl bg-muted p-3">
        <BarChart3Icon aria-hidden="true" className="size-5 flex-none text-primary" />
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-semibold">{title}</span>
          <span className="text-ui text-muted-foreground">{periodLabel ? `${periodLabel} · ${seen}` : seen}</span>
        </span>
      </div>
      {kind !== "fix" && (
        <Textarea
          rows={2}
          maxLength={REQUEST_CHARS}
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-label={t(`charts.dialog.${kind}`)}
          placeholder={t(`charts.dialog.${kind}.hint`)}
        />
      )}
      {kind === "change" && builtinChart(chartId) && <p className="text-ui text-muted-foreground">{t("charts.dialog.copy.builtin")}</p>}
      <AssistantButtons
        prompt={prompt}
        disabled={disabled}
        ours={t(`charts.dialog.ours.${kind}`)}
        onOurs={() => {
          startChat(prompt);
          close();
          router.push(OUR_CHAT);
        }}
        onLeave={close}
      />
    </>
  );
}

export const AskChartDialog = (props: ChartDialogProps) => <ChartDialog kind="ask" {...props} />;
export const ChangeChartDialog = (props: ChartDialogProps) => <ChartDialog kind="change" {...props} />;
export const FixChartDialog = (props: ChartDialogProps) => <ChartDialog kind="fix" {...props} />;
