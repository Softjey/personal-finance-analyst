"use client";

/**
 * The review of an import draft: what will be added, what needs an answer, and every row. Confirming
 * here is the only way an import is saved.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DraftEdit, DraftPage, DraftSummary, ImportRecord } from "@/lib/import/service";
import { formatNumber } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import { call, draftUrl, fetchPage, readReview, type Query } from "./api";
import { Attention, hasAttention } from "./attention";
import { isolate } from "./logic";
import { MerchantSorter } from "./merchant-sorter";
import { PAGE_SIZE, Rows } from "./rows";
import { Totals } from "./summary";

type Ending = { kind: "done"; record: ImportRecord } | { kind: "undone" | "discarded" | "gone" | "signed_out" };
type Saving = "no" | "saving" | "reconnecting" | "offline";

const endingOf = (record: ImportRecord): Ending =>
  record.status === "confirmed" ? { kind: "done", record } : { kind: "undone" };

// Outside React: saving the first import remounts the dashboard, and the result must still be shown.
const finished = new Map<string, ImportRecord>();
/** How many rows of a finished import still have no category. */
const unsorted = new Map<string, number>();

const RETRY_DELAYS_MS = [1000, 3000, 6000];
const ATTENTION_STEP = 20;
/** The most rows one request returns. */
const ATTENTION_MAX = 500;

export interface ImportReviewProps {
  draftId: string;
  /** Called when the user closes the final message (saved, discarded or gone). */
  onDone?: () => void;
}

export function ImportReview({ draftId, onDone }: ImportReviewProps) {
  // A different draft starts from scratch.
  return <Review key={draftId} draftId={draftId} onDone={onDone} />;
}

