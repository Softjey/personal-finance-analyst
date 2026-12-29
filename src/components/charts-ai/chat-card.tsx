"use client";

/** What a chart tool did in our chat: the chart with its button, or the new page with a way back. */
import { PlusIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { send } from "@/components/settings/api";
import { Button } from "@/components/ui/button";
import { builtinChart } from "@/lib/dashboard/registry";
import type { CustomChartId, DashboardLayout } from "@/lib/dashboard/types";
import { useI18n } from "@/lib/i18n-context";
import { ChartBody, type ChartSource } from "./chart-body";

interface Output {
  ok?: boolean;
  id?: CustomChartId;
  title?: string;
  onPage?: boolean;
  dry_run?: boolean;
  layout?: DashboardLayout;
  previous?: DashboardLayout;
  page?: { id: string; width: number; title: string }[];
}

export function ChartToolCard({ tool, input, output }: { tool: string; input: unknown; output: unknown }) {
  const result = output as Output | undefined;
  if (!result?.ok || result.dry_run) return null;
  if (tool === "arrange_dashboard") return <LayoutCard result={result} />;
  if (tool !== "show_chart" && tool !== "save_chart") return null;
  const given = (input ?? {}) as { title?: string; description?: string; query?: unknown; code?: string };
  const title = result.title ?? given.title ?? "";
  if (result.id) return <Chart title={title} source={{ chart: { id: result.id, title, updatedAt: 0 } }} add={{ id: result.id }} added={result.onPage} />;
  if (!given.query || !given.code) return null;
  const definition = { query: given.query, code: given.code };
  return <Chart title={title} source={{ title, definition }} add={{ title: title || "?", description: given.description, definition }} />;
}

const card = "my-1 flex min-w-0 flex-col gap-2.5 rounded-xl border bg-card p-3.5 text-foreground";

function Chart({ title, source, add, added }: { title: string; source: ChartSource; add: object; added?: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const [state, setState] = useState<"ask" | "busy" | "done" | "failed">(added ? "done" : "ask");

  const pin = async () => {
    setState("busy");
    const { status } = await send("/api/charts", "POST", add);
    setState(status === 200 ? "done" : "failed");
    if (status === 200) router.refresh();
  };

  return (
    <div className={card}>
      <strong className="text-sm font-semibold">{title}</strong>
      <ChartBody source={source} />
      {state === "done" ? (
        <p className="text-ui text-muted-foreground" role="status">
          ✓ {t("charts.added")}
        </p>
      ) : (
        <Button variant="default" className="min-h-11 w-full gap-2 rounded-[10px] text-sm" disabled={state === "busy"} onClick={() => void pin()}>
          <PlusIcon aria-hidden="true" className="size-4" />
          {t("charts.add")}
        </Button>
      )}
      {state === "failed" && (
        <p className="text-ui text-bad" role="alert">
          {t("charts.failed")}
        </p>
      )}
    </div>
  );
}

const SPANS: Record<number, string> = { 3: "col-span-3", 4: "col-span-4", 6: "col-span-6", 8: "col-span-8", 9: "col-span-9", 12: "col-span-12" };

function LayoutCard({ result }: { result: Output }) {
  const { t } = useI18n();
  const router = useRouter();
  const [state, setState] = useState<"ask" | "busy" | "done" | "failed">("ask");

  const undo = async () => {
    setState("busy");
    const { status } = await fetch("/api/dashboard/layout", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ layout: result.previous }),
    }).catch(() => ({ status: 0 }));
    setState(status === 200 ? "done" : "failed");
    if (status === 200) router.refresh();
  };

  return (
    <div className={card}>
      <strong>{t("charts.layout.changed")}</strong>
      <ul className="grid grid-cols-12 gap-1.5" aria-label={t("charts.layout.changed")}>
        {(result.page ?? []).map((block) => (
          <li key={block.id} className={`${SPANS[block.width] ?? "col-span-6"} truncate rounded-md bg-muted px-1.5 py-1 text-center text-xs`}>
            {builtinChart(block.id) ? t(builtinChart(block.id)!.title) : block.title}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="default">
          <Link href="/">{t("charts.layout.open")}</Link>
        </Button>
        {state === "done" ? (
          <p className="text-ui text-muted-foreground" role="status">
            {t("charts.layout.undone")}
          </p>
        ) : (
          result.previous && (
            <Button disabled={state === "busy"} onClick={() => void undo()}>
              {t("charts.layout.undo")}
            </Button>
          )
        )}
      </div>
      {state === "failed" && (
        <p className="text-ui text-bad" role="alert">
          {t("charts.failed")}
        </p>
      )}
    </div>
  );
}
