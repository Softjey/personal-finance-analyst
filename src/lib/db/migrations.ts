/**
 * Ordered schema migrations. NEVER edit a released entry: append a new one.
 * Timestamps are epoch milliseconds, dates are "yyyy-MM-dd", JSON columns hold text.
 */

/** app.db: identity, limits, OAuth, rate cache. Never financial data. */
export const APP_MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL,
    access_key_hash TEXT UNIQUE
  );
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX sessions_user ON sessions(user_id);
  -- Deleting a user keeps the anonymised row, so global spend and per-IP caps cannot be reset.
  CREATE TABLE ai_usage (
    id INTEGER PRIMARY KEY,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    ip_hash TEXT,
    created_at INTEGER NOT NULL,
    -- Cost-weighted tokens charged to the user: the reservation until settled, then real usage.
    charged_tokens INTEGER NOT NULL DEFAULT 0,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    cache_read_tokens INTEGER NOT NULL DEFAULT 0,
    cache_write_tokens INTEGER NOT NULL DEFAULT 0,
    cost_usd REAL NOT NULL DEFAULT 0,
    settled INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX ai_usage_user ON ai_usage(user_id, created_at);
  CREATE INDEX ai_usage_ip ON ai_usage(ip_hash, created_at);
  CREATE INDEX ai_usage_time ON ai_usage(created_at);
  CREATE TABLE rate_limits (
    key TEXT PRIMARY KEY,
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    count INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX rate_limits_expiry ON rate_limits(expires_at);
  CREATE TABLE oauth_clients (
    client_id TEXT PRIMARY KEY,
    client_secret_hash TEXT,
    name TEXT NOT NULL,
    redirect_uris TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE oauth_codes (
    code_hash TEXT PRIMARY KEY,
    client_id TEXT NOT NULL REFERENCES oauth_clients(client_id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    scopes TEXT NOT NULL,
    code_challenge TEXT NOT NULL,
    redirect_uri TEXT NOT NULL,
    resource TEXT,
    expires_at INTEGER NOT NULL
  );
  -- kind: "access" | "refresh" | "personal"; personal tokens have no client.
  CREATE TABLE oauth_tokens (
    token_hash TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    client_id TEXT REFERENCES oauth_clients(client_id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    scopes TEXT NOT NULL,
    label TEXT,
    resource TEXT,
    created_at INTEGER NOT NULL,
    expires_at INTEGER,
    last_used_at INTEGER
  );
  CREATE INDEX oauth_tokens_user ON oauth_tokens(user_id);
  CREATE TABLE rates_cache (
    day TEXT PRIMARY KEY,
    rates TEXT NOT NULL,
    fetched_at INTEGER NOT NULL
  );
  `,
];

/** users/<userId>.db: all financial data and chats of one user. */
export const USER_MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE accounts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    number TEXT NOT NULL DEFAULT '',
    currency TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'Personal' CHECK (kind IN ('Business', 'Personal', 'Unknown')),
    type TEXT NOT NULL DEFAULT 'bank' CHECK (type IN ('bank', 'cash', 'investment', 'debt', 'deposit')),
    -- Known balance at the end of balance_date (from a statement, or an opening balance).
    balance REAL,
    balance_date TEXT,
    is_demo INTEGER NOT NULL DEFAULT 0,
    -- Salted HMACs of the spellings of the full number (JSON array); the number itself is not kept.
    number_hash TEXT,
    -- Recognises an account without a number in the next statement of the same layout.
    source_key TEXT,
    import_id TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE transactions (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    value_date TEXT,
    seq INTEGER NOT NULL DEFAULT 0,
    description TEXT NOT NULL,
    merchant TEXT NOT NULL,
    counterparty TEXT,
    counterparty_account TEXT,
    amount REAL NOT NULL,
    balance_after REAL,
    category TEXT NOT NULL,
    manual_category TEXT,
    is_internal INTEGER NOT NULL DEFAULT 0,
    refund_of TEXT,
    external_id TEXT,
    -- The other side of a transfer between own accounts, and what to restore if an import is undone.
    transfer_of TEXT,
    link_import_id TEXT,
    category_before_link TEXT,
    source TEXT NOT NULL DEFAULT 'manual',
    import_id TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX transactions_account ON transactions(account_id, date, seq);
  CREATE INDEX transactions_import ON transactions(import_id);
  CREATE TABLE planned_transactions (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    description TEXT NOT NULL,
    counterparty TEXT,
    amount REAL NOT NULL,
    category TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE category_rules (
    id TEXT PRIMARY KEY,
    pattern TEXT NOT NULL UNIQUE,
    category TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE uploads (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    format TEXT NOT NULL,
    rows TEXT NOT NULL,
    text TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    row_count INTEGER NOT NULL,
    -- The parser that worked for this file and what it returned (validated, JSON).
    code TEXT,
    statement TEXT,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE import_drafts (
    id TEXT PRIMARY KEY,
    status TEXT NOT NULL DEFAULT 'draft',
    upload_ids TEXT NOT NULL DEFAULT '[]',
    data TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE recipes (
    id TEXT PRIMARY KEY,
    fingerprint TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    code TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    last_used_at INTEGER
  );
  CREATE TABLE chats (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE messages (
    id TEXT PRIMARY KEY,
    chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX messages_chat ON messages(chat_id, created_at);
  `,
];
