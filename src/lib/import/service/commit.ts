/** The only writes to accounts and transactions: confirming a draft and undoing it. */
import { randomUUID } from "node:crypto";
import { requireSameOrigin } from "@/lib/auth/origin";
import { openUserDb, transaction, type Database } from "@/lib/db";
import { LIMITS } from "@/lib/dataset/edit";
import { createAccount, insertTransactions } from "@/lib/dataset/store";
import { createRules, listRules } from "@/lib/personal/store";
import { forgetUndo } from "@/lib/dataset/undo";
import { getRates } from "@/lib/dataset/rates";
import { removeDemo } from "@/lib/demo/load";
import { addLayouts, chronological, type AccountGroup } from "./accounts";
import { compute, type Computed, type ComputedRow, draftRuleConditions } from "./compute";
import { loadRecord, summarize } from "./drafts";
import type { StoredAccount } from "./stored";
import { forgetReading, rememberReading } from "./reading-questions";
import { ImportError, shortNumbers, type DraftData } from "./types";

interface Anchor {
  balance: number | null;
  date: string | null;
}

export interface ImportRecord {
  id: string;
  /** The assistant that made it; null: it was uploaded in the app. */
  client?: string | null;
  status: "confirmed" | "undone";
  confirmedAt: number;
  files: string[];
  accounts: string[];
  added: number;
  /** Rows left out: duplicates and those the user excluded. */
  skipped: number;
  accountsCreated: number;
  anchors: { accountId: string; before: Anchor; after: Anchor }[];
  /** The balance this statement states for each account it added rows to, whether or not it was used. */
  stated?: ({ accountId: string } & Anchor)[];
  /** Stored rows this statement also contained and left out: they outlive the import that added them. */
  repeated?: string[];
}

/** The record as the interface sees it. */
const summaryOf = (record: ImportRecord): ImportRecord => {
  const summary = { ...record };
  delete summary.repeated;
  return summary;
};

const same = (a: Anchor, b: Anchor): boolean => a.balance === b.balance && a.date === b.date;

/** The statement balance to remember: a newer statement moves it, an older one only adds history. */
const newAnchor = (groups: AccountGroup[], account: StoredAccount | undefined): Anchor | null => {
  const latest = groups.flatMap((group) => group.latest ?? []).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  if (latest) {
    if (account?.balanceDate && account.balance !== null && latest.date < account.balanceDate) return null;
    return { balance: latest.balance, date: latest.date };
  }
  if (account && account.balance !== null) return null;
  const first = groups.flatMap((group) => group.first ?? []).sort((a, b) => (a.date < b.date ? -1 : 1))[0];
  return first ? { balance: first.balance, date: first.date } : null;
};