function Review({ draftId, onDone }: ImportReviewProps) {
  const { t } = useI18n();
  const router = useRouter();
  const [summary, setSummary] = useState<DraftSummary | null>(null);
  const [page, setPage] = useState<DraftPage | null>(null);
  const [open, setOpen] = useState<DraftPage | null>(null);
  const [query, setQuery] = useState<Query>({ filter: "all", account: "", search: "", offset: 0, limit: PAGE_SIZE });
  const [openLimit, setOpenLimit] = useState(ATTENTION_STEP);
  const [ending, setEnding] = useState<Ending | null>(() => {
    const record = finished.get(draftId);
    return record ? { kind: "done", record } : null;
  });
  const [loadFailed, setLoadFailed] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [saving, setSaving] = useState<Saving>("no");
  const [discarding, setDiscarding] = useState(false);
  // The draft was no longer what the screen showed when the user confirmed it.
  const [changed, setChanged] = useState(false);
  const [pending, setPending] = useState(0);
  // Bumped after a change, to read the draft again.
  const [version, setVersion] = useState(0);
  const opened = useRef(false);
  const shown = useRef<DraftSummary | null>(null);
  useEffect(() => {
    shown.current = summary;
  }, [summary]);
  const edits = useRef<Promise<void>>(Promise.resolve());
  const confirming = useRef(false);
  const removing = useRef(false);
  const discardButton = useRef<HTMLButtonElement>(null);
  const attentionHeading = useRef<HTMLHeadingElement>(null);
  const endingHeading = useRef<HTMLHeadingElement>(null);

  /** Why a draft that cannot be read or saved is gone. */
  const findEnding = useCallback(async () => {
    const reply = await call<{ imports: ImportRecord[] }>("GET", "/api/import/imports");
    if (!reply.data) return setLoadFailed(true);
    const record = reply.data.imports.find((item) => item.id === draftId);
    if (!record) return setEnding({ kind: "gone" });
    setEnding(endingOf(record));
  }, [draftId]);

  const finishedAlready = ending !== null;

  useEffect(() => {
    // A remembered result is still checked: it may have been undone since.
    if (finishedAlready && !finished.has(draftId)) return;
    let stale = false;
    void (async () => {
      const first = await readReview(draftId, query, { first: !opened.current, saved: finishedAlready });
      if (stale || !first) return;
      if ("ended" in first) return setEnding(endingOf(first.ended));
      const { reply } = first;
      opened.current = Boolean(reply.data);
      if (reply.data) {
        const next = reply.data;
        // The last row of the last page may have left the filter.
        if (next.rows.length === 0 && next.total > 0) {
          setQuery((current) => ({ ...current, offset: Math.floor((next.total - 1) / PAGE_SIZE) * PAGE_SIZE }));
          return;
        }
        setSummary(next.summary);
        setPage(next);
        setLoadFailed(false);
        if (next.summary.questions.duplicates + next.summary.questions.transfers === 0) return setOpen(null);
        let questions = await fetchPage(draftId, { filter: "attention", limit: openLimit });
        // Unclear transfers must not push the duplicates, which block saving, out of the list.
        if (next.summary.questions.duplicates > 0 && !questions.data?.rows.some((row) => row.include === null)) {
          questions = await fetchPage(draftId, { filter: "attention", limit: ATTENTION_MAX });
        }
        if (!stale && questions.data) setOpen(questions.data);
      } else if (reply.status === 401) {
        setEnding({ kind: "signed_out" });
      } else if (reply.status === 404 || reply.error === "not_a_draft") {
        await findEnding();
      } else {
        setLoadFailed(true);
      }
    })();
    return () => {
      stale = true;
    };
  }, [draftId, query, openLimit, version, finishedAlready, findEnding]);

  useEffect(() => {
    if (finishedAlready) endingHeading.current?.focus({ preventScroll: true });
  }, [finishedAlready]);

  const changeQuery = useCallback((change: Partial<Query>) => setQuery((current) => ({ ...current, ...change })), []);

  /** Changes are sent one after another, so their answers cannot overtake each other. */
  const edit = useCallback(
    (...changes: DraftEdit[]) => {
      setPending((count) => count + 1);
      setChanged(false);
      edits.current = edits.current.then(async () => {
        const reply = await call<DraftSummary>("PATCH", draftUrl(draftId), { edits: changes });
        setSaveFailed(!reply.data);
        if (reply.data) setSummary(reply.data);
        setPending((count) => count - 1);
        setVersion((current) => current + 1);
        // The answered question is gone together with the button that had the focus.
        requestAnimationFrame(() => {
          if (document.activeElement === document.body) attentionHeading.current?.focus({ preventScroll: true });
        });
      });
    },
    [draftId]
  );

  const confirm = async () => {
    if (confirming.current) return;
    confirming.current = true;
    setSaving("saving");
    setChanged(false);
    await edits.current;
    // What is on the screen, not what an edit has since returned: that is what the user agreed to.
    const revision = shown.current?.revision;
    for (let attempt = 0; ; attempt += 1) {
      const reply = await call<ImportRecord>("POST", `${draftUrl(draftId)}/confirm`, { revision });
      if (reply.data) {
        finished.set(draftId, reply.data);
        unsorted.set(draftId, shown.current?.counts.uncategorized ?? 0);
        setEnding({ kind: "done", record: reply.data });
        router.refresh();
        break;
      }
      // Confirming twice returns the first result, so trying again is safe.
      if (reply.status === 0 || reply.status >= 500) {
        if (attempt < RETRY_DELAYS_MS.length) {
          setSaving("reconnecting");
          await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
          continue;
        }
        setSaving("offline");
        confirming.current = false;
        return;
      }
      if (reply.status === 401) setEnding({ kind: "signed_out" });
      else if (reply.status === 404 || reply.error === "not_a_draft") await findEnding();
      else {
        // Changed in another tab or by the assistant: show the new numbers before anything is saved.
        setChanged(reply.error === "changed");
        setSaveFailed(reply.error !== "unresolved" && reply.error !== "changed");
        setVersion((current) => current + 1);
      }
      break;
    }
    setSaving("no");
    confirming.current = false;
  };

  const discard = async () => {
    // A second click would find the draft gone and report that instead of "discarded".
    if (removing.current) return;
    removing.current = true;
    await edits.current;
    const reply = await call("DELETE", draftUrl(draftId));
    if (reply.data) setEnding({ kind: "discarded" });
    else if (reply.status === 401) setEnding({ kind: "signed_out" });
    else if (reply.status === 404 || reply.error === "not_a_draft") await findEnding();
    else setSaveFailed(true);
    removing.current = false;
  };

  if (ending) {
    return (
      <section className="card imp-review imp-ending" aria-live="polite">
        <h2 ref={endingHeading} tabIndex={-1}>
          {ending.kind === "done" ? t("imp.done.title") : t(`imp.${ending.kind}`)}
        </h2>
        {ending.kind === "done" && (
          <>
            <p>{t("imp.done.added", { count: formatNumber(ending.record.added) })}</p>
            {(unsorted.get(draftId) ?? 0) > 0 && (
              <p>
                {t("imp.done.unsorted", { count: formatNumber(unsorted.get(draftId)!) })} <Link href="/transactions">{t("imp.done.sort")}</Link>
              </p>
            )}
            <p className="sub">
              {[
                ending.record.accounts.map(isolate).join(", "),
                ending.record.accountsCreated > 0 && t("imp.done.accounts", { count: ending.record.accountsCreated }),
                ending.record.skipped > 0 && t("imp.done.skipped", { count: ending.record.skipped }),
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </>
        )}
        <div className="chips">
          {ending.kind === "done" && (
            <>
              <Link href="/" className="btn primary">
                {t("imp.done.overview")}
              </Link>
              <Link href="/transactions" className="btn">
                {t("imp.done.transactions")}
              </Link>
            </>
          )}
          {ending.kind === "signed_out" && (
            <Link href="/sign-in?next=/chat" className="btn primary">
              {t("auth.signIn")}
            </Link>
          )}
          {onDone && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                finished.delete(draftId);
                onDone();
              }}
            >
              {t("imp.close")}
            </button>
          )}
        </div>
      </section>
    );
  }

  if (!summary) {
    return (
      <section className="card imp-review imp-ending" aria-live="polite">
        <p>{t(loadFailed ? "imp.loadFailed" : "imp.loading")}</p>
        {loadFailed && (
          <div className="chips">
            <button
              type="button"
              className="btn"
              onClick={() => {
                setLoadFailed(false);
                setVersion((current) => current + 1);
              }}
            >
              {t("imp.retry")}
            </button>
          </div>
        )}
      </section>
    );
  }

  const blocking = summary.questions.accounts.length + summary.questions.duplicates + summary.questions.reading;
  const busy = saving === "saving" || saving === "reconnecting";

  return (
    <div className="imp-review">
      <section className="card" aria-labelledby="imp-title">
        <h2 id="imp-title">{t("imp.title")}</h2>
        <Totals summary={summary} onEdit={edit} />

        {loadFailed && (
          <p className="negative" role="alert">
            {t("imp.loadFailed.stale")}{" "}
            <button type="button" className="btn" onClick={() => setVersion((current) => current + 1)}>
              {t("imp.retry")}
            </button>
          </p>
        )}

        {blocking > 0 && (
          <p className="imp-blocked">
            {t("imp.blocked", { count: blocking })}{" "}
            <button
              type="button"
              className="btn"
              onClick={() => {
                attentionHeading.current?.focus({ preventScroll: true });
                attentionHeading.current?.scrollIntoView({ behavior: "smooth", block: "start" });
              }}
            >
              {t("imp.blocked.go")}
            </button>
          </p>
        )}
      </section>

      {/* Nothing may change while the draft is being saved. */}
      {hasAttention(summary) && (
        <fieldset className="imp-body" disabled={busy}>
          <Attention
            summary={summary}
            open={open}
            onEdit={edit}
            onMore={() => setOpenLimit((limit) => Math.min(ATTENTION_MAX, limit + ATTENTION_STEP))}
            headingRef={attentionHeading}
          />
        </fieldset>
      )}

      {summary.payees.length > 0 && (
        <fieldset className="imp-body" disabled={busy}>
          <section className="card" aria-labelledby="imp-payees-title">
            <h2 id="imp-payees-title">{t("imp.payees", { count: formatNumber(summary.payees.length) })}</h2>
            <p className="sub">{t("imp.payees.hint")}</p>
            <MerchantSorter
              items={summary.payees}
              onPick={(payee, category) => edit({ type: "merchant", merchant: payee.key, category, rule: true })}
            />
          </section>
        </fieldset>
      )}

      <section className="card imp-save">
        <div className="imp-actions">
          {summary.counts.rows > 0 && (
            <button
              type="button"
              className="btn primary imp-confirm"
              disabled={busy || pending > 0 || !summary.canConfirm}
              onClick={() => void confirm()}
            >
              {busy
                ? t("imp.saving")
                : saving === "offline"
                  ? t("imp.retry")
                  : summary.counts.included > 0 || blocking > 0
                    ? t("imp.confirm", { count: formatNumber(summary.counts.included) })
                    : t("imp.confirmNothing")}
            </button>
          )}
          {!discarding && (
            <button ref={discardButton} type="button" className="btn" disabled={busy} onClick={() => setDiscarding(true)}>
              {t("imp.discard")}
            </button>
          )}
        </div>
        {busy && <progress className="imp-progress" aria-label={t("imp.saving")} />}
        <p className={saving === "offline" || blocking > 0 ? "negative" : "sub"} role="status">
          {saving === "reconnecting"
            ? t("imp.reconnecting")
            : saving === "offline"
              ? t("imp.offline")
              : blocking > 0
                ? t("imp.blocked", { count: blocking })
                : t("imp.nothingSavedYet")}
        </p>
        {changed && (
          <p className="negative" role="alert">
            {t("imp.changed")}
          </p>
        )}
        {saveFailed && (
          <p className="negative" role="alert">
            {t("imp.saveFailed")}
          </p>
        )}
        {discarding && (
          <div className="edit-form danger" role="alert">
            <strong>{t("imp.discard.ask")}</strong>
            <div className="chips">
              <button type="button" className="btn danger" disabled={busy} onClick={() => void discard()}>
                {t("imp.discard.yes")}
              </button>
              {/* Focus lands on the harmless choice, and goes back where it came from. */}
              <button
                type="button"
                className="btn"
                autoFocus
                onClick={() => {
                  setDiscarding(false);
                  requestAnimationFrame(() => discardButton.current?.focus());
                }}
              >
                {t("imp.discard.no")}
              </button>
            </div>
          </div>
        )}
      </section>

      {summary.counts.rows > 0 && (
        <details className="imp-all">
          <summary className="btn">{t("imp.rows.all", { count: formatNumber(summary.counts.rows) })}</summary>
          <fieldset className="imp-body" disabled={busy}>
            <Rows summary={summary} page={page} query={query} onQuery={changeQuery} onEdit={edit} />
          </fieldset>
        </details>
      )}
    </div>
  );
}
