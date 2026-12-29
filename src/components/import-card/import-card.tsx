/**
 * The import card: one question, then what will be added, then done. The same component runs in the
 * app's chat and, bundled, inside Claude or ChatGPT; `Bridge` is how it reaches the server in each.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CARD_STRINGS, fill, money, plural, shortDate, type CardStrings } from "@/lib/import/chat/strings";
import type { CardAction, CardRow, ImportCard as Card } from "@/lib/import/chat/types";
import type { Lang } from "@/lib/i18n/types";
import { CategoryFilter } from "./category-filter";
import { filterRows, isFiltered, KINDS, NO_FILTER, ofKind, selectionText, UNSORTED, type Kind, type RowFilter } from "./logic";

export interface Bridge {
  view(draftId: string): Promise<Card>;
  /** Rejects when the server could not be asked; `error: "signed_out"` for a guest. */
  act(action: CardAction): Promise<{ card: Card; error?: "changed" }>;
  /** Puts what is filtered into the model's context. Empty text clears it. */
  context?(text: string, data: Record<string, unknown>): void;
  openDashboard(): void;
  /** A confirm or a discard happened. */
  onFinished?(card: Card): void;
}

interface Props {
  draftId: string;
  lang: Lang;
  /**
   * The revision this card was made for. When the draft moves on by other means, the card says it was
   * replaced and offers nothing to press. Absent: always show the latest.
   */
  born?: string;
  /** Changes when the draft may have changed. */
  refresh?: unknown;
  bridge: Bridge;
}

const POLL_MS = 8000;
/** Rows drawn at once; search and filters reach the rest. */
const DRAWN = 200;

const BrandMark = () => (
  <span className="imp-brand">
    <span className="imp-logo" aria-hidden="true">
      {/* The app's own mark, drawn here: inside an assistant there are no icons to import. */}
      <svg width="10" height="10" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
        <path d="M3 14V9M9 14V4M15 14v-6" />
      </svg>
    </span>
    My Finance
  </span>
);

const Shell = ({ children }: { children: React.ReactNode }) => (
  <section className="imp-card">
    <BrandMark />
    {children}
  </section>
);

/** "1–27 груд." within one month, both dates in full otherwise. */
const periodText = (lang: Lang, from: string, to: string): string => {
  if (from === to) return shortDate(lang, from);
  if (from.slice(0, 7) !== to.slice(0, 7)) return `${shortDate(lang, from)} – ${shortDate(lang, to)}`;
  return `${Number(from.slice(8, 10))}–${shortDate(lang, to)}`;
};

