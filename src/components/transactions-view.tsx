"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Fragment, useMemo, useState, type ReactNode } from "react";
import { SearchIcon } from "lucide-react";
import { catSelect, kpiValue } from "@/components/bits";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Segmented, SegmentedItem } from "@/components/ui/segmented";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { MerchantSorter, type SorterItem } from "@/components/import/merchant-sorter";
import { Notices, send, showNotice, useAccountOnly, useChange, type Result } from "@/components/manual/client";
import { CategoryOptions, DemoNotice, useAddEntry } from "@/components/manual/fields";
import { MoneyBack, MoneyBackNote } from "@/components/manual/money-back";
import { useOtherSideOffer } from "@/components/manual/other-side";
import { periodSums } from "@/lib/analytics/period-sums";
import { shopText } from "@/lib/dataset/shop-text";
import { RuleDialog } from "@/components/personal/rule-dialog";
import type { RuleDraft } from "@/components/personal/rule-editor";
import { Why } from "@/components/personal/why";
import { TransactionForm } from "@/components/manual/transaction-form";
import { shopConditions } from "@/lib/personal/pattern";
import { useCatalog } from "@/lib/catalog-context";
import { hasLabel, LABEL_LIMITS, labelName, uniqueLabels } from "@/lib/labels";
import { useFinance } from "@/lib/finance-context";
import { formatDate, formatMoney, formatNumber } from "@/lib/format";
import { translations } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { merchantName } from "@/lib/merchant";
import { chipStyle } from "@/lib/color";
import { CloseIcon, EditIcon } from "@/components/icons";
import { cn } from "@/lib/utils";

type TypeFilter = "all" | "expense" | "income" | "internal" | "sort";

const PAGE = 100;

// The row that opens under another: the table can be wider than its card, so what is in it stays in view.
const editCell = "bg-[#f9fafb] @max-[901px]:block @max-[901px]:p-2.5";
const stuck = "sticky left-0 w-[calc(100cqi-24px)] @max-[901px]:w-auto";

// What is left of adding cents counts as zero: no sign, no colour.
const isZero = (value: number) => Math.abs(value) < 0.005;

// What an entry typed without a name is called; "always" for it would catch every such entry.
const UNNAMED = new Set(Object.values(translations).flatMap((strings) => [strings["edit.expense"], strings["edit.income"]]));

