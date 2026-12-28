"use client";

/** The Analytics page: the person's charts, the period they show, and the changes of the layout. */
import { PlusIcon, SlidersHorizontalIcon, SparklesIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AskChartDialog, ChangeChartDialog, FixChartDialog } from "@/components/charts-ai/chart-dialogs";
import { PageHeader } from "@/components/shared/page-header";
import { PeriodPicker, usePeriodLabel } from "@/components/shared/period-picker";
import { dialogButton, ResponsiveDialog } from "@/components/shared/responsive-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { addBlock, fromRows, moveBlock, removeBlock, resizeBlock, rowsOf } from "@/lib/dashboard/layout";
import { defaultLayout } from "@/lib/dashboard/registry";
import type { ChartActions, ChartId, DashboardLayout, DashboardState } from "@/lib/dashboard/types";
import { useFinance } from "@/lib/finance-context";
import { formatDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import { periodOf } from "@/lib/period";
import { useMediaQuery } from "@/lib/use-media-query";
import { useParams, usePeriodParam, useQueryPatch } from "@/lib/use-query-state";
import { cn } from "@/lib/utils";
import { Block, useChartTitle, type PageData } from "./block";
import { cellClass, EditList, Grid } from "./grid";
import { Library, LIBRARY_TABS } from "./library";
import { rangeOf, useChartSource } from "./use-chart-source";
import { useDashboard } from "./use-dashboard";
import { useReorder } from "./use-reorder";

const DEFAULT_PERIOD = "6m";
const TOAST_MS = 8000;

type Asked = { dialog: "ask" | "change" | "fix"; id: ChartId };

export function DashboardPage({ initial }: { initial: DashboardState }) {
  const { t } = useI18n();
  const f = useFinance();
  const params = useParams();
  const patch = useQueryPatch();
  const phone = useMediaQuery("(max-width: 900px)");
  const [period, setPeriod] = usePeriodParam(DEFAULT_PERIOD);
  const periodLabel = usePeriodLabel(period);
  const source = useChartSource(period);
  const range = rangeOf(period);
  const data: PageData = { source, past: Boolean(range.to && range.to < new Date().toISOString().slice(0, 10)), range, version: f.allTransactions };

  const dashboard = useDashboard(initial);
  const { layout, charts } = dashboard;
  const title = useChartTitle(charts);

  // Edit mode works on a copy, saved by "Готово".
  const editing = params.get("edit") === "1";
  const [draft, setDraft] = useState<DashboardLayout | null>(null);
  if (!editing && draft) setDraft(null);
  const shown = editing ? (draft ?? layout) : layout;

  const adding = params.get("add");
  const tab = LIBRARY_TABS.find((value) => value === adding) ?? "ready";
  const [prompt, setPrompt] = useState("");
  const [asked, setAsked] = useState<Asked | null>(null);
  const [deleting, setDeleting] = useState<ChartId | null>(null);
  const [fresh, setFresh] = useState<{ ids: ChartId[]; name: string; previous: DashboardLayout } | null>(null);
  const freshRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!fresh) return;
    freshRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    const timer = setTimeout(() => setFresh(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [fresh]);

  const openLibrary = (value: (typeof LIBRARY_TABS)[number] = "ready") => patch({ add: value });
  const closeLibrary = () => {
    setPrompt("");
    patch({ add: null, preview: null }, "replace");
  };

  const add = (ids: ChartId[], name: string) => {
    // In the order they are listed: each goes where the one before it ends.
    const next = ids.reduce((current, id) => {
      const after = current.items.findLastIndex((item) => ids.includes(item.id));
      return addBlock(current, id, undefined, after === -1 ? undefined : after + 1);
    }, shown);
    closeLibrary();
    setFresh({ ids, name, previous: shown });
    if (editing) setDraft(next);
    else void dashboard.save(next);
  };

  const reorder = useReorder(
    shown.items.map((item) => item.id),
    (id, to) => setDraft(moveBlock(shown, id as ChartId, to))
  );

  const actionsOf = (id: ChartId): ChartActions => {
    const own = id.startsWith("c_");
    const rows = rowsOf(layout);
    const row = rows.findIndex((item) => item.ids.includes(id));
    return {
      onAsk: () => setAsked({ dialog: "ask", id }),
      onChange: () => setAsked({ dialog: "change", id }),
      onFix: () => setAsked({ dialog: "fix", id }),
      onRemove: () => void dashboard.save(removeBlock(layout, id)),
      ...(own && { onDelete: () => setDeleting(id) }),
      ...(phone &&
        row > 0 && {
          onMoveUp: () => {
            const next = [...rows];
            next.splice(row - 1, 0, ...next.splice(row, 1));
            void dashboard.save(fromRows(layout, next));
          },
        }),
    };
  };

  const done = () => {
    patch({ edit: null }, "replace");
    if (draft && draft !== layout) void dashboard.save(draft);
  };

  const askedProps = (dialog: Asked["dialog"]) => ({
    chartId: asked?.id ?? ("capital" as ChartId),
    title: asked ? title(asked.id) : "",
    open: asked?.dialog === dialog,
    periodLabel,
    onOpenChange: (open: boolean) => !open && setAsked(null),
  });

  const noRows = f.allTransactions.length === 0;
  const latest = f.allTransactions.reduce((max, row) => (row.bookingDateISO > max ? row.bookingDateISO : max), "");
  const headerButton = "min-h-10 rounded-lg text-sm max-md:size-10 max-md:px-0";

  return (
    <div data-canvas className="mx-auto flex w-full max-w-[1100px] flex-col gap-4">
      {editing ? (
        <>
          <div className="flex flex-wrap items-center gap-3 rounded-xl bg-brand-soft px-3.5 py-2.5">
              <div className="min-w-0 flex-[1_1_220px]">
                <h1 className="text-sm font-semibold text-brand-ink">{t("dash.edit.title")}</h1>
                <p className="text-xs text-brand-ink/80">{t(phone ? "dash.edit.hint.phone" : "dash.edit.hint")}</p>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button variant="ghost" className="min-h-10 rounded-lg text-sm" onClick={() => setDraft(defaultLayout())}>
                  {t(phone ? "dash.edit.reset.short" : "dash.edit.reset")}
                </Button>
                <Button className="min-h-10 rounded-lg text-sm" onClick={() => patch({ edit: null }, "replace")}>
                  {t("dash.edit.cancel")}
                </Button>
                {!phone && (
                  <Button className="min-h-10 rounded-lg text-sm" onClick={() => openLibrary()}>
                    <PlusIcon aria-hidden="true" className="size-4" />
                    {t("dash.add")}
                  </Button>
                )}
                <Button variant="default" className="min-h-10 rounded-lg text-sm" onClick={done}>
                  {t("dash.edit.done")}
                </Button>
              </div>
          </div>
        </>
      ) : (
        <PageHeader
          title={t("dash.title")}
          className="max-md:gap-x-1.5 max-md:[&>div]:gap-1.5"
          actions={
            <>
              <PeriodPicker value={period} onChange={setPeriod} defaultPeriod={DEFAULT_PERIOD} className="max-md:gap-1 max-md:px-2 max-md:text-[13px]" />
              <Button className={headerButton} aria-label={t("dash.customize")} onClick={() => patch({ edit: "1" })}>
                <SlidersHorizontalIcon aria-hidden="true" className="size-4" />
                <span className="max-md:hidden">{t("dash.customize")}</span>
              </Button>
              <Button className={headerButton} aria-label={t("dash.add")} onClick={() => openLibrary()}>
                <PlusIcon aria-hidden="true" className="size-4" />
                <span className="max-md:hidden">{t("dash.add")}</span>
              </Button>
            </>
          }
        />
      )}

      {dashboard.failed && (
        <p className="text-ui text-bad" role="alert">
          {t("dash.save.failed")}
        </p>
      )}

      {noRows ? (
        <Card className="flex max-w-[640px] flex-col items-start gap-3">
          <CardTitle>{t("empty.rows.title")}</CardTitle>
          <p className="text-ui text-muted-foreground">{t("empty.rows.body")}</p>
          <Button asChild variant="default">
            <Link href="/import">{t("period.add")}</Link>
          </Button>
        </Card>
      ) : (
        source.rows.length === 0 &&
        latest && (
          <p className="flex flex-wrap items-center gap-2 text-ui text-muted-foreground" role="status">
            {t("dash.period.empty", { date: formatDate(latest) })}
            <Button variant="accent" size="chip" onClick={() => setPeriod(periodOf("all"))}>
              {t("period.all")}
            </Button>
          </p>
        )
      )}

      {editing && phone ? (
        <>
          <EditList layout={shown} charts={charts} onChange={setDraft} />
          <Button className="min-h-11 rounded-lg text-sm" onClick={() => openLibrary()}>
            <PlusIcon aria-hidden="true" className="size-4" />
            {t("dash.add")}
          </Button>
        </>
      ) : (
        <Grid>
          {shown.items.map((item) => {
            const isNew = fresh?.ids.includes(item.id);
            return (
              <div
                key={item.id}
                ref={isNew && item.id === fresh?.ids[0] ? freshRef : undefined}
                data-drag-id={editing ? item.id : undefined}
                className={cn(
                  cellClass(item),
                  "relative rounded-card",
                  isNew && "outline-3 outline-offset-2 outline-primary",
                  reorder.dragged === item.id && "opacity-60",
                  reorder.target === item.id && "outline-2 outline-dashed outline-primary"
                )}
              >
                {isNew && <span className="absolute -top-2.5 left-3 z-10 rounded-full bg-primary px-2 py-0.5 text-2xs font-semibold text-primary-foreground">{t("dash.added.badge")}</span>}
                {reorder.target === item.id && <span className="absolute inset-x-0 top-2 z-10 mx-auto w-fit rounded-full bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground">{t("dash.edit.drop")}</span>}
                <Block
                  id={item.id}
                  width={item.width}
                  data={data}
                  charts={charts}
                  actions={editing ? undefined : actionsOf(item.id)}
                  editing={
                    editing
                      ? {
                          onWidth: (width) => setDraft(resizeBlock(shown, item.id, width)),
                          onRemove: () => setDraft(removeBlock(shown, item.id)),
                          handle: reorder.handle(item.id),
                        }
                      : undefined
                  }
                />
              </div>
            );
          })}
        </Grid>
      )}

      {shown.items.length === 0 && <p className="py-8 text-center text-ui text-muted-foreground">{t("dash.edit.empty")}</p>}

      {!editing && (
        <form
          className="flex flex-wrap items-center gap-2.5 rounded-card bg-brand-soft px-4 py-3.5"
          onSubmit={(event) => {
            event.preventDefault();
            openLibrary("own");
          }}
        >
          <span className="flex items-center gap-2 text-sm font-semibold text-brand-ink">
            <SparklesIcon aria-hidden="true" className="size-4" />
            {t("dash.prompt.title")}
          </span>
          <span className="flex min-w-0 flex-[1_1_300px] gap-2">
            <Input className="min-h-10 min-w-0 flex-1 bg-card" value={prompt} onChange={(event) => setPrompt(event.target.value)} aria-label={t("dash.prompt.title")} placeholder={t("dash.prompt.placeholder")} />
            <Button type="submit" variant="default" className="min-h-10 flex-none rounded-lg text-sm">
              {t("dash.prompt.create")}
            </Button>
          </span>
        </form>
      )}

      {fresh && (
        <div role="status" className="fixed inset-x-0 bottom-6 z-40 mx-auto flex w-fit max-w-[calc(100vw-24px)] items-center gap-3 rounded-xl bg-foreground px-4 py-2.5 text-ui text-background shadow-menu max-md:bottom-24">
          {t("dash.added.toast", { name: fresh.name })}
          <button
            type="button"
            className="min-h-8 cursor-pointer border-0 bg-transparent font-semibold text-background underline"
            onClick={() => {
              if (editing) setDraft(fresh.previous);
              else void dashboard.save(fresh.previous);
              setFresh(null);
            }}
          >
            {t("dash.added.undo")}
          </button>
        </div>
      )}

      <Library
        open={adding !== null}
        onClose={closeLibrary}
        tab={tab}
        onTab={(value) => patch({ add: value }, "replace")}
        preview={params.get("preview")}
        onPreview={(key) => patch({ preview: key }, "replace")}
        layout={shown}
        charts={charts}
        data={data}
        onAdd={add}
        initialText={prompt}
      />

      <AskChartDialog {...askedProps("ask")} />
      <ChangeChartDialog {...askedProps("change")} />
      <FixChartDialog {...askedProps("fix")} />

      <ResponsiveDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t("dash.delete.title", { name: deleting ? title(deleting) : "" })}
        footer={
          <>
            <Button size="none" className={dialogButton} onClick={() => setDeleting(null)}>
              {t("dash.edit.cancel")}
            </Button>
            <Button
              variant="destructive"
              size="none"
              className={dialogButton}
              onClick={() => {
                if (deleting) void dashboard.deleteChart(deleting);
                setDeleting(null);
              }}
            >
              {t("dash.delete.confirm")}
            </Button>
          </>
        }
      >
        <p className="text-sm">{t("dash.delete.body")}</p>
      </ResponsiveDialog>
    </div>
  );
}
