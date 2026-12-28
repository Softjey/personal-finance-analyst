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
    access_key_hash TEXT UNIQUE,
    -- Last browser visit, to the hour; for INACTIVE_ACCOUNT_DAYS.
    last_seen_at INTEGER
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
  -- Public clients from dynamic registration: PKCE instead of a secret.
  CREATE TABLE oauth_clients (
    client_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    redirect_uris TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    -- Set on the first token exchange; registrations that never got there are removed.
    connected_at INTEGER
  );
  -- grant_id ties a code to the tokens issued from it, so that a replay can revoke them all.
  CREATE TABLE oauth_codes (
    code_hash TEXT PRIMARY KEY,
    grant_id TEXT NOT NULL,
    client_id TEXT NOT NULL REFERENCES oauth_clients(client_id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    scopes TEXT NOT NULL,
    lang TEXT NOT NULL,
    code_challenge TEXT NOT NULL,
    redirect_uri TEXT NOT NULL,
    resource TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    used_at INTEGER
  );
  -- kind: "access" | "refresh" | "personal"; personal tokens have no client, resource or expiry.
  -- One grant_id is one connection the user sees and can revoke. A rotated refresh token keeps its
  -- row (used_at set) until it expires, to detect reuse.
  CREATE TABLE oauth_tokens (
    token_hash TEXT PRIMARY KEY,
    grant_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    client_id TEXT REFERENCES oauth_clients(client_id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    scopes TEXT NOT NULL,
    lang TEXT NOT NULL,
    label TEXT,
    resource TEXT,
    created_at INTEGER NOT NULL,
    expires_at INTEGER,
    last_used_at INTEGER,
    used_at INTEGER
  );
  CREATE INDEX oauth_tokens_user ON oauth_tokens(user_id);
  CREATE INDEX oauth_tokens_grant ON oauth_tokens(grant_id);
  CREATE INDEX oauth_tokens_client ON oauth_tokens(client_id);
  CREATE INDEX oauth_codes_client ON oauth_codes(client_id);
  CREATE INDEX oauth_codes_user ON oauth_codes(user_id);
  CREATE TABLE rates_cache (
    day TEXT PRIMARY KEY,
    rates TEXT NOT NULL,
    fetched_at INTEGER NOT NULL
  );
  `,
  // Accounts (email and password or Google) replace access keys. A user without an email is a guest.
  // `access_key_hash` stays, unused: released schema is never rewritten.
  `
  ALTER TABLE users ADD COLUMN email TEXT;
  ALTER TABLE users ADD COLUMN password_hash TEXT;
  ALTER TABLE users ADD COLUMN google_sub TEXT;
  -- Proven ownership of the address: by Google or by a password reset link.
  ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0;
  CREATE UNIQUE INDEX users_email ON users(email COLLATE NOCASE);
  CREATE UNIQUE INDEX users_google ON users(google_sub);
  CREATE TABLE password_resets (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX password_resets_user ON password_resets(user_id);
  `,
  // Short-lived, single-use links that let an assistant (or the person it asks) upload statement files.
  `
  CREATE TABLE upload_links (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX upload_links_user ON upload_links(user_id);
  `,
  // Past exchange rates, one row per published day; no user data.
  `
  CREATE TABLE rate_history (
    source TEXT NOT NULL,
    currency TEXT NOT NULL,
    day TEXT NOT NULL,
    quote REAL NOT NULL,
    PRIMARY KEY (source, currency, day)
  ) WITHOUT ROWID;
  -- The span of days already asked for, per fetched series.
  CREATE TABLE rate_coverage (
    series TEXT PRIMARY KEY,
    first_day TEXT NOT NULL,
    last_day TEXT NOT NULL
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
    -- What the bank said before an edit (JSON), so an overlapping statement still recognises the row.
    original TEXT,
    -- The user said this row is not a transfer between own accounts: never link it again.
    not_transfer INTEGER NOT NULL DEFAULT 0,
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
  -- So that a tab still showing a deleted chat cannot bring it back.
  CREATE TABLE deleted_chats (id TEXT PRIMARY KEY);
  CREATE TABLE messages (
    id TEXT PRIMARY KEY,
    chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX messages_chat ON messages(chat_id, created_at);
  `,
  // The personal model (lib/personal): categories and groups on top of the built-in ones, rules,
  // own accounts that are not imported, and notes for the assistant. `category_rules` move into `rules`,
  // keeping their "contains anywhere" meaning and their order (newest first).
  `
  CREATE TABLE categories (
    -- A built-in id (a change to it) or an own one.
    id TEXT PRIMARY KEY,
    name TEXT,
    group_id TEXT,
    color TEXT,
    hidden INTEGER NOT NULL DEFAULT 0,
    replaced_by TEXT,
    removed INTEGER NOT NULL DEFAULT 0,
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE category_groups (
    id TEXT PRIMARY KEY,
    name TEXT,
    color TEXT,
    removed INTEGER NOT NULL DEFAULT 0,
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE rules (
    id TEXT PRIMARY KEY,
    -- Ascending: the first matching rule wins.
    position INTEGER NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    conditions TEXT NOT NULL,
    actions TEXT NOT NULL,
    created_by TEXT NOT NULL DEFAULT 'user',
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE own_accounts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    digits TEXT NOT NULL DEFAULT '',
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE memory_notes (
    id TEXT PRIMARY KEY,
    text TEXT NOT NULL,
    created_by TEXT NOT NULL DEFAULT 'user',
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  -- Set when a person renamed the merchant of one row: a rule's clean name must not override it.
  ALTER TABLE transactions ADD COLUMN merchant_edited INTEGER NOT NULL DEFAULT 0;

  INSERT INTO rules (id, position, enabled, conditions, actions, created_by, created_at, updated_at)
  SELECT id, ROW_NUMBER() OVER (ORDER BY created_at DESC, rowid DESC), 1,
    json_object('text', json_array(pattern), 'anywhere', json('true')),
    json_object('category', category), 'migrated', created_at, created_at
  FROM category_rules;
  -- The old table stays, no longer read or written: without it the previous version, put back after a
  -- failed update, could not open this database.
  -- A pending undo of the last manual change refers to the old table.
  DELETE FROM settings WHERE key = 'undo';
  `,
  // Change history (undo for 30 days), and destructive steps of the chat waiting for the person.
  `
  CREATE TABLE changes (
    id TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL,
    source TEXT NOT NULL,
    action TEXT NOT NULL,
    counts TEXT NOT NULL,
    -- gzip of JSON [table, key, before, after][]; only the changed columns of an updated row.
    data BLOB NOT NULL,
    undone_at INTEGER,
    -- The change this one took back.
    undoes TEXT
  );
  CREATE TABLE pending_actions (
    id TEXT PRIMARY KEY,
    tool TEXT NOT NULL,
    input TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );
  `,
  // Labels on transactions (a JSON list of what was added and ("-name") taken off by hand, lib/labels),
  // and money paid back.
  `ALTER TABLE transactions ADD COLUMN labels TEXT;
  -- Money paid back: the category it lowers when it is not linked to one payment, and how much of the
  -- row is money back when not all of it (in the account currency).
  ALTER TABLE transactions ADD COLUMN money_back_category TEXT;
  ALTER TABLE transactions ADD COLUMN money_back REAL;`,
  // How a person said a layout reads (currency, date order, signs), so its next file is not asked about.
  `ALTER TABLE recipes ADD COLUMN answers TEXT;`,
  // Own charts of the Analytics page (lib/dashboard); the layout itself is a row of `settings`.
  `CREATE TABLE dashboard_charts (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    -- What lib/dashboard calls a ChartDefinition (JSON).
    definition TEXT NOT NULL,
    based_on TEXT,
    created_by TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    -- A deleted chart is kept so that it can be brought back, with the block it had on the page (JSON).
    deleted_at INTEGER,
    block TEXT
  );`,
  // Instalment plans on debts, and when a person last changed an account's figure.
  `ALTER TABLE accounts ADD COLUMN updated_at INTEGER;
  ALTER TABLE accounts ADD COLUMN installment_payments INTEGER;
  ALTER TABLE accounts ADD COLUMN installment_amount REAL;
  -- What was left to pay when the two above were stated: payments made since lower the count.
  ALTER TABLE accounts ADD COLUMN installment_balance REAL;`,
  // Which assistant made an import (lib/import/client.ts). NULL: it was uploaded in the app.
  `ALTER TABLE import_drafts ADD COLUMN client TEXT;`,
];
