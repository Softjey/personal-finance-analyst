/** What confirming will add, account by account, with each account's name and type editable. */
import { useState } from "react";
import { editInput, editSelect, Field } from "@/components/manual/fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { NativeSelect } from "@/components/ui/native-select";
import { formatMoney, formatNumber } from "@/lib/format";
import type { DraftEdit, DraftSummary } from "@/lib/import/service";
import { LANG_LOCALE } from "@/lib/i18n";
import { useFinance } from "@/lib/finance-context";
import { useI18n } from "@/lib/i18n-context";
import { accountEdit, isolate, leftOut } from "./logic";
import { importFields, importItem, importList, importSub } from "./styles";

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
  const { hasBusiness } = useFinance();
  const [editing, setEditing] = useState(false);
  const sums = { in: 0, out: 0, transfersIn: 0, transfersOut: 0, count: 0 };
  for (const total of summary.totals) {
    if (total.account !== account.id) continue;
    for (const key of Object.keys(sums) as (keyof typeof sums)[]) sums[key] += total[key];
  }
  const money = (value: number) => formatMoney(value, account.currency);

  return (
    <li className={importItem}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 flex-[1_1_180px] flex-col">
          <strong>{account.name}</strong>
          <span className={importSub}>
            {[account.number, account.currency, t("imp.account.count", { count: formatNumber(sums.count) })].filter(Boolean).join(" · ")}
          </span>
        </div>
        <Badge variant={account.status === "question" ? "bad" : account.status === "new" ? "accent" : "default"}>
          {t(`imp.account.${account.status === "matched" ? "existing" : account.status}`)}
        </Badge>
        <Button aria-expanded={editing} aria-label={t("imp.account.editLabel", { name: account.name })} onClick={() => setEditing(!editing)}>
          {t("imp.account.edit")}
        </Button>
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-7 gap-y-1.5 [&>span]:flex [&>span]:flex-col">
        <span>
          <span className={importSub}>{t("imp.account.in")}</span>
          <span className="num text-lg font-semibold text-good">{money(sums.in - sums.transfersIn)}</span>
        </span>
        <span>
          <span className={importSub}>{t("imp.account.out")}</span>
          <span className="num text-lg font-semibold text-bad">{money(sums.out - sums.transfersOut)}</span>
        </span>
      </div>
      {sums.transfersIn + sums.transfersOut > 0 && (
        <p className={importSub}>{t("imp.account.transfers", { in: money(sums.transfersIn), out: money(sums.transfersOut) })}</p>
      )}
      {account.separated && (
        <Button onClick={() => onEdit({ type: "account", id: account.id, target: "auto" })}>{t("imp.account.rechoose")}</Button>
      )}
      {editing && (
        <form
          className={importFields}
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const change = accountEdit(account, {
              name: String(form.get("name")),
              type: form.get("type") as Account["type"],
              kind: (form.get("kind") as Account["kind"] | null) ?? account.kind,
              separate: Boolean(form.get("separate")),
            });
            if (change) onEdit(change);
            setEditing(false);
          }}
        >
          <Field label={t("imp.account.name")} wide>
            <input className={editInput} name="name" defaultValue={account.name} maxLength={80} autoFocus />
          </Field>
          <Field label={t("imp.account.type")}>
            <NativeSelect variant="bare" wrapperClassName="w-full" className={editSelect} name="type" defaultValue={account.type}>
              {TYPES.map((type) => (
                <option key={type} value={type}>
                  {t(`imp.type.${type}`)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          {hasBusiness && (
            <Field label={t("imp.account.kind")}>
              <NativeSelect variant="bare" wrapperClassName="w-full" className={editSelect} name="kind" defaultValue={account.kind}>
                {KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {t(`kind.${kind}`)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          )}
          {account.status === "matched" && (
            <label className="flex min-h-9 items-center gap-2 text-ui">
              <Checkbox name="separate" /> {t("imp.account.separate")}
            </label>
          )}
          <Button type="submit" variant="default">
            {t("imp.row.save")}
          </Button>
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
      <p className="text-xl font-semibold">
        {/* With duplicates still unanswered it is too early to say that nothing is new. */}
        {counts.included > 0 || questions.duplicates > 0
          ? t("imp.toAdd", { count: formatNumber(counts.included) })
          : t(counts.rows > 0 ? "imp.nothing" : "imp.empty")}
      </p>
      <p className={importSub}>
        {[
          period,
          skipped > 0 && t("imp.leftOut", { count: formatNumber(skipped) }),
          counts.uncategorized > 0 && t("imp.uncategorized", { count: formatNumber(counts.uncategorized) }),
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <ul className={importList}>
        {summary.accounts.map((account) => (
          <AccountRow key={account.id} account={account} summary={summary} onEdit={onEdit} />
        ))}
      </ul>
      <p className={`mt-1 ${importSub}`}>{t("imp.files", { files: summary.files.map(isolate).join(", ") })}</p>
    </>
  );
}