export function ImportCard({ draftId, lang, born, refresh, bridge }: Props) {
  const [card, setCard] = useState<Card | null>(null);
  const [seen, setSeen] = useState(born);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<"failed" | "changedSince" | "signIn" | null>(null);
  const [listed, setListed] = useState(false);
  const [picking, setPicking] = useState(false);
  const [unreachable, setUnreachable] = useState(false);
  const [filter, setFilter] = useState<RowFilter>(NO_FILTER);
  const t = CARD_STRINGS[card?.lang ?? lang];
  const cardLang = card?.lang ?? lang;
  // Its own action is in flight: what a poll brings meanwhile is not news from elsewhere.
  const acting = useRef(false);

  const load = useCallback(
    () =>
      bridge.view(draftId).then(
        (next) => {
          if (acting.current) return;
          setCard(next);
          setUnreachable(false);
        },
        // Shown only while there is no card: a later read that fails leaves the card as it was.
        () => setUnreachable(true)
      ),
    [bridge, draftId]
  );

  useEffect(() => {
    void load();
  }, [load, refresh]);

  const revision = card && "revision" in card ? card.revision : null;
  const replaced = Boolean(seen && revision && revision !== seen);
  const open = Boolean(revision) && !replaced;

  useEffect(() => {
    if (!born || !open) return;
    const check = () => {
      if (document.visibilityState === "visible") void load();
    };
    const timer = setInterval(check, POLL_MS);
    window.addEventListener("focus", check);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", check);
    };
  }, [born, open, load]);

  const act = async (action: CardAction) => {
    acting.current = true;
    setBusy(true);
    setNotice(null);
    try {
      const outcome = await bridge.act(action);
      setCard(outcome.card);
      // The person's own press: this card stays the current one.
      if (born && "revision" in outcome.card) setSeen(outcome.card.revision);
      if (outcome.error) setNotice("changedSince");
      else if (outcome.card.state === "done" || outcome.card.state === "discarded" || outcome.card.state === "undone") bridge.onFinished?.(outcome.card);
    } catch (error) {
      setNotice(error instanceof Error && error.message === "signed_out" ? "signIn" : "failed");
    }
    acting.current = false;
    setBusy(false);
  };

  const rows = card?.state === "review" ? card.rows : null;
  const matching = useMemo(() => (rows ? filterRows(rows, filter) : []), [rows, filter]);

  // What is filtered goes to the model and to the server, so "these" in the chat has a meaning.
  // Starts as "nothing filtered": a card that was never filtered says nothing, so it cannot clear another's.
  const sent = useRef("|");
  useEffect(() => {
    if (!open || !rows) return;
    const active = listed && isFiltered(filter);
    const ids = active ? matching.map((row) => row.id) : [];
    const described = active ? selectionText(filter, matching) : { filter: "", text: "" };
    const key = `${described.filter}|${ids.join()}`;
    if (key === sent.current) return;
    const timer = setTimeout(() => {
      sent.current = key;
      bridge.context?.(described.text, active ? { draftId, revision, filter: described.filter, rowIds: ids.slice(0, 200) } : {});
      void bridge.act({ action: "selection", draftId, ids: ids.slice(0, 5000), filter: described.filter }).catch(() => null);
    }, 600);
    return () => clearTimeout(timer);
  }, [open, rows, matching, filter, listed, bridge, draftId, revision]);

  const message = notice && (
    <p className="imp-note imp-bad" role="alert">
      {t[notice]}
    </p>
  );

  if (!card) {
    return (
      <Shell>
        {unreachable ? (
          <>
            <p className="imp-note imp-bad" role="alert">{t.failed}</p>
            <button type="button" className="imp-option imp-center" onClick={() => void load()}>
              {t.retry}
            </button>
          </>
        ) : (
          <>
            <strong className="imp-title" role="status">{t.reading}</strong>
            <span className="imp-progress" aria-hidden="true"><span /></span>
          </>
        )}
      </Shell>
    );
  }
  if (replaced) {
    return (
      <section className="imp-card imp-collapsed">
        <span>{card.state === "review" ? `${card.counts.added} ${plural(cardLang, t.newOps, card.counts.added)}` : "My Finance"}</span>
        <span>{t.updatedBelow}</span>
      </section>
    );
  }
  if (card.state === "discarded" || card.state === "undone") {
    return (
      <Shell>
        <span className="imp-muted" role="status">{t[card.state]}</span>
      </Shell>
    );
  }
  if (card.state === "done") {
    return (
      <Shell>
        <div className="imp-done" role="status">
          <span className="imp-tick" aria-hidden="true">✓</span>
          <strong className="imp-title">{plural(cardLang, t.added, card.added)}</strong>
        </div>
        <button type="button" className="imp-primary" onClick={bridge.openDashboard}>{t.openDashboard}</button>
        <div className="imp-links">
          <button type="button" className="imp-link" disabled={busy} onClick={() => void act({ action: "undo", draftId })}>{t.undo}</button>
        </div>
        {message}
      </Shell>
    );
  }
  if (card.state === "question") {
    const { question } = card;
    const answer = (optionId: string) => void act({ action: "answer", draftId, questionId: question.id, optionId });
    return (
      <Shell>
        <strong className="imp-title">{question.title}</strong>
        <span className="imp-muted">{question.hint}</span>
        <div className="imp-options">
          {question.options.map((option) => (
            <button key={option.id} type="button" className="imp-option" disabled={busy} onClick={() => answer(option.id)}>
              {option.label}
            </button>
          ))}
        </div>
        {question.skippable && (
          <div className="imp-links">
            <button type="button" className="imp-link" disabled={busy} onClick={() => answer("skip")}>{t.skip}</button>
          </div>
        )}
        {message}
      </Shell>
    );
  }

  const { counts } = card;
  const facts = [
    counts.known ? plural(cardLang, t.known, counts.known) : "",
    counts.uncategorized ? fill(t.uncategorized, { count: counts.uncategorized }) : "",
  ].filter(Boolean);
  const period = card.from && periodText(cardLang, card.from, card.to!);
  const where = [card.accounts.join(", "), listed ? card.currency : period, counts.changed ? fill(t.changed, { count: counts.changed }) : ""];

  return (
    <Shell>
      {counts.added ? (
        <div className="imp-count">
          <strong>{counts.added}</strong>
          <span>{plural(cardLang, t.newOps, counts.added)}</span>
        </div>
      ) : (
        <strong className="imp-title">{t.nothingNew}</strong>
      )}
      <span className="imp-muted imp-facts">
        {where.filter(Boolean).join(" · ")}
        {!listed && facts.length > 0 && <><br />{facts.join(" · ")}</>}
      </span>
      {card.warnings.map((warning, index) => (
        <div key={index} className="imp-warning">
          <span>
            {warning.code === "unreadable_rows"
              ? fill(t.unread, { count: warning.count })
              : warning.code === "from_picture"
                ? t.fromPicture
                : fill(t.checkFile, { file: warning.file })}
          </span>
          {warning.details?.slice(0, 5).map((row, at) => (
            <small key={at}>{[row.page ? fill(t.page, { page: row.page }) : "", row.seen].filter(Boolean).join(" · ")}</small>
          ))}
        </div>
      ))}
      {card.rules.map((rule) => (
        <span key={rule.pattern} className="imp-muted">
          {fill(t.rule, rule)}
          {rule.past > 0 && ` · ${fill(t.rulePast, { count: rule.past })}`}
        </span>
      ))}
      {listed && (picking ? (
        <>
          <CategoryFilter
            tree={[...card.tree, { id: UNSORTED, name: t.noCategory, color: "#a1a1aa", categories: [{ id: UNSORTED, name: t.noCategory }] }]}
            value={filter.categories}
            onChange={(categories) => setFilter((current) => ({ ...current, categories }))}
            t={t}
          >
            <button type="button" className="imp-soft" onClick={() => setPicking(false)}>
              {plural(cardLang, t.show_results, matching.length)}
            </button>
          </CategoryFilter>
        </>
      ) : (
        <Operations card={card} lang={cardLang} t={t} filter={filter} setFilter={setFilter} matching={matching} onPick={() => setPicking(true)} />
      ))}
      {listed && <span className="imp-muted">{t.wrong}</span>}
      {counts.added > 0 && (
        <button type="button" className="imp-primary" disabled={busy} onClick={() => void act({ action: "confirm", draftId, revision: card.revision })}>
          {plural(cardLang, t.add, counts.added)}
        </button>
      )}
      <div className="imp-links">
        {counts.added > 0 && (
          <button
            type="button"
            className="imp-link"
            aria-expanded={listed}
            onClick={() => {
              setListed(!listed);
              setPicking(false);
            }}
          >
            {listed ? t.hide : t.show}
          </button>
        )}
        <button type="button" className="imp-link" disabled={busy} onClick={() => void act({ action: "discard", draftId })}>{t.cancel}</button>
      </div>
      {message}
    </Shell>
  );
}