const writeAccounts = (userId: string, importId: string, computed: Computed, data: DraftData, repeats: ComputedRow[]) => {
  const db = openUserDb(userId);
  const included = computed.rows.filter((row) => row.include === true);
  // A statement vouches for its balance also on the accounts where it only repeats known rows.
  const covered = [...included, ...repeats];
  const byTarget = new Map<string, AccountGroup[]>();
  for (const group of computed.accounts) {
    const merged = computed.accounts.find((item) => item.id === group.mergedInto);
    const target = (merged ?? group).accountId ?? (merged ?? group).id;
    byTarget.set(target, [...(byTarget.get(target) ?? []), group]);
  }

  const ids = new Map<string, string>();
  const names: string[] = [];
  const anchors: ImportRecord["anchors"] = [];
  const stated: NonNullable<ImportRecord["stated"]> = [];
  const state = (accountId: string, target: string, groups: AccountGroup[]) => {
    const anchor = newAnchor(groups, undefined);
    if (anchor && covered.some((row) => row.target === target)) stated.push({ accountId, ...anchor });
  };
  let created = 0;
  for (const [target, groups] of byTarget) {
    const group = groups[0];
    const account = computed.stored.accounts.find((item) => item.id === group.accountId);
    const hashes = [...new Set(groups.flatMap((item) => item.hashes))];
    if (account) {
      ids.set(target, account.id);
      names.push(group.name);
      const edit = data.accounts[group.id];
      if (edit?.name || edit?.type || edit?.kind) {
        db.prepare("UPDATE accounts SET name = ?, type = ?, kind = ? WHERE id = ?").run(group.name, group.type, group.kind, account.id);
      }
      // Remember how to recognise it next time.
      if (account.hashes.length === 0 && hashes.length > 0) {
        db.prepare("UPDATE accounts SET number_hash = ? WHERE id = ?").run(JSON.stringify(hashes), account.id);
      }
      if (hashes.length === 0) {
        db.prepare("UPDATE accounts SET source_key = ? WHERE id = ?").run(addLayouts(account.sourceKey, groups), account.id);
      }
      state(account.id, target, groups);
      let anchor = newAnchor(groups, account);
      // An export made earlier on the day of the known balance adds nothing to that day: it must not move it back.
      if (anchor && anchor.date === account.balanceDate && !included.some((row) => row.target === target && row.date === anchor!.date)) {
        anchor = null;
      }
      const before = { balance: account.balance, date: account.balanceDate };
      if (anchor && !same(anchor, before)) {
        db.prepare("UPDATE accounts SET balance = ?, balance_date = ? WHERE id = ?").run(anchor.balance, anchor.date, account.id);
        anchors.push({ accountId: account.id, before, after: anchor });
      }
      continue;
    }
    // Nothing to put into it: a new account without rows is not created.
    if (!included.some((row) => row.target === target)) continue;
    const anchor = newAnchor(groups, undefined);
    const id = createAccount(userId, {
      name: group.name,
      currency: group.currency,
      kind: group.kind,
      type: group.type,
      number: group.fullNumber ?? group.number,
      balance: anchor?.balance,
      balanceDate: anchor?.date,
      importId,
    });
    db.prepare("UPDATE accounts SET number_hash = ?, source_key = ? WHERE id = ?").run(
      hashes.length > 0 ? JSON.stringify(hashes) : null,
      // Not for numbered accounts: there the key is an unsalted hash that includes the number.
      group.fullNumber ? null : addLayouts(null, groups),
      id
    );
    ids.set(target, id);
    names.push(group.name);
    state(id, target, groups);
    created += 1;
  }
  return { ids, names, anchors, stated, created };
};

const writeRows = (
  userId: string,
  importId: string,
  computed: Computed,
  data: DraftData,
  accountIds: Map<string, string>
): number => {
  const db = openUserDb(userId);
  const included = computed.rows.filter((row) => row.include === true);
  const ids = new Map(included.map((row) => [row.id, randomUUID()]));
  const resolve = (id: string | undefined): string | null => (id === undefined ? null : ids.get(id) ?? id);

  // Order within a day follows the statement, whichever end it lists first.
  const bySource = new Map<string, ComputedRow[]>();
  for (const row of included) bySource.set(row.sourceId, [...(bySource.get(row.sourceId) ?? []), row]);
  const ordered = [...bySource.values()].flatMap((rows) => chronological(rows));

  insertTransactions(
    userId,
    ordered.map((row, seq) => ({
      id: ids.get(row.id)!,
      accountId: accountIds.get(row.target)!,
      date: row.date,
      seq,
      description: row.description,
      merchant: row.merchant === "—" ? "" : row.merchant,
      counterparty: row.counterparty ?? null,
      counterpartyAccount: row.counterpartyAccount ?? null,
      amount: row.amount,
      balanceAfter: row.balanceAfter ?? null,
      category: row.storedCategory,
      isInternal: row.storedCategory === "Internal Transfer",
      refundOf: resolve(row.refundOf),
      externalId: row.externalId ?? null,
      source: "import",
      importId,
      original: row.original,
      notTransfer: data.rows[row.id]?.internal === false,
    }))
  );

  const manual = db.prepare("UPDATE transactions SET manual_category = ? WHERE id = ?");
  const linked = db.prepare("UPDATE transactions SET transfer_of = ?, category_before_link = ? WHERE id = ?");
  for (const row of included) {
    if (row.manualCategory) manual.run(row.manualCategory, ids.get(row.id)!);
    if (row.internal && row.pairId) linked.run(resolve(row.pairId), row.unlinkedCategory, ids.get(row.id)!);
  }

  const internal = db.prepare(
    `UPDATE transactions SET category_before_link = COALESCE(category_before_link, category), category = 'Internal Transfer', is_internal = 1,
       transfer_of = ?, link_import_id = ?, not_transfer = 0
     WHERE id = ? AND (transfer_of IS NULL OR transfer_of NOT IN (SELECT id FROM transactions))`
  );
  const refund = db.prepare(
    "UPDATE transactions SET refund_of = ? WHERE id = ? AND (refund_of IS NULL OR refund_of NOT IN (SELECT id FROM transactions))"
  );
  for (const relink of computed.relinks) {
    if (relink.internal) internal.run(resolve(relink.partner), importId, relink.id);
    if (relink.refundOf && ids.has(relink.refundOf)) refund.run(ids.get(relink.refundOf)!, relink.id);
  }
  return included.length;
};

