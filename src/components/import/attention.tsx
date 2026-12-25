/** The questions of a draft, each answered in one click. */
import type { ReactNode, Ref } from "react";
import { formatDate, formatMoney } from "@/lib/format";
import type { DraftEdit, DraftPage, DraftRef, DraftSummary } from "@/lib/import/service";
import { useI18n } from "@/lib/i18n-context";
import { isolate } from "./logic";

const KNOWN_WARNINGS = new Set(["ambiguous_dates", "all_amounts_positive", "zero_amount", "skipped_rows"]);

export const hasAttention = (summary: DraftSummary): boolean =>
  summary.questions.accounts.length + summary.questions.duplicates + summary.questions.transfers > 0 ||
  summary.warnings.length + summary.fileWarnings.length > 0;

const describe = (row: Pick<DraftRef, "date" | "amount" | "currency" | "description">): string =>
  `${formatDate(row.date)} · ${formatMoney(row.amount, row.currency)} · ${isolate(row.description)}`;

function Question({ children, answers }: { children: ReactNode; answers: ReactNode }) {
  return (
    <li className="imp-question">
      <div className="imp-question-text">{children}</div>
      <div className="imp-answers">{answers}</div>
    </li>
  );
}

interface Props {
  summary: DraftSummary;
  /** Rows with an open question. */
  open: DraftPage | null;
  onEdit: (edit: DraftEdit) => void;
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
    <section className="card imp-attention" aria-labelledby="imp-attention-title">
      <h2 id="imp-attention-title" ref={headingRef} tabIndex={-1}>
        {t("imp.attention")}
      </h2>

      {summary.warnings.length + summary.fileWarnings.length > 0 && (
        <ul className="imp-warnings">
          {summary.warnings.map((warning) => (
            <li key={warning}>
              {warning === "replaces_demo" ? t("imp.warn.demo") : t("imp.warn.rate", { currency: warning.split(":")[1] })}
            </li>
          ))}
          {summary.fileWarnings.map((warning, index) => (
            <li key={index}>
              {t("imp.warn.file", {
                file: isolate(warning.file),
                message: t(`imp.warn.${KNOWN_WARNINGS.has(warning.code) ? warning.code : "other"}`, { count: warning.count }),
              })}
            </li>
          ))}
        </ul>
      )}

      {questions.length > 0 && (
        <>
          <h3>{t("imp.attention.accounts")}</h3>
          <ul className="imp-list">
            {questions.map((account) => (
              <Question
                key={account.id}
                answers={
                  <>
                    {account.candidates.map((candidate) => (
                      <button
                        key={candidate.accountId}
                        type="button"
                        className="btn"
                        onClick={() => onEdit({ type: "account", id: account.id, target: { accountId: candidate.accountId } })}
                      >
                        {t("imp.q.same", { name: isolate(candidate.name), number: candidate.number })}
                      </button>
                    ))}
                    <button type="button" className="btn" onClick={() => onEdit({ type: "account", id: account.id, target: "new" })}>
                      {t("imp.q.newAccount")}
                    </button>
                  </>
                }
              >
                {t("imp.q.account", { name: isolate([account.name, account.number].filter(Boolean).join(" ")) })}
              </Question>
            ))}
          </ul>
        </>
      )}

      {summary.questions.duplicates > 0 && (
        <>
          <div className="imp-subhead">
            <h3>{t("imp.q.duplicates", { count: summary.questions.duplicates })}</h3>
            {summary.questions.duplicates > 1 && (
              <div className="chips">
                <button type="button" className="btn" onClick={() => onEdit({ type: "duplicates", include: false })}>
                  {t("imp.q.skipAll")}
                </button>
                <button type="button" className="btn" onClick={() => onEdit({ type: "duplicates", include: true })}>
                  {t("imp.q.addAll")}
                </button>
              </div>
            )}
          </div>
          <p className="sub">{t("imp.q.duplicates.hint")}</p>
          <ul className="imp-list">
            {duplicates.map((row) => {
              const other = refs[open?.duplicateOf[row.id] ?? ""];
              return (
                <Question
                  key={row.id}
                  answers={
                    <>
                      <button type="button" className="btn" onClick={() => onEdit({ type: "row", id: row.id, include: false })}>
                        {t("imp.q.skip")}
                      </button>
                      <button type="button" className="btn" onClick={() => onEdit({ type: "row", id: row.id, include: true })}>
                        {t("imp.q.keep")}
                      </button>
                    </>
                  }
                >
                  <div>{describe(row)}</div>
                  {other && (
                    <div className="sub">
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
          <h3>{t("imp.q.transfers", { count: summary.questions.transfers })}</h3>
          <p className="sub">{t("imp.q.transfers.hint")}</p>
          <ul className="imp-list">
            {transfers.map((row) => (
              <Question
                key={row.id}
                answers={
                  <>
                    {(row.transferCandidates ?? []).slice(0, 4).map((id) =>
                      refs[id] ? (
                        <button
                          key={id}
                          type="button"
                          className="btn"
                          onClick={() => onEdit({ type: "row", id: row.id, internal: true, pairWith: id })}
                        >
                          {t("imp.q.pairWith", { other: [isolate(refs[id].account), describe(refs[id])].join(" · ") })}
                        </button>
                      ) : null
                    )}
                    {/* Without a pair to pick, or with more than fit, "mine" can still be said. */}
                    {(row.internal || !row.transferCandidates?.length || row.transferCandidates.length > 4) && (
                      <button type="button" className="btn" onClick={() => onEdit({ type: "row", id: row.id, internal: true })}>
                        {t("imp.q.ownTransfer")}
                      </button>
                    )}
                    <button type="button" className="btn" onClick={() => onEdit({ type: "row", id: row.id, internal: false })}>
                      {t("imp.q.notTransfer")}
                    </button>
                  </>
                }
              >
                {describe(row)}
              </Question>
            ))}
          </ul>
        </>
      )}

      {more && (
        <button type="button" className="btn" onClick={onMore}>
          {t("imp.q.more")}
        </button>
      )}
    </section>
  );
}
