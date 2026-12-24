/** What confirming will add, account by account, with each account's name and type editable. */
import { useState } from "react";
import { Field } from "@/components/manual/fields";
import { formatMoney, formatNumber } from "@/lib/format";
import type { DraftEdit, DraftSummary } from "@/lib/import/service";
import { LANG_LOCALE } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { accountEdit, isolate, leftOut } from "./logic";

type Account = DraftSummary["accounts"][number];

const TYPES = ["bank", "cash", "investment", "debt", "deposit"] as const;
const KINDS = ["Personal", "Business", "Unknown"] as const;

/** First and last month of what will be added. */
function usePeriod(summary: DraftSummary): string | null {
  const { t, lang } = useI18n();
  const months = summary.totals.map((total) => total.month).sort();
  if (months.length === 0) return null;
  const format = new Intl.DateTimeFormat(LANG_LOCALE[lang], { month: "long", year: "numeric", timeZone: "UTC" });
  const name = (month: string) => format.format(new Date(`${month}-01T00:00:00Z`));
  const from = name(months[0]);
  const to = name(months[months.length - 1]);
  return from === to ? t("imp.periodOne", { from }) : t("imp.period", { from, to });
}

function AccountRow({ account, summary, onEdit }: { account: Account; summary: DraftSummary; onEdit: (edit: DraftEdit) => void }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const sums = { in: 0, out: 0, transfersIn: 0, transfersOut: 0, count: 0 };
  for (const total of summary.totals) {
    if (total.account !== account.id) continue;
    for (const key of Object.keys(sums) as (keyof typeof sums)[]) sums[key] += total[key];
  }
  const money = (value: number) => formatMoney(value, account.currency);

  return (
    <li className="imp-account">
      <div className="imp-account-head">
        <div className="imp-grow">
          <strong>{account.name}</strong>
          <span className="sub">
            {[account.number, account.currency, t("imp.account.count", { count: formatNumber(sums.count) })].filter(Boolean).join(" · ")}
          </span>
        </div>
        <span className={`chip ${account.status === "question" ? "bad" : account.status === "new" ? "accent" : ""}`}>
          {t(`imp.account.${account.status === "matched" ? "existing" : account.status}`)}
        </span>
        <button
          type="button"
          className="btn"
          aria-expanded={editing}
          aria-label={t("imp.account.editLabel", { name: account.name })}
          onClick={() => setEditing(!editing)}
        >
          {t("imp.account.edit")}
        </button>
      </div>
      <div className="imp-flow">
        <span>
          <span className="sub">{t("imp.account.in")}</span>
          <span className="num positive">{money(sums.in - sums.transfersIn)}</span>
        </span>
        <span>
          <span className="sub">{t("imp.account.out")}</span>
          <span className="num negative">{money(sums.out - sums.transfersOut)}</span>
        </span>
      </div>
      {sums.transfersIn + sums.transfersOut > 0 && (
        <p className="sub">{t("imp.account.transfers", { in: money(sums.transfersIn), out: money(sums.transfersOut) })}</p>
      )}
      {account.separated && (
        <button type="button" className="btn" onClick={() => onEdit({ type: "account", id: account.id, target: "auto" })}>
          {t("imp.account.rechoose")}
        </button>
      )}
      {editing && (
        <form
          className="imp-edit"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const change = accountEdit(account, {
              name: String(form.get("name")),
              type: form.get("type") as Account["type"],
              kind: form.get("kind") as Account["kind"],
              separate: Boolean(form.get("separate")),
            });
            if (change) onEdit(change);
            setEditing(false);
          }}
        >
          <Field label={t("imp.account.name")} wide>
            <input name="name" defaultValue={account.name} maxLength={80} autoFocus />
          </Field>
          <Field label={t("imp.account.type")}>
            <select name="type" defaultValue={account.type}>
              {TYPES.map((type) => (
                <option key={type} value={type}>
                  {t(`imp.type.${type}`)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("imp.account.kind")}>
            <select name="kind" defaultValue={account.kind}>
              {KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {t(`kind.${kind}`)}
                </option>
              ))}
            </select>
          </Field>
          {account.status === "matched" && (
            <label className="imp-check">
              <input type="checkbox" name="separate" /> {t("imp.account.separate")}
            </label>
          )}
          <button type="submit" className="btn primary">
            {t("imp.row.save")}
          </button>
        </form>
      )}
    </li>
  );
}

export function Totals({ summary, onEdit }: { summary: DraftSummary; onEdit: (edit: DraftEdit) => void }) {
  const { t } = useI18n();
  const period = usePeriod(summary);
  const { counts, questions } = summary;
  const skipped = leftOut(summary);

  return (
    <>
      <p className="imp-headline">
        {/* With duplicates still unanswered it is too early to say that nothing is new. */}
        {counts.included > 0 || questions.duplicates > 0
          ? t("imp.toAdd", { count: formatNumber(counts.included) })
          : t(counts.rows > 0 ? "imp.nothing" : "imp.empty")}
      </p>
      <p className="sub">
        {[
          period,
          skipped > 0 && t("imp.leftOut", { count: formatNumber(skipped) }),
          counts.uncategorized > 0 && t("imp.uncategorized", { count: formatNumber(counts.uncategorized) }),
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <ul className="imp-list">
        {summary.accounts.map((account) => (
          <AccountRow key={account.id} account={account} summary={summary} onEdit={onEdit} />
        ))}
      </ul>
      <p className="sub imp-files">{t("imp.files", { files: summary.files.map(isolate).join(", ") })}</p>
    </>
  );
}
