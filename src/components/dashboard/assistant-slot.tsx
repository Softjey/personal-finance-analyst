"use client";

/**
 * STAND-IN until the custom-chart code has its dialogs (`AskChartDialog`, `ChangeChartDialog`,
 * `FixChartDialog`, `AssistantChartTab`): the same props, the shared assistant buttons only. Swap the
 * imports in `dashboard-page.tsx` and `library.tsx` for the real ones and delete this file.
 */
import { useState } from "react";
import { AssistantActions } from "@/components/shared/assistant-actions";
import { ResponsiveDialog } from "@/components/shared/responsive-dialog";
import { Textarea } from "@/components/ui/textarea";
import type { ChartId } from "@/lib/dashboard/types";
import { useI18n } from "@/lib/i18n-context";

export interface ChartDialogProps {
  chartId: ChartId;
  title: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function Dialog({ heading, prompt, open, onOpenChange }: Pick<ChartDialogProps, "open" | "onOpenChange"> & { heading: string; prompt: string }) {
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange} title={heading}>
      <AssistantActions verb="change" prompt={prompt} onNavigate={() => onOpenChange(false)} />
    </ResponsiveDialog>
  );
}

export function AskChartDialog({ title, ...props }: ChartDialogProps) {
  const { t } = useI18n();
  return <Dialog {...props} heading={t("dash.menu.ask")} prompt={t("dash.prompt.ask", { name: title })} />;
}

export function ChangeChartDialog({ title, ...props }: ChartDialogProps) {
  const { t } = useI18n();
  return <Dialog {...props} heading={t("dash.menu.change")} prompt={t("dash.prompt.change", { name: title })} />;
}

export function FixChartDialog({ title, ...props }: ChartDialogProps) {
  const { t } = useI18n();
  return <Dialog {...props} heading={t("dash.broken.fix")} prompt={t("dash.prompt.fix", { name: title })} />;
}

export function AssistantChartTab({ initialText = "" }: { initialText?: string }) {
  const { t } = useI18n();
  const [text, setText] = useState(initialText);
  return (
    <div className="flex flex-col gap-3">
      <Textarea value={text} onChange={(event) => setText(event.target.value)} placeholder={t("dash.prompt.title")} aria-label={t("dash.prompt.title")} rows={3} />
      <AssistantActions verb="add" prompt={t("dash.prompt.new", { text })} />
    </div>
  );
}