/** Refuses anything but the request of the confirm route itself. */
const assertUiRequest = (request: Request, draftId: string): void => {
  const fromRoute =
    request?.method === "POST" &&
    new URL(request.url).pathname.endsWith(`/api/import/drafts/${encodeURIComponent(draftId)}/confirm`) &&
    requireSameOrigin(request) === null;
  if (!fromRoute) throw new ImportError("forbidden");
};

/**
 * Writes the draft, all of it or nothing, and deletes the raw files. Confirming again returns the
 * first result. `userId` must be the session user of `request`, and `revision` the one of the summary
 * the user saw: a draft that has changed since is refused.
 */
export const confirmDraft = async (request: Request, userId: string, draftId: string, revision: string): Promise<ImportRecord> => {
  assertUiRequest(request, draftId);
  return commitDraft(userId, draftId, revision);
};

/**
 * The same without the person's click: the confirm route, and `finish_import` of a connection the
 * person gave full control, with no question left open.
 */
export const commitDraft = async (userId: string, draftId: string, revision: string): Promise<ImportRecord> => {
  const rates = await getRates();
  const db = openUserDb(userId);
  // Synchronous from the status check to the commit, so parallel confirms cannot both write.
  return transaction(db, () => {
    const record = loadRecord(userId, draftId);
    if (record.status === "confirmed") return summaryOf(JSON.parse(record.data) as ImportRecord);
    if (record.status !== "draft") throw new ImportError("not_a_draft", { draftId });

    const data = JSON.parse(record.data) as DraftData;
    const computed = compute(userId, data, rates);
    if (summarize(draftId, data, computed).revision !== revision) throw new ImportError("changed", { draftId });
    const questions = computed.accounts.filter((account) => account.status === "question").map((account) => account.id);
    const undecided = computed.rows.filter((row) => row.include === null).length;
    if (questions.length > 0 || undecided > 0 || computed.reading.some((question) => !question.answer)) {
      throw new ImportError("unresolved", { accounts: questions, duplicates: undecided });
    }

    if (computed.rows.some((row) => row.include === true)) removeDemo(userId);
    // Every page view works through all stored rows, so the total is bounded, not only one import.
    const incoming = computed.rows.filter((row) => row.include === true).length;
    if (computed.stored.rows.length + incoming > LIMITS.transactions) throw new ImportError("too_large");
    const known = new Set(computed.stored.rows.map((row) => row.id));
    const repeats = computed.rows.filter((row) => row.include === false && known.has(row.duplicateOf ?? ""));
    const { ids, names, anchors, stated, created } = writeAccounts(userId, draftId, computed, data, repeats);
    const added = writeRows(userId, draftId, computed, data, ids);

    for (const source of data.sources) {
      if (!source.code || !source.fingerprint) continue;
      db.prepare(
        `INSERT INTO recipes (id, fingerprint, name, code, created_at, last_used_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(fingerprint) DO UPDATE SET code = excluded.code, last_used_at = excluded.last_used_at`
      ).run(randomUUID(), source.fingerprint, source.name, source.code, Date.now(), Date.now());
      rememberReading(userId, data, source, draftId, computed.rows);
    }
    // Past the limit new rules are dropped, changed ones still saved.
    const taught = new Set(listRules(userId).map((rule) => JSON.stringify(rule.conditions)));
    for (const rule of data.rules) {
      const conditions = draftRuleConditions(rule.pattern);
      const key = JSON.stringify(conditions);
      if (!taught.has(key) && taught.size >= LIMITS.rules) continue;
      taught.add(key);
      createRules(userId, [{ conditions, actions: { category: rule.category } }]);
    }
    for (const source of data.sources) {
      if (source.uploadId) db.prepare("DELETE FROM uploads WHERE id = ?").run(source.uploadId);
    }

    const result: ImportRecord = {
      id: draftId,
      status: "confirmed",
      confirmedAt: Date.now(),
      files: [...new Set(data.sources.map((source) => shortNumbers(source.name)))],
      accounts: names,
      added,
      skipped: computed.rows.length - added,
      accountsCreated: created,
      anchors,
      stated,
      repeated: [...new Set(repeats.map((row) => row.duplicateOf!))],
    };
    // An earlier undo of a manual edit would put back balances and links from before this import.
    forgetUndo(userId);
    // The parsed files are not kept: only this summary.
    db.prepare("UPDATE import_drafts SET status = 'confirmed', data = ?, upload_ids = '[]', updated_at = ? WHERE id = ?").run(
      JSON.stringify(result),
      result.confirmedAt,
      draftId
    );
    return summaryOf(result);
  });
};

