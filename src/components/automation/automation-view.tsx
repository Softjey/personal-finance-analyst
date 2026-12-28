"use client";

/**
 * «Категорії та автоматизація»: tell the assistant what to change, or do it by hand in one of three
 * tabs. What is open lives in the address (`tab`, `q`, `dialog`), so Back closes it.
 */
import { useMemo, useState } from "react";
import { Notices, useAccountOnly } from "@/components/manual/client";
import type { Names } from "@/components/personal/describe";
import { RuleEditor } from "@/components/personal/rule-editor";
import { usePersonal } from "@/components/personal/use-personal";
import { PageHeader } from "@/components/shared/page-header";
import { ResponsiveDialog } from "@/components/shared/responsive-dialog";
import { Segmented, SegmentedItem } from "@/components/ui/segmented";
import { useI18n } from "@/lib/i18n-context";
import { createCatalog } from "@/lib/personal/catalog";
import { useOpenParam, useQueryOption, useQueryPatch } from "@/lib/use-query-state";
import { cn } from "@/lib/utils";
import { AskButtons } from "./ask-buttons";
import { CategoriesTab } from "./categories-tab";
import { CategoryDetails } from "./category-details";
import { CategoryForm, GroupForm } from "./category-forms";
import { DeleteCategory } from "./delete-category";
import { MemoryTab } from "./memory-tab";
import { OwnAccounts } from "./own-accounts";
import type { AutomationPage } from "./page-context";
import { RuleConflict, RuleDetails } from "./rule-dialogs";
import { RulesTab } from "./rules-tab";
import { dialog as dialogBox, facts, field, panel, textAction } from "./ui";

const TABS = ["categories", "rules", "memory"] as const;

export function AutomationView() {
  const { t, categoryName } = useI18n();
  const [tab, setTab] = useQueryOption("tab", TABS, "categories");
  const dialog = useOpenParam("dialog");
  const patch = useQueryPatch();
  const accountOnly = useAccountOnly();
  const { data, apply, busy } = usePersonal();
  const catalog = useMemo(() => createCatalog(data?.catalog), [data?.catalog]);

  const page: AutomationPage | null = data && {
    data,
    catalog,
    busy,
    engine: data.ruleStats !== undefined,
    names: {
      t,
      category: categoryName,
      account: (id) => [...data.accounts, ...data.ownAccounts].find((account) => account.id === id)?.name ?? t("rules.accounts.unknown"),
    } satisfies Names,
    change: (changes, done, then) =>
      accountOnly(async () => {
        const list = Array.isArray(changes) ? changes : [changes];
        for (const [index, change] of list.entries()) if (!(await apply(change, index === list.length - 1 ? done : undefined))) return;
        then?.();
      }),
    // Forms that change things ask for an account first, before anything is typed.
    open: (next) => {
      if (/^(category-new|category-edit|group-new|group-edit|delete|rule-new|rule-edit|accounts)\b/.test(next)) accountOnly(() => dialog.open(next));
      else dialog.open(next);
    },
    close: dialog.close,
    dismiss: () => patch({ dialog: null }, "replace"),
  };

  return (
    <div className="mx-auto flex w-full max-w-[760px] min-w-0 flex-col gap-4 max-md:gap-3">
      <PageHeader title={t("nav.rules")} />
      <Composer />
      <Segmented className="flex w-full flex-none rounded-xl bg-[#ececef]" aria-label={t("auto.tabs")} value={tab} onValueChange={(next) => setTab(next as (typeof TABS)[number])}>
        {TABS.map((item) => (
          <SegmentedItem key={item} value={item} className="min-w-0 flex-1 rounded-[9px] px-1.5 font-semibold text-muted-foreground">
            {t(`auto.tab.${item}`)}
          </SegmentedItem>
        ))}
      </Segmented>
      <div className="flex flex-col items-start gap-1.5 rounded-[14px] bg-brand-soft px-4 py-3.5">
        <p className="text-ui leading-[1.55] text-brand-ink">{t(`auto.intro.${tab}`)}</p>
        <button type="button" className={cn(textAction, "relative min-h-0 max-md:min-h-0 after:absolute after:-inset-2")} onClick={() => dialog.open("help")}>
          {t("auto.help.link")}
        </button>
      </div>
      {!page ? (
        <p className="px-1 text-ui text-muted-foreground" role="status">
          {t("rules.preview.loading")}
        </p>
      ) : tab === "categories" ? (
        <CategoriesTab page={page} />
      ) : tab === "rules" ? (
        <RulesTab page={page} />
      ) : (
        <MemoryTab page={page} />
      )}
      {page && dialog.id && <Dialogs key={dialog.id} page={page} id={dialog.id} />}
      <Help open={dialog.id === "help"} onClose={dialog.close} />
      <Notices />
    </div>
  );
}

