/** The draft's rows: search, filters, pages, and the changes a row can get. */
import { useAccountOnly } from "@/components/manual/client";
import { RuleDialog } from "@/components/personal/rule-dialog";
import type { RuleDraft } from "@/components/personal/rule-editor";
import { shopConditions } from "@/lib/personal/pattern";
import { useEffect, useState } from "react";
import { CategoryOptions, Field, MIN_DATE } from "@/components/manual/fields";
import { useCatalog } from "@/lib/catalog-context";
import { chipStyle } from "@/lib/color";
import { formatDate, formatMoney, formatNumber } from "@/lib/format";
import type { DraftEdit, DraftPage, DraftSummary } from "@/lib/import/service";
import { useI18n } from "@/lib/i18n-context";
import type { TransactionCategory } from "@/types/bank";
import type { Query } from "./api";

export const PAGE_SIZE = 50;

const FILTERS = ["all", "uncategorized", "internal", "excluded", "attention"] as const;

type Row = DraftPage["rows"][number];

function RowItem({ row, account, onEdit }: { row: Row; account: string; onEdit: (edit: DraftEdit) => void }) {
  const { t, categoryName } = useI18n();
  const catalog = useCatalog();
  const [expanded, setExpanded] = useState(false);
  // The category just chosen for this row, to offer it for the whole merchant.
  const [chosen, setChosen] = useState<TransactionCategory | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [rule, setRule] = useState<RuleDraft | null>(null);
  const accountOnly = useAccountOnly();
  const makeRule = (category: string) =>
    accountOnly(() => setRule({ conditions: row.merchant === "—" ? { text: [row.description.slice(0, 200)] } : shopConditions(row.merchant), actions: { category } }));
  const color = catalog.color(row.category);
  const name = row.merchant === "—" ? row.description : row.merchant;
  const skipped = row.include === false;

  const flags = [
    skipped && (row.duplicate === "exact" ? t("imp.row.duplicate") : t("imp.row.skipped")),
    row.include === null && t("imp.row.possible"),
    row.internal && t("imp.row.transfer"),
    !row.internal && row.transferCandidates && t("imp.row.unclear"),
    row.refundOf && t("imp.row.refund"),
  ].filter(Boolean) as string[];

  return (
    <li className={`imp-row ${skipped ? "skipped" : ""}`}>
      <div className="imp-row-name">
        <strong>{name}</strong>
        {name !== row.description && <span className="sub">{row.description}</span>}
        <span className="sub">
          {formatDate(row.date)} · {account}
        </span>
      </div>
      <span className={`num imp-row-amount ${row.amount > 0 ? "positive" : ""}`}>{formatMoney(row.amount, row.currency)}</span>
      <div className="imp-row-tools">
        <select
          className="cat-select"
          aria-label={t("imp.row.category", { name })}
          style={chipStyle(color)}
          value={row.category}
          onChange={(event) => {
            const category = event.target.value as TransactionCategory;
            setChosen(category);
            onEdit({ type: "row", id: row.id, category });
          }}
        >
          <CategoryOptions current={row.category} />
        </select>
        {flags.map((flag) => (
          <span key={flag} className="chip">
            {flag}
          </span>
        ))}
        <button
          type="button"
          className="btn imp-row-more"
          aria-expanded={expanded}
          aria-label={t("imp.row.moreLabel", { name })}
          onClick={() => setExpanded(!expanded)}
        >
          {t(expanded ? "imp.row.less" : "imp.row.more")}
        </button>
      </div>

      {chosen && (
        <button
          type="button"
          className="btn imp-apply"
          onClick={() => {
            onEdit({ type: "merchant", merchant: row.merchantId, category: chosen, rule: true });
            setChosen(null);
          }}
        >
          {t("imp.row.applyAll", { category: categoryName(chosen), merchant: name })}
        </button>
      )}

      {rule && (
        <RuleDialog
          initial={rule}
          onClose={() => setRule(null)}
          // The rows of this import that the rule was made from take its category at once.
          onSaved={({ actions }) => actions.category && onEdit({ type: "merchant", merchant: row.merchantId, category: actions.category })}
        />
      )}

      {expanded && (
        <div
          className="imp-row-panel"
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            setExpanded(false);
            event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(".imp-row-more")?.focus();
          }}
        >
          <div className="chips">
            <button type="button" className="btn" onClick={() => onEdit({ type: "row", id: row.id, include: skipped })}>
              {t(skipped ? "imp.row.include" : "imp.row.exclude")}
            </button>
            <button type="button" className="btn" onClick={() => onEdit({ type: "row", id: row.id, internal: !row.internal })}>
              {t(row.internal ? "imp.row.unmarkTransfer" : "imp.row.markTransfer")}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => onEdit({ type: "merchant", merchant: row.merchantId, category: row.category, rule: true })}
            >
              {t("imp.row.applyAll.short")}
            </button>
            <button type="button" className="btn" onClick={() => makeRule(row.category)}>
              {t("rules.always")}
            </button>
          </div>
          <form
            className="imp-edit"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const date = String(form.get("date"));
              const amount = Number(String(form.get("amount")).replace(/\s/g, "").replace(",", "."));
              const description = String(form.get("description"));
              if (!date || date < MIN_DATE || String(form.get("amount")).trim() === "" || !Number.isFinite(amount) || Math.abs(amount) >= 1e12) {
                setInvalid(true);
                return;
              }
              setInvalid(false);
              // Only what changed, so an untouched field keeps following the file.
              const changes = {
                ...(date !== row.date ? { date } : {}),
                ...(amount !== row.amount ? { amount } : {}),
                ...(description !== row.description ? { description } : {}),
              };
              if (Object.keys(changes).length > 0) onEdit({ type: "row", id: row.id, ...changes });
              setExpanded(false);
            }}
          >
            <Field label={t("imp.row.date")}>
              <input type="date" name="date" defaultValue={row.date} min={MIN_DATE} required />
            </Field>
            <Field label={t("imp.row.amount")}>
              <input name="amount" defaultValue={row.amount} inputMode="text" required />
            </Field>
            <Field label={t("imp.row.description")} wide>
              <input name="description" defaultValue={row.description} maxLength={500} />
            </Field>
            <button type="submit" className="btn primary">
              {t("imp.row.save")}
            </button>
            {invalid && (
              <p className="negative" role="alert">
                {t("imp.row.invalid")}
              </p>
            )}
          </form>
        </div>
      )}
    </li>
  );
}