const records = (db: Database): ImportRecord[] =>
  (db.prepare("SELECT data, status, client FROM import_drafts WHERE status != 'draft' ORDER BY updated_at DESC, rowid DESC").all() as {
    data: string;
    status: ImportRecord["status"];
    client: string | null;
  }[]).map((row) => ({ ...(JSON.parse(row.data) as ImportRecord), status: row.status, client: row.client }));

export const listImports = (userId: string): ImportRecord[] => records(openUserDb(userId)).map(summaryOf);

/** Gives each row of an import that another confirmed statement also had to the oldest such import. */
const handOver = (db: Database, importId: string): void => {
  const own = new Set(
    (db.prepare("SELECT id FROM transactions WHERE import_id = ?").all(importId) as { id: string }[]).map((row) => row.id)
  );
  const heirs = new Map<string, string>();
  for (const other of records(db).reverse()) {
    if (other.id === importId || other.status !== "confirmed") continue;
    for (const id of other.repeated ?? []) if (own.has(id) && !heirs.has(id)) heirs.set(id, other.id);
  }
  if (heirs.size === 0) return;

  const move = db.prepare("UPDATE transactions SET import_id = ? WHERE id = ?");
  // Links this import made to older rows stay while the other side does.
  const relink = db.prepare("UPDATE transactions SET link_import_id = ? WHERE link_import_id = ? AND transfer_of = ?");
  for (const [id, heir] of heirs) {
    move.run(heir, id);
    relink.run(heir, importId, id);
  }
  db.prepare("UPDATE transactions SET link_import_id = ? WHERE link_import_id = ? AND transfer_of IS NULL").run(
    heirs.values().next().value!,
    importId
  );
};