export function TransactionsView() {
  const { t, categoryName } = useI18n();
  const catalog = useCatalog();
  const { change, busy } = useChange();
  const accountOnly = useAccountOnly();
  const offerOtherSide = useOtherSideOffer();
  const [adding, setAdding] = useState(false);
  const add = useAddEntry(() => setAdding(true), "/transactions");
  const [editing, setEditing] = useState<string | null>(null);
  const router = useRouter();
  const [asked, setAsked] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [rule, setRule] = useState<RuleDraft | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const f = useFinance();
  const currency = f.effectiveCurrency;
  // "/transactions?tab=sort" opens what still needs a category.
  const [type, setType] = useState<TypeFilter>(useSearchParams().get("tab") === "sort" ? "sort" : "all");
  const [limit, setLimit] = useState<number>(PAGE);

  const [refunding, setRefunding] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const labels = useMemo(
    () => uniqueLabels(f.allTransactions.flatMap((row) => row.labels ?? [])).sort((a, b) => a.localeCompare(b)),
    [f.allTransactions]
  );
  const activeLabel = hasLabel(labels, label) ? label : "";

  // Search/category filtering comes from the shared model; the label and the type tabs narrow it further.
  const base = useMemo(
    () => (activeLabel ? f.recentTransactions.filter((row) => hasLabel(row.labels ?? [], activeLabel)) : f.recentTransactions),
    [f.recentTransactions, activeLabel]
  );

  const unsorted = useMemo(() => base.filter((transaction) => transaction.unsorted), [base]);
  const sorting = type === "sort" && unsorted.length > 0;
  /** One line per payee and direction, the most money first. */
  const payees = useMemo(() => {
    const groups = new Map<string, SorterItem & { ids: string[] }>();
    for (const row of unsorted) {
      const name = merchantName(row);
      const key = `${row.amount > 0 ? "in" : "out"} ${name.toLowerCase()}`;
      const group = groups.get(key) ?? { key, name, count: 0, sum: 0, currency, category: row.category, ids: [] };
      group.count += 1;
      group.sum += row.amount;
      group.ids.push(row.id);
      groups.set(key, group);
    }
    return [...groups.values()].sort((a, b) => Math.abs(b.sum) - Math.abs(a.sum));
  }, [unsorted, currency]);

  const rows = useMemo(
    () =>
      base.filter((transaction) => {
        if (sorting) return transaction.unsorted;
        if (type === "internal") return transaction.isInternalTransfer;
        if (type === "expense") return transaction.amount < 0 && !transaction.isInternalTransfer;
        if (type === "income") return transaction.amount > 0 && !transaction.isInternalTransfer;
        return true;
      }),
    [base, type, sorting]
  );

  // Sorting shows only the rows still without a category, so the totals are theirs.
  const sums = useMemo(
    () => periodSums([...f.incomeTransactions, ...f.spendingTransactions], sorting ? unsorted : base),
    [f.incomeTransactions, f.spendingTransactions, base, unsorted, sorting]
  );

  const tabs: { id: TypeFilter; label: string }[] = [
    { id: "all", label: t("tx.tab.all") },
    { id: "expense", label: t("tx.tab.expense") },
    { id: "income", label: t("tx.tab.income") },
    { id: "internal", label: t("tx.tab.internal") },
    ...(unsorted.length ? [{ id: "sort" as const, label: t("tx.tab.sort", { count: unsorted.length }) }] : []),
  ];

  const shown = rows.slice(0, limit);

  // Editing works on the stored row: the list may show it converted to another currency.
  const stored = useMemo(() => new Map(f.allTransactions.map((row) => [row.id, row])), [f.allTransactions]);
  const selectable = shown.filter((row) => !row.isPlanned && !row.mirrorOf).map((row) => row.id);
  // Rows filtered away or deleted drop out of the selection.
  const selected = selectable.filter((id) => picked.has(id));
  const toggle = (id: string) =>
    setPicked((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  /** "Always for this shop": the rule is shown with what it would change before it is saved. */
  const makeRule = (row: { merchant: string; description: string }, category: string) =>
    accountOnly(() => setRule({ conditions: shopConditions(shopText(row.merchant, merchantName(row))), actions: { category } }));
  // Not for a row without a name, nor for one named after its old category.
  const short = (row: { merchant: string; description: string }) => {
    const name = merchantName(row);
    return name.length > 30 ? `${name.slice(0, 30)}…` : name;
  };
  const named = (row: { merchant: string; category: string }) => !UNNAMED.has(row.merchant) && row.merchant !== categoryName(row.category);

  const changeCategory = (row: { id: string; merchant: string; description: string; category: string }, category: string) =>
    change(
      () => send("PATCH", "/api/transactions", { ids: [row.id], category }),
      () => t("edit.category", { category: categoryName(category) }),
      named(row)
        ? [
            {
              label: t("edit.always", { merchant: short(row) }),
              run: () => makeRule(row, category),
            },
          ]
        : []
    );

  const showLabel = (name: string) => {
    setLabel(name);
    setLimit(PAGE);
  };

  /** What the rows of one label add up to by category, biggest first, and the days they span. */
  const summary = useMemo(() => {
    if (!activeLabel || base.length === 0) return null;
    const spent = new Map<string, number>();
    let out = 0;
    let back = 0;
    for (const row of base) {
      if (row.isInternalTransfer) continue;
      if (row.amount > 0) back += row.amount;
      else {
        out -= row.amount;
        spent.set(row.category, (spent.get(row.category) ?? 0) - row.amount);
      }
    }
    // The list is newest first.
    return { out, back, from: base[base.length - 1].bookingDateISO, to: base[0].bookingDateISO, categories: [...spent].sort((a, b) => b[1] - a[1]) };
  }, [activeLabel, base]);

  const bulk = (body: { category: string } | { internal: boolean } | { addLabels: string[] } | { removeLabels: string[] }) =>
    change(
      () => send("PATCH", "/api/transactions", { ids: selected, ...body }),
      (result) => t("edit.changed", { count: result.count ?? 0 }),
      "internal" in body && body.internal ? offerOtherSide(selected) : []
    );

  /** The answer covers the payee's rows now and, as a rule, the ones to come. */
  const sortPayee = (item: SorterItem, category: string) =>
    accountOnly(() => {
      const ids = payees.find((payee) => payee.key === item.key)?.ids ?? [];
      const row = stored.get(ids[0]);
      void change(
        () => send("PATCH", "/api/transactions", { ids, category, rememberMerchant: Boolean(row && named(row)) }),
        (result) => t("edit.changed", { count: result.count ?? 0 })
      );
    });

  const remove = (ids: string[]) =>
    change(
      () => send("DELETE", "/api/transactions", { ids }),
      (result) => t("edit.deleted", { count: result.count ?? 0 })
    );

  /** Several rows go as one change in the history, which keeps them for 30 days. */
  const removeSelected = async () => {
    setDeleting(true);
    const result = (await send("POST", "/api/changes/delete", { ids: selected })) as Result & { changeId?: string; deleted?: number; ok: boolean };
    setDeleting(false);
    setAsked(false);
    if (!result.ok || !result.changeId) {
      showNotice({ text: t(result.error === "history_full" ? "changes.full" : "edit.failed"), bad: true });
    } else {
      const id = result.changeId;
      showNotice({
        text: t("changes.selected.done", { count: result.deleted ?? 0 }),
        actions: [
          {
            label: t("edit.undo"),
            run: () =>
              void send("POST", "/api/changes/undo", { id }).then((undone) => {
                showNotice(undone.ok && !undone.error ? { text: t("edit.undone") } : { text: t("edit.undoFailed"), bad: true });
                router.refresh();
              }),
          },
        ],
      });
    }
    router.refresh();
  };

  const addSection = !adding ? (
    <div>
      <Button variant="default" onClick={add}>
        + {t("edit.addTransaction")}
      </Button>
    </div>
  ) : f.isDemo ? (
    <DemoNotice onClose={() => setAdding(false)} />
  ) : (
    <Card>
      <TransactionForm onClose={() => setAdding(false)} />
    </Card>
  );

  const sumCard = (title: string, value: ReactNode, tone = "") => (
    <Card as="article" className="col-span-3 px-5 py-4.5 max-lg:col-span-12">
      <div className="eyebrow">{title}</div>
      <div className={cn(kpiValue, "mt-1.5", tone)}>{value}</div>
    </Card>
  );

  const hideTable = sorting || rows.length === 0;
  // The table needs about 910px; narrower than that, each transaction becomes a small card. It follows
  // the card's width, not the window's: the sidebar takes a part of it.
  const narrowRow =
    "@max-[901px]:grid @max-[901px]:grid-cols-[28px_minmax(0,1fr)_auto] @max-[901px]:[grid-template-areas:'pick_name_amount'_'pick_date_after'_'pick_cat_actions'_'pick_account_account'] @max-[901px]:gap-x-2 @max-[901px]:border-t @max-[901px]:border-line-soft @max-[901px]:py-2.5 @max-[901px]:hover:[&>td]:bg-transparent";
  const cell = "@max-[901px]:min-w-0 @max-[901px]:border-0 @max-[901px]:px-0 @max-[901px]:py-0.5 @min-[901px]:@max-[1001px]:px-1";
  const headCell = "@max-[901px]:hidden @min-[901px]:@max-[1001px]:px-1";
  const iconLook = "hover:bg-segment hover:text-foreground";

  return (
    <>
      {addSection}
      <section className="flex flex-wrap items-center gap-3">
        <label className="flex min-h-11 min-w-60 flex-1 items-center gap-2.5 rounded-lg border border-input bg-card px-3.5 focus-within:border-primary focus-within:ring-3 focus-within:ring-brand-soft">
          <SearchIcon aria-hidden="true" className="size-4.5 flex-none text-faint" />
          <input
            type="search"
            className="min-w-0 flex-1 border-0 bg-transparent text-sm outline-none"
            value={f.txSearch}
            placeholder={t("tx.searchHint")}
            aria-label={t("tx.search")}
            onChange={(event) => {
              f.setTxSearch(event.target.value);
              setLimit(PAGE);
            }}
          />
        </label>
        <Segmented
          aria-label={t("th.category")}
          value={type}
          onValueChange={(next) => {
            setType(next as TypeFilter);
            setLimit(PAGE);
          }}
        >
          {tabs.map((tab) => (
            <SegmentedItem key={tab.id} value={tab.id}>
              {tab.label}
            </SegmentedItem>
          ))}
        </Segmented>
        {labels.length > 0 && (
          <NativeSelect className="min-h-9" value={activeLabel} aria-label={t("labels.filter")} onChange={(event) => showLabel(event.target.value)}>
            <option value="">{t("labels.all")}</option>
            {labels.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </NativeSelect>
        )}
      </section>

      {summary && (
        <Card className="flex flex-col gap-1 px-5 py-3.5" role="status">
          <strong>
            {t("labels.summary", {
              name: activeLabel,
              spent: formatMoney(summary.out, currency),
              received: formatMoney(summary.back, currency),
              from: formatDate(summary.from),
              to: formatDate(summary.to),
            })}
          </strong>
          <span className="text-ui text-muted-foreground">{summary.categories.map(([id, value]) => `${categoryName(id)} ${formatMoney(value, currency)}`).join(" · ")}</span>
        </Card>
      )}

      <section className="grid grid-cols-12 gap-4">
        {sumCard(t("tx.sum.found"), formatNumber(rows.length))}
        {sumCard(t("tx.sum.income"), `${isZero(sums.income) ? "" : "+"}${formatMoney(sums.income, currency)}`, isZero(sums.income) ? "" : "text-good")}
        {sumCard(t("tx.sum.expense"), `${isZero(sums.expense) ? "" : "−"}${formatMoney(Math.abs(sums.expense), currency)}`, isZero(sums.expense) ? "" : "text-bad")}
        {sumCard(t("tx.sum.internal"), formatMoney(sums.internal, currency), "text-muted-foreground")}
      </section>

      <Card className="px-4 pt-3 pb-4 max-sm:px-4 max-sm:pt-3">
        {selected.length > 0 && (
          <div className="sticky top-2 z-20 mb-2 flex flex-wrap items-center gap-2 rounded-lg bg-brand-soft p-2 max-[701px]:gap-1.5 max-[701px]:text-ui max-[701px]:[&_button]:min-h-[34px] max-[701px]:[&_button]:px-2.5">
            <strong>{t("edit.selected", { count: selected.length })}</strong>
            <NativeSelect className="min-h-9" value="" disabled={busy} aria-label={t("edit.bulkCategory")} onChange={(event) => accountOnly(() => void bulk({ category: event.target.value }))}>
              <option value="" disabled>
                {t("edit.bulkCategory")}
              </option>
              <CategoryOptions />
            </NativeSelect>
            <form
              className="flex flex-wrap gap-1.5"
              onSubmit={(event) => {
                event.preventDefault();
                const name = labelName(newLabel);
                if (name) accountOnly(() => void bulk({ addLabels: [name] }).then((done) => done && setNewLabel("")));
              }}
            >
              <Input className="min-h-8 px-2.5 py-1.5" list="tx-labels" value={newLabel} maxLength={LABEL_LIMITS.length} placeholder={t("labels.addPlaceholder")} aria-label={t("labels.add")} onChange={(event) => setNewLabel(event.target.value)} />
              <datalist id="tx-labels">
                {labels.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
              <Button type="submit" disabled={busy || !labelName(newLabel)}>
                {t("labels.add")}
              </Button>
            </form>
            {activeLabel && (
              <Button disabled={busy} onClick={() => accountOnly(() => void bulk({ removeLabels: [activeLabel] }))}>
                {t("labels.remove", { name: activeLabel })}
              </Button>
            )}
            <Button disabled={busy} onClick={() => accountOnly(() => void bulk({ internal: true }))}>
              {t("edit.markInternal")}
            </Button>
            <Button disabled={busy} onClick={() => accountOnly(() => void bulk({ internal: false }))}>
              {t("edit.unmarkInternal")}
            </Button>
            <Button disabled={busy || asked} onClick={() => accountOnly(() => setAsked(true))}>
              {t("edit.delete")}
            </Button>
            <Button onClick={() => setPicked(new Set())}>{t("edit.clear")}</Button>
            {asked && (
              // The second question before several rows are deleted.
              <span className="flex w-full flex-wrap items-center gap-2" role="alert">
                <span>{t("changes.selected.question", { count: selected.length })}</span>
                <Button disabled={deleting} onClick={() => void removeSelected()}>
                  {t("edit.delete")}
                </Button>
                <Button autoFocus onClick={() => setAsked(false)}>
                  {t("settings.cancel")}
                </Button>
              </span>
            )}
          </div>
        )}
        {sorting && (
          <>
            <p className="text-ui text-muted-foreground">{t("tx.sort.hint")}</p>
            <MerchantSorter items={payees} onPick={sortPayee} />
          </>
        )}
        {rows.length === 0 && (
          <div className="flex flex-wrap items-center gap-2.5 px-2 py-5 text-muted-foreground" role="status">
            <span>{f.txSearch.trim() ? t("tx.none", { query: f.txSearch.trim() }) : t("tx.noneHere")}</span>
            {f.period !== "all" && <Button onClick={() => f.handlePeriodChange("all")}>{t("tx.searchAll")}</Button>}
            {f.txSearch.trim() && <Button onClick={() => f.setTxSearch("")}>{t("tx.clearSearch")}</Button>}
          </div>
        )}
        <Table containerClassName={cn("@container", hideTable && "hidden")} className="@max-[901px]:block @max-[901px]:[&_tbody]:block @max-[901px]:[&_thead]:block">
          <TableHeader>
            <TableRow className="@max-[901px]:block">
              <TableHead className="w-7 @max-[901px]:block @max-[901px]:w-auto @max-[901px]:px-0 @max-[901px]:py-1 @min-[901px]:@max-[1001px]:px-1">
                <label className="flex items-center gap-2 @max-[901px]:min-h-11">
                  <Checkbox
                    className="size-4.5"
                    aria-label={t("edit.selectAll")}
                    checked={selectable.length > 0 && selected.length === selectable.length}
                    onCheckedChange={(state) => setPicked(new Set(state === true ? selectable : []))}
                  />
                  {/* The words are for the narrow layout, where the table has no headings. */}
                  <span aria-hidden="true" className="hidden @max-[901px]:inline">{t("edit.selectAll")}</span>
                </label>
              </TableHead>
              <TableHead className={headCell}>{t("th.date")}</TableHead>
              <TableHead className={headCell}>{t("th.merchant")}</TableHead>
              <TableHead className={headCell}>{t("th.category")}</TableHead>
              <TableHead className={headCell}>{t("th.account")}</TableHead>
              <TableHead className={cn(headCell, "text-right whitespace-nowrap")}>{t("th.amount")}</TableHead>
              <TableHead className={cn(headCell, "text-right whitespace-nowrap")}>{t("th.balanceAfter")}</TableHead>
              <TableHead className={headCell} />
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((transaction) => {
              const source = stored.get(transaction.id) ?? transaction;
              const color = catalog.color(source.category);
              // Computed rows (the other side of a transfer) change by changing what they mirror.
              const locked = transaction.isPlanned || Boolean(transaction.mirrorOf);
              const name = merchantName(transaction);
              // Money that came in and may be somebody paying back.
              const incoming = !locked && source.amount > 0 && !transaction.isInternalTransfer;
              // Internal and planned rows are not counted. They look muted, but stay readable.
              const muted = transaction.isPlanned || transaction.isInternalTransfer;
              const td = cn(cell, muted && "text-muted-foreground");
              return (
                <Fragment key={transaction.id}>
                  <TableRow className={cn(narrowRow, muted && "bg-hover hover:[&>td]:bg-transparent")}>
                    <TableCell className={cn(td, "w-7 @max-[901px]:[grid-area:pick]")}>
                      {!locked && <Checkbox className="size-4.5" aria-label={t("edit.select", { name })} checked={picked.has(transaction.id)} onCheckedChange={() => toggle(transaction.id)} />}
                    </TableCell>
                    <TableCell className={cn(td, "whitespace-nowrap text-muted-foreground @max-[901px]:text-xs @max-[901px]:[grid-area:date]")}>{formatDate(transaction.bookingDateISO)}</TableCell>
                    <TableCell className={cn(td, "max-w-[260px] @max-[901px]:max-w-none @max-[901px]:[grid-area:name]")}>
                      <div className="truncate font-semibold">
                        {transaction.isPlanned && <Badge>{t("badge.planned")}</Badge>} {name}
                      </div>
                      {/* What the bank wrote, when the name is not the same words. */}
                      {transaction.description.trim().toLowerCase() !== name.toLowerCase() && <div className="truncate text-ui text-muted-foreground">{transaction.description}</div>}
                      {incoming && (
                        <MoneyBackNote
                          row={source}
                          purchase={source.refundOf ? stored.get(source.refundOf) : undefined}
                          busy={busy}
                          onUnlink={() => accountOnly(() => void change(() => send("PATCH", `/api/transactions/${transaction.id}`, { moneyBack: null }), () => t("edit.saved")))}
                        />
                      )}
                      {transaction.labels && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {transaction.labels.map((item) => (
                            <button key={item} type="button" className="cursor-pointer rounded-full border bg-transparent px-2 py-px text-xs text-muted-foreground" title={t("labels.show", { name: item })} onClick={() => showLabel(item)}>
                              {item}
                            </button>
                          ))}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className={cn(td, "@max-[901px]:self-center @max-[901px]:[grid-area:cat]")}>
                      <select
                        className={cn(catSelect, "@min-[901px]:@max-[1001px]:max-w-[150px]")}
                        style={chipStyle(color)}
                        aria-label={t("edit.categoryOf", { name })}
                        value={source.category}
                        disabled={locked}
                        onChange={(event) => accountOnly(() => void changeCategory(source, event.target.value))}
                      >
                        <CategoryOptions current={source.category} />
                      </select>
                      {transaction.isInternalTransfer && source.category !== "Internal Transfer" && <span className="text-ui text-muted-foreground"> {t("tx.internal")}</span>}
                    </TableCell>
                    <TableCell className={cn(td, "text-ink-2 @max-[901px]:text-xs @max-[901px]:[grid-area:account]", muted && "text-muted-foreground")}>{transaction.accountAlias}</TableCell>
                    <TableCell className={cn(td, "num text-right text-sm font-semibold whitespace-nowrap @max-[901px]:[grid-area:amount]", transaction.amount >= 0 && !muted && "text-good")}>
                      {transaction.amount >= 0 ? "+" : "−"}
                      {formatMoney(Math.abs(transaction.amount), transaction.currency)}
                    </TableCell>
                    <TableCell
                      className={cn(td, "num text-right whitespace-nowrap text-muted-foreground @max-[901px]:text-xs @max-[901px]:before:content-[attr(data-label)':_'] @max-[901px]:[grid-area:after]")}
                      data-label={t("th.balanceAfter")}
                    >
                      {formatMoney(transaction.balanceAfter, transaction.currency)}
                    </TableCell>
                    <TableCell className={cn(td, "@max-[901px]:text-right @max-[901px]:[grid-area:actions]")}>
                      {!locked && (
                        <span className="inline-flex whitespace-nowrap">
                          {incoming && !source.refundOf && !source.refundCategory && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className={iconLook}
                              aria-label={`${t("back.button")}: ${name}`}
                              aria-expanded={refunding === transaction.id}
                              title={t("back.button")}
                              onClick={() =>
                                accountOnly(() => {
                                  setEditing(null);
                                  setRefunding(refunding === transaction.id ? null : transaction.id);
                                })
                              }
                            >
                              <span aria-hidden="true">↩</span>
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="icon"
                            className={iconLook}
                            id={`edit-${transaction.id}`}
                            aria-label={t("edit.editRow", { name })}
                            aria-expanded={editing === transaction.id}
                            title={t("edit.edit")}
                            onClick={() => accountOnly(() => setEditing(editing === transaction.id ? null : transaction.id))}
                          >
                            <EditIcon />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className={iconLook}
                            disabled={busy}
                            aria-label={t("edit.deleteRow", { name })}
                            title={t("edit.delete")}
                            onClick={() => accountOnly(() => void remove([transaction.id]))}
                          >
                            <CloseIcon />
                          </Button>
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                  {refunding === transaction.id && incoming && (
                    <TableRow className="@max-[901px]:block">
                      <TableCell colSpan={8} className={editCell}>
                        <div className={stuck}>
                          <MoneyBack row={source} onClose={() => setRefunding(null)} />
                        </div>
                      </TableCell>
                    </TableRow>
                  )}
                  {editing === transaction.id && (
                    <TableRow className="@max-[901px]:block">
                      <TableCell colSpan={8} className={editCell}>
                        <div className={stuck}>
                          <TransactionForm
                            row={source}
                            onClose={() => {
                              setEditing(null);
                              requestAnimationFrame(() => document.getElementById(`edit-${transaction.id}`)?.focus());
                            }}
                          />
                          <div className="mt-2 flex flex-wrap items-center gap-2.5">
                            <Why id={transaction.id} />
                            {incoming && !source.refundOf && !source.refundCategory && (
                              <Button
                                onClick={() => {
                                  setEditing(null);
                                  setRefunding(transaction.id);
                                }}
                              >
                                {t("back.button")}
                              </Button>
                            )}
                            {named(transaction) && <Button onClick={() => makeRule(transaction, source.category)}>{t("edit.always", { merchant: short(transaction) })}</Button>}
                          </div>
                        </div>
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              );
            })}
          </TableBody>
        </Table>
        <div className={cn("flex flex-wrap items-center justify-between gap-3 border-t border-line-soft px-2 pt-3.5", hideTable && "hidden")}>
          <span className="text-ui text-muted-foreground">{t("tx.shown", { shown: formatNumber(shown.length), total: formatNumber(rows.length) })}</span>
          {rows.length > shown.length && <Button onClick={() => setLimit((current) => current + PAGE)}>{t("tx.more")}</Button>}
        </div>
      </Card>
      {rule && <RuleDialog initial={rule} onClose={() => setRule(null)} />}
      <Notices />
    </>
  );
}
