/** Chats in the user's own database. */
import { randomUUID } from "node:crypto";
import type { UIMessage } from "ai";
import { openUserDb, transaction } from "@/lib/db";
import type { StoredMessage } from "./history";

export interface ChatInfo {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
}

const COLUMNS = "id, title, created_at AS createdAt, updated_at AS updatedAt";

export const findChat = (userId: string, chatId: string): ChatInfo | null => {
  const row = openUserDb(userId).prepare(`SELECT ${COLUMNS} FROM chats WHERE id = ?`).get(chatId) as ChatInfo | undefined;
  return row ? { ...row } : null;
};

export const listChats = (userId: string): ChatInfo[] =>
  (openUserDb(userId).prepare(`SELECT ${COLUMNS} FROM chats ORDER BY updated_at DESC, rowid DESC`).all() as unknown as ChatInfo[]).map(
    (row) => ({ ...row })
  );

export const loadMessages = (userId: string, chatId: string): (StoredMessage & { rowId: string })[] =>
  (
    openUserDb(userId)
      .prepare("SELECT id, content FROM messages WHERE chat_id = ? ORDER BY created_at, rowid")
      .all(chatId) as { id: string; content: string }[]
  ).map((row) => ({ ...(JSON.parse(row.content) as StoredMessage), rowId: row.id }));

export const readChat = (userId: string, chatId: string): { id: string; title: string; messages: UIMessage[] } | null => {
  const chat = findChat(userId, chatId);
  return chat && { id: chat.id, title: chat.title, messages: loadMessages(userId, chatId).map((message) => message.ui) };
};

export const deleteChat = (userId: string, chatId: string): boolean => {
  const db = openUserDb(userId);
  return transaction(db, () => {
    const deleted = db.prepare("DELETE FROM chats WHERE id = ?").run(chatId).changes > 0;
    if (deleted) db.prepare("INSERT OR IGNORE INTO deleted_chats (id) VALUES (?)").run(chatId);
    return deleted;
  });
};

export const isDeletedChat = (userId: string, chatId: string): boolean =>
  openUserDb(userId).prepare("SELECT 1 FROM deleted_chats WHERE id = ?").get(chatId) !== undefined;

/** What one user's chats may occupy; the oldest chats make room for new messages. */
export const CHAT_STORAGE = { chats: 100, chars: 50_000_000 };

const prune = (userId: string, keep: string): void => {
  const db = openUserDb(userId);
  const rows = db
    .prepare(
      "SELECT chats.id AS id, COALESCE(SUM(length(messages.content)), 0) AS size FROM chats " +
        "LEFT JOIN messages ON messages.chat_id = chats.id GROUP BY chats.id " +
        "ORDER BY chats.id = ? DESC, chats.updated_at DESC, chats.rowid DESC"
    )
    .all(keep) as { id: string; size: number }[];
  const remove = db.prepare("DELETE FROM chats WHERE id = ?");
  let size = 0;
  rows.forEach((row, index) => {
    size += row.size;
    if (index > 0 && (index >= CHAT_STORAGE.chats || size > CHAT_STORAGE.chars)) remove.run(row.id);
  });
};

/** Creates the chat on its first message. `replaced` are rows that this message takes the place of. */
export const addUserMessage = (
  userId: string,
  chatId: string,
  { title, message, replaced, now }: { title: string; message: StoredMessage; replaced: string[]; now: number }
): void => {
  const db = openUserDb(userId);
  transaction(db, () => {
    db.prepare(
      "INSERT INTO chats (id, title, created_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at"
    ).run(chatId, title, now, now);
    const remove = db.prepare("DELETE FROM messages WHERE id = ?");
    for (const id of replaced) remove.run(id);
    insert(userId, chatId, message, now);
    prune(userId, chatId);
  });
};

const insert = (userId: string, chatId: string, message: StoredMessage, now: number): void => {
  openUserDb(userId)
    .prepare("INSERT INTO messages (id, chat_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)")
    .run(randomUUID(), chatId, message.ui.role, JSON.stringify(message), now);
};

/** Does nothing when the chat was deleted while the answer was being written. */
export const addAnswer = (userId: string, chatId: string, message: StoredMessage, now = Date.now()): void => {
  const db = openUserDb(userId);
  transaction(db, () => {
    if (db.prepare("UPDATE chats SET updated_at = ? WHERE id = ?").run(now, chatId).changes > 0) {
      insert(userId, chatId, message, now);
    }
  });
};