function Operations({
  card,
  lang,
  t,
  filter,
  setFilter,
  matching,
  onPick,
}: {
  card: Extract<Card, { state: "review" }>;
  lang: Lang;
  t: CardStrings;
  filter: RowFilter;
  setFilter: React.Dispatch<React.SetStateAction<RowFilter>>;
  matching: CardRow[];
  onPick: () => void;
}) {
  const names = useMemo(
    () => new Map(card.tree.flatMap((group) => group.categories.map((category) => [category.id, category.name] as const))),
    [card.tree]
  );
  const labels: Record<Kind, string> = { all: t.all, expense: t.expenses, income: t.incomes, uncategorized: t.noCategory };
  const category = (id: string | null) => (id === null ? t.noCategory : id === "Internal Transfer" ? t.transfer : (names.get(id) ?? id));
  return (
    <>
      <input
        type="search"
        className="imp-search"
        value={filter.search}
        placeholder={t.search}
        aria-label={t.searchLabel}
        onChange={(event) => setFilter((current) => ({ ...current, search: event.target.value }))}
      />
      <div className="imp-chips">
        {KINDS.map((kind) => (
          <button key={kind} type="button" className="imp-chip" aria-pressed={filter.kind === kind} onClick={() => setFilter((current) => ({ ...current, kind }))}>
            {labels[kind]}
            <span>{card.rows.filter((row) => ofKind(row, kind)).length}</span>
          </button>
        ))}
        <button type="button" className="imp-chip" aria-pressed={filter.categories.mode === "only" || filter.categories.names.length > 0} onClick={onPick}>
          {t.category} ▾
        </button>
      </div>
      <ul className="imp-box" aria-label={t.listLabel}>
        {matching.slice(0, DRAWN).map((row) => (
          <li key={row.id} className="imp-row">
            <span>
              <strong>{row.name}</strong>
              <small>
                {shortDate(lang, row.date)} · {category(row.category)}
              </small>
            </span>
            <b className={row.amount > 0 && row.category !== "Internal Transfer" ? "imp-plus" : undefined}>
              {row.amount > 0 ? "+" : "−"}
              {money(lang, Math.abs(row.amount))}
              {card.currency ? "" : ` ${row.currency}`}
            </b>
          </li>
        ))}
        {matching.length === 0 && <li className="imp-muted imp-pad">{t.empty}</li>}
        {matching.length > DRAWN && <li className="imp-muted imp-pad">+{matching.length - DRAWN}</li>}
      </ul>
    </>
  );
}