/** Puts the balance back, or hands the earlier one on to a later import that replaced it. */
const restoreAnchors = (db: Database, record: ImportRecord): void => {
  const read = (accountId: string) =>
    db.prepare("SELECT balance, balance_date AS date FROM accounts WHERE id = ?").get(accountId) as Anchor | undefined;
  const write = (accountId: string, anchor: Anchor) =>
    db.prepare("UPDATE accounts SET balance = ?, balance_date = ? WHERE id = ?").run(anchor.balance, anchor.date, accountId);
  const others = records(db).filter((other) => other.id !== record.id && other.status === "confirmed");
  // The accounts whose balance is the one this statement states.
  const own = (record.stated ?? []).filter((item) => {
    const current = read(item.accountId);
    return current !== undefined && same(current, item);
  });

  for (const anchor of record.anchors) {
    const current = read(anchor.accountId);
    if (current && same(current, anchor.after)) {
      write(anchor.accountId, anchor.before);
      continue;
    }
    for (const later of others) {
      const link = later.anchors.find((item) => item.accountId === anchor.accountId && same(item.before, anchor.after));
      if (!link) continue;
      link.before = anchor.before;
      db.prepare("UPDATE import_drafts SET data = ? WHERE id = ?").run(JSON.stringify(later), later.id);
    }
  }

  // A statement that stays may be newer than what was just put back, as when the newest came first.
  for (const item of own) {
    const best = others
      .flatMap((other) => other.stated ?? [])
      .filter((other) => other.accountId === item.accountId)
      .sort((a, b) => ((a.date ?? "") < (b.date ?? "") ? 1 : -1))[0];
    const current = read(item.accountId);
    if (!current) continue;
    if (!best) {
      // An account an import created, kept for rows entered by hand: with every statement that stated
      // its balance undone, the balance is unknown again.
      const created = db.prepare("SELECT 1 FROM accounts WHERE id = ? AND import_id IS NOT NULL").get(item.accountId);
      const undone = [record, ...records(db).filter((other) => other.status === "undone")]
        .flatMap((other) => other.stated ?? [])
        .filter((other) => other.accountId === item.accountId);
      if (created && undone.some((other) => same(current, other))) write(item.accountId, { balance: null, date: null });
      continue;
    }
    if (same(current, item) || current.date === null || (best.date ?? "") >= current.date) write(item.accountId, best);
  }
};

/**
 * Removes this import's rows and the accounts it created if nothing else is in them, and undoes the
 * links it made to other rows. Rows that another confirmed statement also contained stay, as that
 * import's. Recipes and rules stay, but how this import said a file reads is forgotten. Undoing twice changes nothing.
 */
export const undoImport = (userId: string, importId: string): ImportRecord => {
  const db = openUserDb(userId);
  return transaction(db, () => {
    const row = loadRecord(userId, importId);
    if (row.status === "draft") throw new ImportError("not_found", { importId });
    const record = { ...(JSON.parse(row.data) as ImportRecord), status: row.status };
    if (record.status === "undone") return summaryOf(record);
    handOver(db, importId);

    const gone = "SELECT id FROM transactions WHERE import_id = ?";
    // Rows made internal by this import, or whose other side disappears with it.
    // Those the user has since marked as not a transfer only lose the link.
    db.prepare(
      `UPDATE transactions SET transfer_of = NULL, link_import_id = NULL, category_before_link = NULL
       WHERE not_transfer = 1 AND import_id IS NOT ? AND (link_import_id = ? OR transfer_of IN (${gone}))`
    ).run(importId, importId, importId);
    db.prepare(
      `UPDATE transactions SET category = category_before_link, is_internal = (category_before_link = 'Internal Transfer'),
         transfer_of = NULL, link_import_id = NULL, category_before_link = NULL
       WHERE category_before_link IS NOT NULL AND import_id IS NOT ? AND (link_import_id = ? OR transfer_of IN (${gone}))`
    ).run(importId, importId, importId);
    db.prepare(`UPDATE transactions SET refund_of = NULL WHERE refund_of IN (${gone})`).run(importId);
    db.prepare("DELETE FROM transactions WHERE import_id = ?").run(importId);
    forgetReading(userId, importId);
    restoreAnchors(db, record);
    db.prepare("UPDATE import_drafts SET status = 'undone' WHERE id = ?").run(importId);
    forgetUndo(userId);
    db.prepare(
      `DELETE FROM accounts WHERE import_id IN (SELECT id FROM import_drafts WHERE status = 'undone')
         AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.account_id = accounts.id)
         AND NOT EXISTS (SELECT 1 FROM planned_transactions p WHERE p.account_id = accounts.id)`
    ).run();
    return summaryOf({ ...record, status: "undone" as const });
  });
};
