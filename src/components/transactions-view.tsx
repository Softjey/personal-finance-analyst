"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Fragment, useMemo, useState } from "react";
import { MerchantSorter, type SorterItem } from "@/components/import/merchant-sorter";
import { Notices, send, showNotice, useAccountOnly, useChange, type Result } from "@/components/manual/client";
import { CategoryOptions, DemoNotice, useAddEntry } from "@/components/manual/fields";
import { MoneyBack, MoneyBackNote } from "@/components/manual/money-back";
import { useOtherSideOffer } from "@/components/manual/other-side";
import { PlannedSection } from "@/components/manual/planned";
import { RulesSection } from "@/components/manual/rules";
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

type TypeFilter = "all" | "expense" | "income" | "internal" | "sort";

const PAGE = 100;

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

  const sums = useMemo(() => {
    let income = 0;
    let expense = 0;
    let internal = 0;
    base.forEach((transaction) => {
      if (transaction.isInternalTransfer) internal += Math.abs(transaction.amount);
      else if (transaction.amount > 0) income += transaction.amount;
      else expense += transaction.amount;
    });
    return { income, expense, internal };
  }, [base]);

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
      <button type="button" className="btn primary" onClick={add}>
        + {t("edit.addTransaction")}
      </button>
    </div>
  ) : f.isDemo ? (
    <DemoNotice onClose={() => setAdding(false)} />
  ) : (
    <section className="card">
      <TransactionForm onClose={() => setAdding(false)} />
    </section>
  );

  return (
    <>
      {addSection}
      <section style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
        <label className="search">
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="#667085" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <circle cx="8" cy="8" r="5.5" />
            <path d="M12.5 12.5L16 16" />
          </svg>
          <input
            type="search"
            value={f.txSearch}
            placeholder={t("tx.searchHint")}
            aria-label={t("tx.search")}
            onChange={(event) => {
              f.setTxSearch(event.target.value);
              setLimit(PAGE);
            }}
          />
        </label>
        <div className="seg" role="group" aria-label={t("th.category")}>
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={type === tab.id ? "on" : ""}
              onClick={() => {
                setType(tab.id);
                setLimit(PAGE);
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>
        {labels.length > 0 && (
          <select className="plain-select" value={activeLabel} aria-label={t("labels.filter")} onChange={(event) => showLabel(event.target.value)}>
            <option value="">{t("labels.all")}</option>
            {labels.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        )}
      </section>

      {summary && (
        <section className="card tx-label-summary" role="status">
          <strong>
            {t("labels.summary", {
              name: activeLabel,
              spent: formatMoney(summary.out, currency),
              received: formatMoney(summary.back, currency),
              from: formatDate(summary.from),
              to: formatDate(summary.to),
            })}
          </strong>
          <span className="sub">{summary.categories.map(([id, value]) => `${categoryName(id)} ${formatMoney(value, currency)}`).join(" · ")}</span>
        </section>
      )}

      <section className="grid-12" style={{ gap: 16 }}>
        <article className="card span-3" style={{ padding: "18px 20px" }}>
          <div className="eyebrow">{t("tx.sum.found")}</div>
          <div className="kpi-value" style={{ marginTop: 6 }}>
            {formatNumber(rows.length)}
          </div>
        </article>
        <article className="card span-3" style={{ padding: "18px 20px" }}>
          <div className="eyebrow">{t("tx.sum.income")}</div>
          <div className={`kpi-value ${isZero(sums.income) ? "" : "positive"}`} style={{ marginTop: 6 }}>
            {isZero(sums.income) ? "" : "+"}
            {formatMoney(sums.income, currency)}
          </div>
        </article>
        <article className="card span-3" style={{ padding: "18px 20px" }}>
          <div className="eyebrow">{t("tx.sum.expense")}</div>
          <div className={`kpi-value ${isZero(sums.expense) ? "" : "negative"}`} style={{ marginTop: 6 }}>
            {isZero(sums.expense) ? "" : "−"}
            {formatMoney(Math.abs(sums.expense), currency)}
          </div>
        </article>
        <article className="card span-3" style={{ padding: "18px 20px" }}>
          <div className="eyebrow">{t("tx.sum.internal")}</div>
          <div className="kpi-value" style={{ marginTop: 6, color: "var(--muted)" }}>
            {formatMoney(sums.internal, currency)}
          </div>
        </article>
      </section>

      <section className="card" style={{ padding: "12px 16px 16px" }}>
        {selected.length > 0 && (
          <div className="bulk-bar">
            <strong>{t("edit.selected", { count: selected.length })}</strong>
            <select className="plain-select" value="" disabled={busy} aria-label={t("edit.bulkCategory")} onChange={(event) => accountOnly(() => void bulk({ category: event.target.value }))}>
              <option value="" disabled>
                {t("edit.bulkCategory")}
              </option>
              <CategoryOptions />
            </select>
            <form
              className="tx-label-add"
              onSubmit={(event) => {
                event.preventDefault();
                const name = labelName(newLabel);
                if (name) accountOnly(() => void bulk({ addLabels: [name] }).then((done) => done && setNewLabel("")));
              }}
            >
              <input list="tx-labels" value={newLabel} maxLength={LABEL_LIMITS.length} placeholder={t("labels.addPlaceholder")} aria-label={t("labels.add")} onChange={(event) => setNewLabel(event.target.value)} />
              <datalist id="tx-labels">
                {labels.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
              <button type="submit" className="btn" disabled={busy || !labelName(newLabel)}>
                {t("labels.add")}
              </button>
            </form>
            {activeLabel && (
              <button type="button" className="btn" disabled={busy} onClick={() => accountOnly(() => void bulk({ removeLabels: [activeLabel] }))}>
                {t("labels.remove", { name: activeLabel })}
              </button>
            )}
            <button type="button" className="btn" disabled={busy} onClick={() => accountOnly(() => void bulk({ internal: true }))}>
              {t("edit.markInternal")}
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => accountOnly(() => void bulk({ internal: false }))}>
              {t("edit.unmarkInternal")}
            </button>
            <button type="button" className="btn" disabled={busy || asked} onClick={() => accountOnly(() => setAsked(true))}>
              {t("edit.delete")}
            </button>
            <button type="button" className="btn" onClick={() => setPicked(new Set())}>
              {t("edit.clear")}
            </button>
            {asked && (
              <span className="bulk-confirm" role="alert">
                <span>{t("changes.selected.question", { count: selected.length })}</span>
                <button type="button" className="btn" disabled={deleting} onClick={() => void removeSelected()}>
                  {t("edit.delete")}
                </button>
                <button type="button" className="btn" autoFocus onClick={() => setAsked(false)}>
                  {t("settings.cancel")}
                </button>
              </span>
            )}
          </div>
        )}
        {sorting && (
          <>
            <p className="sub">{t("tx.sort.hint")}</p>
            <MerchantSorter items={payees} onPick={sortPayee} />
          </>
        )}
        {rows.length === 0 && (
          <div className="tx-none" role="status">
            <span>{f.txSearch.trim() ? t("tx.none", { query: f.txSearch.trim() }) : t("tx.noneHere")}</span>
            {f.period !== "all" && (
              <button type="button" className="btn" onClick={() => f.handlePeriodChange("all")}>
                {t("tx.searchAll")}
              </button>
            )}
            {f.txSearch.trim() && (
              <button type="button" className="btn" onClick={() => f.setTxSearch("")}>
                {t("tx.clearSearch")}
              </button>
            )}
          </div>
        )}
        <div className="table-wrap" style={sorting || rows.length === 0 ? { display: "none" } : undefined}>
          <table className="tx-table">
            <thead>
              <tr>
                <th className="pick-col">
                  <input
                    type="checkbox"
                    aria-label={t("edit.selectAll")}
                    checked={selectable.length > 0 && selected.length === selectable.length}
                    onChange={(event) => setPicked(new Set(event.target.checked ? selectable : []))}
                  />
                </th>
                <th>{t("th.date")}</th>
                <th>{t("th.merchant")}</th>
                <th>{t("th.category")}</th>
                <th>{t("th.account")}</th>
                <th className="num-col">{t("th.amount")}</th>
                <th className="num-col">{t("th.balanceAfter")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((transaction) => {
                const source = stored.get(transaction.id) ?? transaction;
                const color = catalog.color(source.category);
                // Computed rows (the other side of a transfer) change by changing what they mirror.
                const locked = transaction.isPlanned || Boolean(transaction.mirrorOf);
                const name = merchantName(transaction);
                // Money that came in and may be somebody paying back.
                const incoming = !locked && source.amount > 0 && !transaction.isInternalTransfer;
                return (
                  <Fragment key={transaction.id}>
                    <tr className={transaction.isPlanned ? "planned-row" : transaction.isInternalTransfer ? "internal-row" : ""}>
                      <td className="pick-col">
                        {!locked && (
                          <input type="checkbox" aria-label={t("edit.select", { name })} checked={picked.has(transaction.id)} onChange={() => toggle(transaction.id)} />
                        )}
                      </td>
                      <td className="date-col">{formatDate(transaction.bookingDateISO)}</td>
                      <td className="name-col">
                        <div className="tx-name">
                          {transaction.isPlanned && <span className="chip">{t("badge.planned")}</span>} {name}
                        </div>
                        {/* What the bank wrote, when the name is not the same words. */}
                        {transaction.description.trim().toLowerCase() !== name.toLowerCase() && <div className="sub tx-name-sub">{transaction.description}</div>}
                        {incoming && (
                          <MoneyBackNote
                            row={source}
                            purchase={source.refundOf ? stored.get(source.refundOf) : undefined}
                            busy={busy}
                            onUnlink={() => accountOnly(() => void change(() => send("PATCH", `/api/transactions/${transaction.id}`, { moneyBack: null }), () => t("edit.saved")))}
                          />
                        )}
                        {transaction.labels && (
                          <div className="tx-labels">
                            {transaction.labels.map((item) => (
                              <button key={item} type="button" className="tx-label" title={t("labels.show", { name: item })} onClick={() => showLabel(item)}>
                                {item}
                              </button>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="cat-col">
                        <select
                          className="cat-select"
                          style={chipStyle(color)}
                          aria-label={t("edit.categoryOf", { name })}
                          value={source.category}
                          disabled={locked}
                          onChange={(event) => accountOnly(() => void changeCategory(source, event.target.value))}
                        >
                          <CategoryOptions current={source.category} />
                        </select>
                        {transaction.isInternalTransfer && source.category !== "Internal Transfer" && <span className="sub"> {t("tx.internal")}</span>}
                      </td>
                      <td className="account-col">{transaction.accountAlias}</td>
                      <td className={`num-col num amount-col ${transaction.amount >= 0 ? "positive" : ""}`}>
                        {transaction.amount >= 0 ? "+" : "−"}
                        {formatMoney(Math.abs(transaction.amount), transaction.currency)}
                      </td>
                      <td className="num-col num after-col">{formatMoney(transaction.balanceAfter, transaction.currency)}</td>
                      <td className="act-col">
                        {!locked && (
                          <span className="row-actions">
                            {incoming && !source.refundOf && !source.refundCategory && (
                              <button
                                type="button"
                                className="icon-btn"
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
                              </button>
                            )}
                            <button
                              type="button"
                              className="icon-btn"
                              id={`edit-${transaction.id}`}
                              aria-label={t("edit.editRow", { name })}
                              aria-expanded={editing === transaction.id}
                              title={t("edit.edit")}
                              onClick={() => accountOnly(() => setEditing(editing === transaction.id ? null : transaction.id))}
                            >
                              <EditIcon />
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              disabled={busy}
                              aria-label={t("edit.deleteRow", { name })}
                              title={t("edit.delete")}
                              onClick={() => accountOnly(() => void remove([transaction.id]))}
                            >
                              <CloseIcon />
                            </button>
                          </span>
                        )}
                      </td>
                    </tr>
                    {refunding === transaction.id && incoming && (
                      <tr className="edit-row">
                        <td colSpan={8}>
                          <MoneyBack row={source} onClose={() => setRefunding(null)} />
                        </td>
                      </tr>
                    )}
                    {editing === transaction.id && (
                      <tr className="edit-row">
                        <td colSpan={8}>
                          <TransactionForm
                            row={source}
                            onClose={() => {
                              setEditing(null);
                              requestAnimationFrame(() => document.getElementById(`edit-${transaction.id}`)?.focus());
                            }}
                          />
                          <div className="rule-from-row">
                            <Why id={transaction.id} />
                            {incoming && !source.refundOf && !source.refundCategory && (
                              <button
                                type="button"
                                className="btn"
                                onClick={() => {
                                  setEditing(null);
                                  setRefunding(transaction.id);
                                }}
                              >
                                {t("back.button")}
                              </button>
                            )}
                            {named(transaction) && (
                              <button type="button" className="btn" onClick={() => makeRule(transaction, source.category)}>
                                {t("edit.always", { merchant: short(transaction) })}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        <div style={{ display: sorting || rows.length === 0 ? "none" : "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "14px 8px 0", borderTop: "1px solid var(--line-soft)" }}>
          <span className="sub">{t("tx.shown", { shown: formatNumber(shown.length), total: formatNumber(rows.length) })}</span>
          {rows.length > shown.length && (
            <button type="button" className="btn" onClick={() => setLimit((current) => current + PAGE)}>
              {t("tx.more")}
            </button>
          )}
        </div>
      </section>

      <PlannedSection />
      <RulesSection />
      {rule && <RuleDialog initial={rule} onClose={() => setRule(null)} />}
      <Notices />
    </>
  );
}
