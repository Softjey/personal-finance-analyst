/** The questions of a draft, each answered in one click. */
import type { ReactNode, Ref } from "react";
import { Chips } from "@/components/bits";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { formatDate, formatMoney } from "@/lib/format";
import type { DraftEdit, DraftPage, DraftRef, DraftSummary } from "@/lib/import/service";
import { useI18n } from "@/lib/i18n-context";
import { isolate } from "./logic";
import { importHeading, importItem, importList, importSub } from "./styles";

/** Rows of one payee that have nothing to pair with get one question and one answer. */
const transferGroups = <T extends { id: string; merchantId: string; amount: number; internal: boolean; transferCandidates?: string[] }>(
  rows: T[]
): T[][] => {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = row.transferCandidates?.length ? row.id : `${row.merchantId}|${row.internal}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.values()];
};

const KNOWN_WARNINGS = new Set([
  "ambiguous_dates", "all_amounts_positive", "zero_amount", "skipped_rows",
  "from_picture", "unreadable_rows", "balance_mismatch", "totals_mismatch", "sign_error", "day_month_swapped", "implausible_date",
]);

export const hasAttention = (summary: DraftSummary): boolean =>
  summary.questions.accounts.length + summary.questions.duplicates + summary.questions.transfers > 0 ||
  summary.reading.length > 0 ||
  summary.warnings.length + summary.fileWarnings.length > 0;

const describe = (row: Pick<DraftRef, "date" | "amount" | "currency" | "description">): string =>
  `${formatDate(row.date)} · ${formatMoney(row.amount, row.currency)} · ${isolate(row.description)}`;

function Question({ children, answers }: { children: ReactNode; answers: ReactNode }) {
  return (
    <li className={`${importItem} flex flex-wrap items-center justify-between gap-2`}>
      <div className="min-w-0 flex-[1_1_240px] text-ui">{children}</div>
      {/* On a phone every answer is a full line. */}
      <div className="flex min-w-0 flex-wrap gap-1.5 max-[701px]:flex-[1_1_100%] max-[701px]:[&>button]:flex-[1_1_100%] max-[701px]:[&>button]:min-h-11!">{answers}</div>
    </li>
  );
}

const CURRENCIES = ["PLN", "EUR", "USD", "UAH", "GBP", "CHF", "CZK"];

/** The day of a numeric date read in the given order, when `date` was read in `current`; nothing if it has no such reading. */
const readIn = (date: string, current: string, order: string): string | undefined => {
  if (order === current) return date;
  const [year, month, day] = date.split("-");
  return Number(day) <= 12 && day !== month ? `${year}-${day}-${month}` : undefined;
};

/** What the files do not say: each guess with its answers, the one in use marked. */
function Reading({ summary, onEdit }: Pick<Props, "summary" | "onEdit">) {
  const { t, lang } = useI18n();
  const currencyName = new Intl.DisplayNames([lang], { type: "currency" });
  return (
    <>
      <h3 className={importHeading}>{t("imp.q.reading")}</h3>
      <ul className={importList}>
        {summary.reading.map((question) => {
          const { kind, example, suggested } = question;
          const options =
            kind === "currency"
              ? [...new Set([suggested, ...(question.found ?? []), ...(question.answer ? [question.answer] : []), ...CURRENCIES])]
              : kind === "date_order"
                ? ["dmy", "mdy"]
                : ["spending", "income", "as_read"];
          const chosen = question.answer;
          const label = (option: string) => {
            if (kind === "currency") return option;
            const name = t(`imp.q.reading.${option}`);
            // Seeing what one date becomes says more than the names of the two orders.
            const date = kind === "date_order" && example && readIn(example.date, chosen ?? question.read!, option);
            return date && example && (readIn(example.date, chosen ?? question.read!, "dmy") !== readIn(example.date, chosen ?? question.read!, "mdy"))
              ? `${name}: ${formatDate(date)}`
              : name;
          };
          return (
            <Question
              key={question.id}
              answers={
                <>
                  {options.map((option) => (
                    <Button
                      key={option}
                      variant={chosen === option ? "default" : "outline"}
                      aria-pressed={chosen === option}
                      onClick={() => onEdit({ type: "reading", id: question.id, answer: option })}
                    >
                      {label(option)}
                      {!chosen && suggested === option && ` (${t("imp.q.reading.suggested")})`}
                    </Button>
                  ))}
                  {kind === "currency" && (
                    <NativeSelect
                      // The longest currency name must not set the width of the question.
                      wrapperClassName="w-[13em] max-w-full max-[701px]:w-full"
                      className="min-h-9 max-[701px]:min-h-11 max-[701px]:text-base"
                      aria-label={t("imp.q.reading.other")}
                      value=""
                      onChange={(event) => onEdit({ type: "reading", id: question.id, answer: event.target.value })}
                    >
                      <option value="" disabled>
                        {t("imp.q.reading.other")}
                      </option>
                      {Intl.supportedValuesOf("currency")
                        .filter((code) => !options.includes(code))
                        .map((code) => (
                          <option key={code} value={code}>
                            {code} · {currencyName.of(code)}
                          </option>
                        ))}
                    </NativeSelect>
                  )}
                </>
              }
            >
              {t(`imp.q.reading.${question.reason}`, { file: isolate(question.files.join(", ")) })}
              {example && kind !== "date_order" && (
                <div className={importSub}>{`${formatDate(example.date)} · ${formatMoney(example.amount, example.currency)}`}</div>
              )}
              <div className={importSub}>{t(chosen ? "imp.q.reading.answered" : "imp.q.reading.pick")}</div>
            </Question>
          );
        })}
      </ul>
    </>
  );
}

interface Props {
  summary: DraftSummary;
  /** Rows with an open question. */
  open: DraftPage | null;
  onEdit: (...edits: DraftEdit[]) => void;
  onMore: () => void;
  headingRef: Ref<HTMLHeadingElement>;
}

export function Attention({ summary, open, onEdit, onMore, headingRef }: Props) {
  const { t } = useI18n();
  const questions = summary.accounts.filter((account) => account.status === "question");
  const rows = open?.rows ?? [];
  const duplicates = rows.filter((row) => row.include === null);
  const transfers = rows.filter((row) => row.include !== null && row.transferCandidates);
  // One request cannot return more than 500; answering makes room for the rest.
  const more = open !== null && open.total > rows.length && rows.length < 500;
  const refs = open?.refs ?? {};

  return (
    <Card className="border-warn-line" aria-labelledby="imp-attention-title">
      <h2 id="imp-attention-title" ref={headingRef} tabIndex={-1} className="mb-2 scroll-mt-4 text-title font-semibold">
        {t("imp.attention")}
      </h2>

      {summary.warnings.length + summary.fileWarnings.length > 0 && (
        <ul className="my-2 [&>li]:mb-1.5 [&>li]:rounded-[10px] [&>li]:bg-warn-soft [&>li]:px-3 [&>li]:py-2 [&>li]:text-ui">
          {summary.warnings.map((warning) => (
            <li key={warning}>
              {warning === "replaces_demo"
                ? t("imp.warn.demo")
                : warning.startsWith("incomplete:")
                  ? t("imp.warn.incomplete", { account: isolate(warning.slice("incomplete:".length)) })
                  : t("imp.warn.rate", { currency: warning.split(":")[1] })}
            </li>
          ))}
          {summary.fileWarnings.map((warning, index) => (
            <li key={index}>
              {t("imp.warn.file", {
                file: isolate(warning.file),
                message: t(`imp.warn.${KNOWN_WARNINGS.has(warning.code) ? warning.code : "other"}`, { count: warning.count }),
              })}
              {warning.details && (
                <ul className="mt-1 list-disc pl-5">
                  {warning.details.map((row, at) => (
                    <li key={at}>
                      {row.page ? `${t("imp.unread.page", { page: row.page })} · ` : ""}
                      {t(`imp.unread.${row.reason}`)}
                      {row.seen && `: ${isolate(row.seen)}`}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}

      {summary.reading.length > 0 && <Reading summary={summary} onEdit={onEdit} />}

      {questions.length > 0 && (
        <>
          <h3 className={importHeading}>{t("imp.attention.accounts")}</h3>
          <ul className={importList}>
            {questions.map((account) => {
              const { suggested } = account;
              const other =
                suggested && "draftAccountId" in suggested
                  ? summary.accounts.find((item) => item.id === suggested.draftAccountId)
                  : undefined;
              const name = isolate([account.name, account.number].filter(Boolean).join(" "));
              return (
                <Question
                  key={account.id}
                  answers={
                    <>
                      {other && (
                        <Button
                          
                          onClick={() => onEdit({ type: "account", id: account.id, target: { draftAccountId: other.id } })}
                        >
                          {`${t("imp.q.sameFile", { name: isolate(other.name) })} (${t("imp.q.reading.suggested")})`}
                        </Button>
                      )}
                      {account.candidates.map((candidate) => (
                        <Button
                          key={candidate.accountId}
                          onClick={() => onEdit({ type: "account", id: account.id, target: { accountId: candidate.accountId } })}
                        >
                          {t("imp.q.same", { name: isolate(candidate.name), number: candidate.number })}
                          {suggested && "accountId" in suggested && suggested.accountId === candidate.accountId && ` (${t("imp.q.reading.suggested")})`}
                        </Button>
                      ))}
                      <Button onClick={() => onEdit({ type: "account", id: account.id, target: "new" })}>
                        {t("imp.q.newAccount")}
                      </Button>
                    </>
                  }
                >
                  {account.overlap
                    ? t("imp.q.twice", { name, count: account.overlap })
                    : t("imp.q.account", { name })}
                </Question>
              );
            })}
          </ul>
        </>
      )}

      {summary.questions.duplicates > 0 && (
        <>
          <div className="flex flex-wrap items-end justify-between gap-2">
            <h3 className={importHeading}>{t("imp.q.duplicates", { count: summary.questions.duplicates })}</h3>
            {summary.questions.duplicates > 1 && (
              <Chips>
                <Button onClick={() => onEdit({ type: "duplicates", include: false })}>
                  {t("imp.q.skipAll")}
                </Button>
                <Button onClick={() => onEdit({ type: "duplicates", include: true })}>
                  {t("imp.q.addAll")}
                </Button>
              </Chips>
            )}
          </div>
          <p className={importSub}>{t("imp.q.duplicates.hint")}</p>
          <ul className={importList}>
            {duplicates.map((row) => {
              const other = refs[open?.duplicateOf[row.id] ?? ""];
              return (
                <Question
                  key={row.id}
                  answers={
                    <>
                      <Button variant="default" onClick={() => onEdit({ type: "row", id: row.id, include: false })}>
                        {t("imp.q.skip")}
                      </Button>
                      <Button onClick={() => onEdit({ type: "row", id: row.id, include: true })}>
                        {t("imp.q.keep")}
                      </Button>
                    </>
                  }
                >
                  <div>{describe(row)}</div>
                  {other && (
                    <div className={importSub}>
                      {t(other.stored ? "imp.q.match.stored" : "imp.q.match.file")} {describe(other)}
                    </div>
                  )}
                </Question>
              );
            })}
          </ul>
        </>
      )}

      {summary.questions.transfers > 0 && (
        <>
          <h3 className={importHeading}>{t("imp.q.transfers", { count: summary.questions.transfers })}</h3>
          <p className={importSub}>{t("imp.q.transfers.hint")}</p>
          <ul className={importList}>
            {transferGroups(transfers).map((group) => {
              const [row] = group;
              const candidates = row.transferCandidates ?? [];
              const answer = (internal: boolean) => onEdit(...group.map((item) => ({ type: "row" as const, id: item.id, internal })));
              return (
                <Question
                  key={row.id}
                  answers={
                    <>
                      {candidates.slice(0, 4).map((id, index) =>
                        refs[id] ? (
                          <Button
                            key={id}
                            variant={index === 0 ? "default" : "outline"}
                            onClick={() => onEdit({ type: "row", id: row.id, internal: true, pairWith: id })}
                          >
                            {t("imp.q.pairWith", { other: [isolate(refs[id].account), describe(refs[id])].join(" · ") })}
                          </Button>
                        ) : null
                      )}
                      {/* Without a pair to pick, or with more than fit, "mine" can still be said. */}
                      {(row.internal || candidates.length === 0 || candidates.length > 4) && (
                        <Button variant={candidates.length === 0 ? "default" : "outline"} onClick={() => answer(true)}>
                          {t("imp.q.ownTransfer")}
                        </Button>
                      )}
                      <Button onClick={() => answer(false)}>
                        {t("imp.q.notTransfer")}
                      </Button>
                    </>
                  }
                >
                  <div>{describe(row)}</div>
                  {group.length > 1 && <div className={importSub}>{t("imp.q.alike", { count: group.length })}</div>}
                </Question>
              );
            })}
          </ul>
        </>
      )}

      {more && (
        <Button onClick={onMore}>
          {t("imp.q.more")}
        </Button>
      )}
    </Card>
  );
}