function Composer() {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const wanted = text.trim();
  return (
    <section className={cn(panel, "flex flex-none flex-col gap-2.5 p-4.5")}>
      <label className="text-[15px] font-semibold" htmlFor="ask">
        {t("auto.composer.title")}
      </label>
      <textarea id="ask" rows={2} maxLength={2000} className={cn(field, "resize-none rounded-xl py-3 leading-normal max-sm:min-h-[4.5rem]")} placeholder={t("auto.composer.example")} value={text} onChange={(event) => setText(event.target.value)} />
      <AskButtons verb="add" prompt={wanted ? t("auto.composer.prompt", { text: wanted }) : t("auto.composer.promptEmpty")} chatPrompt={wanted} />
    </section>
  );
}

/** The dialog the address names: `kind`, `kind:id` or `conflict:winner:loser`. */
function Dialogs({ page, id: value }: { page: AutomationPage; id: string }) {
  const { t } = useI18n();
  const at = value.indexOf(":");
  const kind = at < 0 ? value : value.slice(0, at);
  const id = at < 0 ? "" : value.slice(at + 1);

  if (kind === "category") return <CategoryDetails page={page} id={id} />;
  if (kind === "category-new") return <CategoryForm page={page} id={null} />;
  if (kind === "category-edit") return page.catalog.get(id) ? <CategoryForm page={page} id={id} /> : null;
  if (kind === "group-new") return <GroupForm page={page} id={null} />;
  if (kind === "group-edit") return page.catalog.group(id) ? <GroupForm page={page} id={id} /> : null;
  if (kind === "delete") return <DeleteCategory page={page} id={id} />;
  if (kind === "rule") return <RuleDetails page={page} id={id} />;
  if (kind === "accounts") return <OwnAccounts page={page} />;
  if (kind === "conflict") {
    const [winner, loser] = id.split(":");
    return <RuleConflict page={page} winner={winner} loser={loser} />;
  }
  if (kind === "rule-new" || kind === "rule-edit") {
    const rule = page.data.rules.find((item) => item.id === id);
    if (kind === "rule-edit" && !rule) return null;
    return (
      <RuleEditor
        initial={rule}
        ruleId={rule?.id}
        data={page.data}
        busy={page.busy}
        onClose={page.close}
        onSave={(draft) =>
          page.change(rule ? { type: "rules.update", items: [{ id: rule.id, ...draft }] } : { type: "rules.create", items: [draft] }, t("rules.saved"), page.close)
        }
      />
    );
  }
  return null;
}

function Help({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <ResponsiveDialog open={open} onOpenChange={(next) => !next && onClose()} title={t("auto.help.title")} className={dialogBox}>
      {TABS.map((item) => (
        <div key={item} className={cn(facts, "flex flex-col gap-1 p-3.5")}>
          <h3 className="text-sm font-semibold">{t(`auto.tab.${item}`)}</h3>
          <p className="text-ui leading-[1.55] text-muted-foreground">{t(`auto.help.${item}`)}</p>
          <p className="text-ui">{t(`auto.help.${item}.example`)}</p>
        </div>
      ))}
    </ResponsiveDialog>
  );
}