interface Props {
  summary: DraftSummary;
  page: DraftPage | null;
  query: Query;
  onQuery: (change: Partial<Query>) => void;
  onEdit: (edit: DraftEdit) => void;
}

export function Rows({ summary, page, query, onQuery, onEdit }: Props) {
  const { t } = useI18n();
  const [search, setSearch] = useState(query.search);
  const accounts = new Map(summary.accounts.map((account) => [account.id, account.name]));

  useEffect(() => {
    if (search === query.search) return;
    const timer = setTimeout(() => onQuery({ search, offset: 0 }), 300);
    return () => clearTimeout(timer);
  }, [search, query.search, onQuery]);

  const total = page?.total ?? 0;
  const offset = page?.offset ?? 0;

  return (
    <section className="card" aria-labelledby="imp-rows-title">
      <h2 id="imp-rows-title">{t("imp.rows")}</h2>
      <div className="imp-filters">
        <Field label={t("imp.search")} wide>
          <input type="search" value={search} maxLength={100} placeholder={t("imp.search.placeholder")} onChange={(event) => setSearch(event.target.value)} />
        </Field>
        <Field label={t("imp.filter")}>
          <select value={query.filter} onChange={(event) => onQuery({ filter: event.target.value as Query["filter"], offset: 0 })}>
            {FILTERS.map((filter) => (
              <option key={filter} value={filter}>
                {t(`imp.filter.${filter}`)}
              </option>
            ))}
          </select>
        </Field>
        {summary.accounts.length > 1 && (
          <Field label={t("imp.filter.account")}>
            <select value={query.account} onChange={(event) => onQuery({ account: event.target.value, offset: 0 })}>
              <option value="">{t("imp.filter.account.all")}</option>
              {summary.accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name} ({account.currency})
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>

      {page && total === 0 && <p className="sub">{t("imp.rows.none")}</p>}
      <ul className="imp-rows" aria-busy={!page}>
        {page?.rows.map((row) => (
          <RowItem key={row.id} row={row} account={accounts.get(row.account) ?? ""} onEdit={onEdit} />
        ))}
      </ul>

      {total > 0 && (
        <nav className="imp-pager" aria-label={t("imp.rows")}>
          <button type="button" className="btn" hidden={total <= PAGE_SIZE} disabled={offset === 0} onClick={() => onQuery({ offset: Math.max(0, offset - PAGE_SIZE) })}>
            {t("imp.rows.prev")}
          </button>
          <span className="sub" role="status">
            {t("imp.rows.range", { from: formatNumber(offset + 1), to: formatNumber(offset + (page?.rows.length ?? 0)), total: formatNumber(total) })}
          </span>
          <button type="button" className="btn" hidden={total <= PAGE_SIZE} disabled={offset + PAGE_SIZE >= total} onClick={() => onQuery({ offset: offset + PAGE_SIZE })}>
            {t("imp.rows.next")}
          </button>
        </nav>
      )}
    </section>
  );
}
