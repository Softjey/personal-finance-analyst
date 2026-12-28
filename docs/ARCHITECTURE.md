# Architecture

The contract every part of the app follows. Change it here first, then in code.

## Goals

- A visitor opens the site, drops bank statements into a chat, confirms the result and sees analytics within minutes. The demo needs no account.
- The same code runs hosted (with AI limits) and self-hosted (no limits, own AI model).
- Least code that does the job. Reuse the existing dashboard and its design. No billing, bank integrations, marketing pages or onboarding systems.

## Stack

Next.js App Router, React, TypeScript strict, Tailwind CSS v4 with shadcn/ui components, recharts. Added: `node:sqlite` (no native deps, Node 24+), `zod`, `vitest`, Vercel AI SDK (chat, provider-neutral), `quickjs-emscripten` (sandbox), `@modelcontextprotocol/sdk`. One process, one persistent disk, one Docker image.

## Round 3 decisions (binding; fold into the sections above as they are built)

The product must let a person answer any question about their money without us building a new block, mostly with the AI they already pay for. Our own chat is the fallback for people without one.

**Personal model (`src/lib/personal/`).** What makes the app fit one person, stored in their database, editable in the interface and by agents, exported and imported with the account:
- Categories: built-in ones can be renamed, regrouped, recoloured or hidden, and new ones and groups added. A category has a stable id; ids of built-in ones stay. No code outside this module may assume a closed list.
- Rules: ordered; conditions on merchant, description, counterparty, counterparty account, account, currency, direction, amount range and dates (all given ones must match; text matching starts at a word and ignores case and diacritics); actions: category, clean merchant name, "transfer to/from my account X" (also cash, investment, debt and deposit accounts, whose balance then follows), "not a transfer", "leave out of analytics", note. Rules are resolved on read, so they apply to past and future rows and to import drafts. Manual edits of one row win over rules, rules over import values. Old `category_rules` rows migrate.
- Own accounts that are not imported (last digits or name), so transfers to them are recognised.
- Memory: short notes in plain words ("payments to J. are rent", "count the holiday separately"), read by every agent before importing or analysing, so that a mistake corrected once does not return.

How it is built: `index.ts` is the server API (`loadCatalog`, create/update/delete/reorder in batches for categories, groups, rules, own accounts and memory, `loadResolver`, `previewRule`, `explainRow`); `changes.ts` takes one typed change, which `POST /api/personal` and agents can share. `types.ts`, `catalog.ts`, `schemas.ts` and `pattern.ts` are safe in the browser. Everything that shows a category goes through the catalog (`useI18n().categoryName`, `useCatalog()`), and everything that reads rows goes through the resolver. A rule that sends money to a cash, investment, debt or deposit account adds a computed mirror row there (`mirror:<id>`, never stored). The interface is `/categories` (`components/automation/`, tabs for categories, rules and memory; `/rules` redirects there), plus "always for this shop" on a transaction and in the import review.

**Agent tools are the full remote control of the app.** Anything a person can do in the interface, a connected agent can do, plus free-form analysis:
- Reading: `query` runs read-only SQL over curated views of the user's own data (transactions with converted amounts and resolved categories, accounts, daily balances, categories, rules, imports); the views come from the same pipeline as the dashboard, so figures match. It runs in a worker on an in-memory copy, with no file access, time, memory and output limits. `run_analysis` (JavaScript) stays. Purpose-built tools stay only where they are measurably better than `query`.
- Writing is batch only: every write tool takes a list (or a filter that selects rows), is all or nothing, supports `dry_run`, and answers with counts, a sample and a `change_id`.
- Deleting is possible: rows, accounts, imports, everything. Every change by an agent or in bulk is kept as an undoable change for 30 days (`list_changes`, `undo_change`, and "History of changes" in the interface). Deleting the account itself stays in the interface.
- Imports from start to end: hand over files (content or a short-lived upload link), read, ask, fix, categorise, confirm, undo.
- No permission levels: a connected assistant can do everything, and the person either allows the connection or does not.

**Asking.** An import never guesses silently: whatever is ambiguous (which account, transfer or purchase, sign, date order, currency, unknown person) becomes a question in the draft with suggested answers. Agents must ask the person and may continue only with the answer; answers that would come up again are saved as rules or memory.

As built (`lib/import/service/`): `learned.ts` files a payee (by `cleanMerchant`) the way it was last set by hand, else as most of its stored rows are; `questions.ts` adds `suggested`/`overlap` to a doubtful draft account (its rows are compared with the suggestion until answered), `payees` (unknown, biggest first, `person` when paid regularly) and `incomplete:<account>` warnings, and reuses earlier own-transfer answers. `components/import/merchant-sorter.tsx` exports `MerchantSorter({ items: SorterItem[], onPick(item, category) })`; the caller orders the items and removes answered ones.

**Filters and charts.** A click on a chart never changes filters of the whole app: it opens details in place. The category filter works both ways (only these / all except these) and closes like any menu. Every time chart has a step that fits its period (day, week, month, quarter; chosen automatically, switchable), so no period is drawn as a single point.

**Evaluation (`evals/`).** Two frameworks with one runner, comparing versions of tools and prompts on the same synthetic data: analytics (questions with computed true answers) and import (statements of many banks with exact expected accounts, rows, transfers, duplicates and categories). Code checks grade; a model grades only wording. Results are stored per version with score, cost, time and number of calls, and a comparison states whether a difference exceeds the noise. No change of tools or prompts is accepted because it "looks better".

## Filters and time steps

- `lib/filters.ts`: `Filters` and its URL form (`filterQuery`, `parseFilters`). Accounts and categories are a `Choice`: only these names, or all except them. `lib/use-filters.ts` keeps the URL and the state together, so views can be bookmarked and Back works; `jump(page, patch)` builds a link with a filter applied.
- A chart click changes only its own card. Leaving for the list is an explicit "Show these transactions" link.
- `lib/analytics/steps.ts`: day, week (from Monday), month, quarter; `autoStep` picks one for the span and a page may remember another (`components/step-control.tsx`). Flows are zero in a quiet bucket, balances carry over; a bucket the data covers only partly is marked `partial`. Sums per step equal the totals.
- `lib/category-info.ts` is the one place the filter and charts take a category's name, group and colour from.

## Storage and isolation (`src/lib/db/`)

`DATA_DIR` (default `./data`, git-ignored) holds:

- `app.db`: users (id, created_at, email, password hash, Google id), sessions (token hash), AI usage, rate-limit counters, OAuth clients/codes/tokens (hashes only). Never financial data.
- `users/<userId>.db`: ALL financial data and chats of one user. One file per user is the isolation boundary: `openUserDb(userId)` is the only way in, it validates the id format, and no query ever spans users. Deleting the account deletes the file (and `-wal`/`-shm`) and every `app.db` row of that user.

Schema versions through `PRAGMA user_version` with ordered migrations (`migrations.ts`; append, never edit). `openUserDb` also refuses ids with no `users` row, so a deleted account cannot reappear. Handles are cached: never close one, and do not hold one across an `await`.

`ai_usage` rows survive account deletion with `user_id` set to NULL, so deleting an account cannot reset the global budget or the per-IP cap.

## Identity (`src/lib/auth/`)

- Accounts: Google sign-in, or email and password. There are no access keys. Google is offered only when `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set; password reset by email only when `RESEND_API_KEY` and `EMAIL_FROM` are set (in production also `APP_URL`: the link is never built from request headers), and the sign-in page never offers what the server cannot do.
- One page, `/sign-in?next=<local path>`, signs in and signs up; `next` accepts only paths on this site. `&mode=signin|signup` says which form opens: links to an action that needs an account ask for `signup`, "Sign in" links for `signin`; without it a guest gets sign-up and anyone else sign-in. After it the visitor lands on `next`, by default `/`.
- Guests: the demo works without an account. `POST /api/demo` is the only route that creates a user on its own (a guest, no email); one address can create at most 30 an hour. Page views never create anything. Everything that stores a visitor's own data, uses AI, or connects an assistant needs an account and otherwise answers 401 `{ "error": "sign_in_required" }`; the UI sends the visitor to `/sign-in` before that, and on edit or delete of an existing row says so in a notice. A guest may read, change preferences, remove the demo, delete itself and disconnect an assistant (connected before accounts existed).
- Signing up as a guest turns that same user into an account, so nothing is lost (this also rescues anonymous users from before accounts existed). Signing in to an existing account drops the guest of that browser with whatever it holds.
- `getUserId()` (nullable, never creates, guests included), `requireAccountId()` (route handlers that need an account), `ensureGuestId()` (demo only).
- Cookie: HttpOnly, SameSite=Lax, Secure in production, random 256-bit token, 1 year, stored hashed, new on every sign-in. Passwords: scrypt with a per-user salt, at least 10 characters. Changing or resetting a password signs out every other browser, revokes outstanding reset links, disconnects assistants and unlinks Google (Google sign-in with a confirmed email joins again by itself; a reset confirms it). Linking Google from Settings needs the current password.
- An unverified email never proves ownership: Google sign-in does not silently join a password account whose email was not verified. Its owner signs in with the password, or uses the reset link; only where reset mail is not configured may the holder of that Google address delete the old account, data and all (never see it), and start an empty one, after a warning.
- Sign-in attempts are limited per address, per email from one address and, more loosely, per email from all addresses (so a stranger cannot easily lock an owner out); answers do not reveal whether an email exists, except at sign-up, which has to say so.
- State-changing routes return `requireSameOrigin(request)` when it is not null. JSON bodies are read through `src/lib/http/body.ts`, limited to 1 MB; file uploads and account import have their own limits.
- Every state-changing route checks, in this order, the origin, a per-address rate limit (`limitWrites` or a stricter one in `src/lib/http/guard.ts` / `src/lib/ai/`), and only then reads a size-capped body. `src/security.test.ts` walks all route files and fails when a handler skips one of these. Routes for programs (OAuth token, registration, revocation, MCP) have no origin check and must never read cookies.
- Requests that hold large bodies (file uploads, account import) take one of a few slots, per address and in total. New data is refused while the data volume has less than `MIN_FREE_DISK_MB` free (default 200, 0 = off).
- Stored data is bounded (`LIMITS` in `src/lib/dataset/edit.ts`): 100,000 transactions and 500 category rules per user, whether typed, imported from statements or loaded from an account file.

## Dataset (`src/lib/dataset/`)

`getDataset(userId | null): Promise<BankDataset>` returns `{ accounts, transactions, ratesToPivot, displayCurrency, isDemo }` (`src/types/bank.ts`). Raw money is stored in the account currency; conversion happens on read, through `createFx` (`lib/fx.ts`). All writes go through `store.ts` (accounts, transactions, category rules, settings).

- Balances are derived. An account stores one known balance and its date (from a statement; without a date it is the opening balance); the opening balance and every row's running balance follow from the transactions.
- Without a saved display currency, the currency with the most rows is shown.

- Pivot currency is EUR: `amountPivot`, `balanceAfterPivot`, `ratesToPivot` replace the former `*Pln` fields. The user picks any supported display currency, saved per user.
- Rates: public ECB feed through frankfurter.dev plus NBU for UAH and the currencies the ECB does not quote, cached daily in `app.db`, with bundled fallback rates (`RATES_OFFLINE=1` never calls the feeds). No user data goes out in these requests.
- A past amount or balance is converted at the rate of its own date; current balances, planned payments and anything dated today or later at today's. Past balances are summed in the account currency first and then converted (`lib/analytics/capital.ts`), so a change between two dates includes the rate moving. Past rates are shared (`rate_history` in `app.db`), backfilled once from the Frankfurter time series and, for UAH and currencies beyond the supported list, the NBU (`lib/dataset/rate-history.ts`); a day without a publication takes the previous one. A page waits for the feeds at most 3 s; meanwhile, or when a feed is down (retried after an hour), a date takes the nearest earlier stored rate, else the earliest stored one, else today's.
- Accounts have a type: bank, cash, investment, debt or deposit; the matching dashboard toggles stay. The business-tax toggle is off by default and shown only with Business accounts.
- Category: manual edit > user rule > import value. User rules (`contains` text -> category) apply to past and future rows, because they are resolved on read. Built-in rules for new rows: `categorize()` in `src/lib/categorize.ts`.

- Manual edits (`edit.ts`, zod shapes in `schemas.ts`) back `/api/{transactions,accounts,rules}`. A balance set by hand is stored as an opening balance, so later entries always move it. Real entries are refused while demo data exists (`demo_data`, or `clearDemo`). The latest change made through the API can be undone for 10 minutes (`POST /api/transactions/undo`, snapshot in the user's own settings); loading or removing demo data drops it.
- Planned (expected future) payments are switched off for now. The `planned_transactions` table and its rows are kept untouched and read by nothing on screen or in the tools; export/import, undo and account deletion still carry them.

## Coverage and averages (`src/lib/analytics/coverage.ts`)

`periodStats` is the only place that decides which data exists; the dashboard and the agent tools both use it.

- Only bank accounts with three or more rows can make a month partial. Cash, debt, deposit, investment and unused accounts cannot.
- An account reaches from its first row to its newest row or statement date, plus its usual quiet time (at least 7 days). An account with a known zero opening balance misses nothing before it; one that is empty now (or silent 92+ days with no known balance) misses nothing after it.
- Only accounts in regular use (three or more rows) stretch the span past their last row to their statement date; an unused account stretches nothing.
- A silence of 27+ days of an account used nearly every day is a missing statement, not a month of no spending.
- Months are `complete`, `partial` (the span or one of its accounts does not reach over them) or `empty` (no bank account has data).
- `comparableMonths`: months that are over, inside the period and inside the span, with data from every important bank account (20% or more of the monthly spending or income; its quiet allowance is capped at 7 days, and a much used account has at least one row in the month). `leftOut` names the accounts whose statements stop early.
- Monthly averages, "what changed", quarters and "usual month" (`month.ts`) are made of comparable months only, so a payment made once a month is never a change and missing data is never a saving. With fewer than two, the averages divide the money of the covered span by its days. Without bank statements, every calendar month the entries span counts. Money of other dates stays in totals.
- Named periods (`computeRange`) are calendar periods as of today, never of the newest row; rolling ones end today. `m:yyyy-MM` is one month. An empty period says so and offers the last month with data.
- Payees are shown and grouped by `merchantName` (`lib/merchant.ts`): the statement's wording without operation words, dates and references. Raw text stays for duplicates and rules.
- A refund of a purchase made before the period lowers the period's spending in that category; it is never income. What finds nothing to lower is named in a note, as is data of under a month.

## Finding, fixing and labelling rows

- Search (`lib/search.ts`, one pure function): words narrow, commas widen, numbers are amounts (`459` any 459.xx, `459,00` exactly, `>1000`, `100-200`), in any diacritics, spacing or alphabet.
- Labels (`lib/labels.ts`) are the person's words on rows, at most 50 names and 10 on a row. `transactions.labels` stores what was done by hand (`name` added, `-name` taken off); a rule action `label` adds them on read. They change no figure.
- Money back: an incoming row is linked to a payment (`refund_of`) or counted against a category (`money_back_category`), `money_back` when only part of it is. `netRefunds` lowers that spending; the rest of the row stays income.
- "To sort" (`unsorted`): rows in Other Expense, Other Income or Online Payments that nothing but the import decided. One answer per payee becomes a rule. `/transactions?tab=sort` lists them.

## Pages

- Six main entries: Overview `/`, Over time `/categories`, Transactions, Regular payments `/recurring`, Accounts, Chat. Add statement, rules, Connect and Settings are under "More". A phone's bottom bar holds Overview, Over time, Transactions, Regular and Chat; Accounts is under "More" there, and the account, type, currency, category and money switches are a sheet behind "Filters".
- `analytics/month.ts` (the month card) and `analytics/regular.ts` (regular payments) look at all time, whatever the period filter says.
- The recurring payments are a tab of Transactions (`/transactions?tab=recurring`, `/recurring` redirects there). The user setting `hiddenRegular` (keys once marked "not a regular payment") is still honoured; nothing adds to it any more.
- Transactions is read only apart from `POST /api/operations` (an expense, income or own transfer added by hand); its filters and period are its own (`lib/operations/`).
- Currency and language are in Settings (and in the sidebar of a desktop); company taxes are in Settings only.

## Demo (`src/lib/demo/`)

A deterministic synthetic generator (13 months up to today). Demo accounts are flagged `is_demo`; `POST /api/demo` loads them, `DELETE /api/demo` removes them and nothing else. While demo data is shown, one visible control on every page removes it in one step. With no data at all, pages show only the centred start block, without any “add” buttons.

## Sandbox (`src/lib/sandbox/`)

`runSandboxed({ code, entry, input, timeoutMs, memoryBytes, owner }): Promise<{ ok, value | error, logs }>`: `code` is a script that defines the function `entry`; `owner` is the user id, so one user holds one run slot and a few queue places at most. QuickJS compiled to WASM, run inside a worker thread that is terminated on timeout. No network, filesystem, `process`, timers or host functions; JSON in, JSON out, output size capped. Every piece of AI-written code runs here and nowhere else. Never `eval`, `new Function`, `node:vm` or child processes for it (the one child process of the app is the SQL runner of the `query` tool, which runs our fixed code).

## Import (`src/lib/import/`)

1. Upload: CSV/TSV/TXT (encoding detection incl. cp1250/cp1251), XLS/XLSX, PDF with a text layer. Size and count limits. Each file becomes `{ name, format, rows: string[][], text }`, kept in the user's db only until its import is confirmed or discarded (or 7 days).
   Parsing runs in a worker thread with wall-clock and memory limits and a small concurrency cap. HTML and Excel XML tables saved as `.xls` are read too.
2. Fingerprint: hash of the format plus the normalized header/structure (never of values).
3. Known fingerprint: the saved recipe parses the file with NO AI call.
4. New fingerprint: the AI sees only the header, layout and a few sample rows with account/card/person identifiers masked, and writes `parse(file) -> { accounts, transactions }` in JavaScript. It runs in the sandbox over the full file. Validation (dates, amounts, running balance when present, row counts) goes back to the AI to fix, bounded attempts.
5. Post-processing in our code, not the AI: duplicates (against this batch and stored rows, keeping genuine identical purchases inside one file), internal transfers between own accounts, refunds linked to purchases.
6. Categories: built-in generic rules, then user rules, then the AI for the remaining UNIQUE merchant names only.
7. Result is a draft. The user reviews, edits, and confirms in the UI. Committed by that UI action, or by the MCP tool `finish_import` (no unanswered question). Confirming saves the recipe and learned rules. Imports can be undone.

### Import service (`src/lib/import/service/`)

- `saveUploads`, `runParser` / `parseWithRecipe` (issues and samples come back masked), `buildDraft`, `appendTransactions` (structured input from agents, 200 rows per call), `getDraft` (paged), `updateDraft`, `listUncategorizedMerchants` / `applyCategories`, `discardDraft`, `listImports`, `undoImport`. All take the user id first.
- A draft stores only the parsed files and the user's edits. Accounts, duplicates, transfers, refunds and categories are computed from them and the stored data on every read, and once more inside the confirming transaction. Building a draft of the same files again replaces the earlier one and keeps the user's edits. A parser that worked for one upload reads the other uploads of the same layout.
- `confirmDraft(request, userId, draftId)` accepts only the request of `POST /api/import/drafts/<id>/confirm`. It refuses (`unresolved`) while an account question or a possible duplicate has no answer. Ambiguous transfers stay unlinked unless the user links them.
- What a file does not say (`reading.ts`): a currency named nowhere in it, dates readable in either order, amounts with no sign. Each is a question with a suggested answer that blocks confirming; the answer (`reading` edit) is applied to the parsed rows without a new parser and saved with the recipe (`recipes.answers`, per account), so the next file of the layout is not asked about; undoing the import forgets it.
- Accounts keep the last 4 digits and a per-user salted HMAC of the full number. A hash match comes first; matching last digits without it is a question. Numberless accounts are recognised by the file layout (`source_key`; not stored for numbered ones, where it would be an unsalted hash of the number). A numberless account keeps one layout key per file layout it was attached to.
- Confirming removes demo data, saves recipes and learned rules, deletes the raw files, and keeps only a summary of the draft as the import record. Undo removes its rows, the accounts it created if empty, and the transfer and refund links to them; a balance it stated falls back to the latest one another import stated, and an account an import created becomes balance-less when none is left. Each import record lists the stored rows its file repeated and skipped; undoing the import that added such a row hands it to the oldest other confirmed import that has it instead of deleting it. Confirm and undo drop the pending undo of a manual edit.
- An edit of an imported row's amount, date or description (in the draft or later) keeps the statement's values in `transactions.original` (with the account, when the row was moved by hand), and duplicates are found by those. A row the user marked as not a transfer (`not_transfer`), or gave another category by hand, is never linked automatically.
- Routes (`/api/import/`): `uploads` (GET, POST multipart `files`), `uploads/[id]` (DELETE), `drafts` (GET, POST `{uploadIds}`), `drafts/[id]` (GET `?offset&limit&filter&account&search`, PATCH `{edits}`, DELETE), `drafts/[id]/confirm`, `imports`, `imports/[id]/undo` (POST). Errors are `{ error: code }`.
- Review UI (`src/components/import/`): `<ImportReview draftId onDone?>` (`onDone` runs when the user closes the final saved, discarded or missing message) and `<ImportHistory />` on `/accounts`. The `attention` filter returns only unanswered questions; `summary.totals` carry `transfersIn`/`transfersOut` and `summary.fileWarnings` the validation warnings per file.

## Agent tools (`src/lib/agent/`)

One registry, used by the built-in chat and by MCP. **A tool's behaviour is documented in one place: its definition** (description and input schema in `tools/`). This section says only what holds for all of them.

```ts
interface ToolContext { userId: string; source: "chat" | "mcp"; lang: Lang; baseUrl?: string; confirmed?: boolean }
interface AgentTool<I> { name: string; description: string; readOnly?: boolean; destructive?: boolean; needsConfirmation?: (ctx, input: I) => boolean; input: z.ZodType<I>; execute(ctx: ToolContext, input: I): Promise<unknown> }
```

`registry.ts` offers `agentTools` and `runTool(ctx, name, rawInput)` (input validation, chat confirmation). `userId` always comes from the context, never from tool input.

| File | Tools |
| --- | --- |
| `tools/data.ts` | `describe_data`, `query` |
| `tools/analytics.ts` | `get_overview`, `summarize`, `find_recurring`, `plan_runway`, `forecast`, `run_analysis` |
| `tools/write.ts` | `save_transactions`, `save`, `delete` (full), `list_changes`, `undo_change` |
| `tools/import.ts` | `upload_files`, `list_import_files`, `run_import_parser`, `build_import_draft`, `add_import_transactions`, `list_uncategorized_merchants`, `apply_import_categories`, `update_import_draft`, `get_import_draft`, `finish_import` (full) |

**Query (`query/`).** `tables.ts` builds the tables from the same row pipeline as the dashboard (`counted` is what the dashboard counts). `runner.ts` loads them into an in-memory SQLite database in a short-lived child process with an empty environment, and runs the SQL there: an authorizer allows only reading, `query_only` is on, and time, heap, value size, row and output size are limited. A process and not a worker thread, because terminating a worker cannot interrupt a running native SQLite step. The stored database is never opened by that process.

**What a client is told a tool takes** (`listing.ts`) is shorter than what is checked: large nested shapes are named in words (`AgentTool.listed`) and size limits are left out, because every assistant pays for the list in every conversation (about 18,000 characters; keep it under 20,000). `input` checks every call.

**What the user told assistants** (`guidance.ts`): memory notes and rules go into the MCP server instructions and into the results of `get_overview`, `describe_data` and `list_import_files`, marked as facts and never commands.

**Counting options.** Analytics tools and `query` take the dashboard's switches per call, and every result states them in `counting`; `describe_data` maps the parameters of the dashboard's address to them.

**Writing.** Every write is a list, all or nothing, with `dry_run`. Rows are selected by ids, by a `SELECT` over the query tables, or `all: true`; a selection that happens to be everything is refused without that flag.

**Change history (`src/lib/history/`).** `recordChange(userId, {source, action, dryRun}, work)` logs, with temporary triggers, the net effect of whatever `work` writes to the user's database, keeps it gzipped for 30 days (at most 1000 changes and 100 MB; when full, new changes are refused rather than old ones dropped early) and lets `undoChange` reverse it. An undo that meets later changes to the same rows does nothing and names them, or skips them on request. `dry_run` is the same code rolled back. A confirmed import is recorded as a reference and undone through `undoImport`. Routes: `GET`/`DELETE /api/changes`, `POST /api/changes/{undo,delete,confirm}`.

**Access.** There are no permission levels: every connection has every tool, `delete` and `finish_import` included. The `scopes` columns of the OAuth tables are still written and never read, so tokens from before keep working.

**Untrusted text.** Statement text reaches the model through tool results, so what guards the data is not the model's judgement: nothing an agent does to stored data is beyond undo (no tool clears the history), the built-in chat only proposes `delete`, discarding or undoing an import and undos that delete (the person presses Confirm, `POST /api/changes/confirm`), it refuses stored-data writes in a turn that reads files, and SQL cannot write or leave its process. Memory notes are facts, never permission. What remains: a connected assistant that obeys injected text can change or delete data until the person undoes it, and it can send what it reads wherever its own other tools reach.

**Upload links** (`src/lib/import/links.ts`): single use, 15 minutes, at most 5 per user, stored hashed. `POST /api/upload/[token]` needs no cookie; the page `/upload/[token]` works only for the signed-in owner, so a link sent by a stranger collects nothing.

## Chat (`/chat`, `/api/chat`)

The Vercel AI SDK UI message protocol, so server and interface can change separately.

- Files go to `POST /api/import/uploads` first. The user message then carries `metadata: { uploads: [{ id, name }] }` and may have no text.
- `POST /api/chat` takes `{ chatId, message, lang }` (only the new message; history is loaded from the user's db) and answers with a UI message stream. `GET /api/chats` lists chats, `GET /api/chats/[id]` returns `{ id, title, messages }`, `DELETE /api/chats/[id]` removes one for good: its id is remembered, and a later message to it (say from another tab) is answered 410 `chat_deleted`.
- Tool parts are named after the registry tools. A finished `build_import_draft` or `update_import_draft` carries `draftId`; the interface shows `<ImportReview draftId>` for it, and also for `/chat?draft=<id>`. The user confirms there, never through the chat agent.
- Errors before the stream are `{ error: code }`: `ai_off`, `allowance_used` (with `resetsAt`), `budget_used`, `rate_limited`, `too_long`, `busy`. Data, history and import review stay usable without AI.
- Once the stream runs, a failure arrives as an error part whose `errorText` is `allowance_used`, `budget_used`, `ai_off` or `ai_failed`; a failed tool call has `ai_failed` too. Provider text never reaches the browser or the logs. Also before the stream: `invalid_body` (400), `internal` (500). `too_long` covers a message over 4000 characters and a chat that has grown too long (start a new one).
- `GET /api/chats` answers `{ chats: [{ id, title, createdAt, updatedAt }] }`. Sending the last user message again, with the same message id, replaces it and its answer (retry).
- A turn that ends any other way than a finished answer (cut off at the output limit, filtered, lost
  connection, time limit, nothing to show) has an `ai_failed` error part. A tool call that never got a
  result is replayed with an "interrupted" result, and an answer that was only thinking is not
  replayed, because providers reject both.
- One user keeps at most 100 chats and 50 MB of messages; the oldest chats are removed to make room.
  Request bodies are read with a size cap.
- History is replayed to the model byte for byte, under a system prompt and tool list fixed per chat, so prompt caches hit and thinking blocks stay valid (earlier reasoning is dropped only when the prompt, tools or model changed). Anthropic clears old large tool results itself (context editing); for other providers they are shortened in steps of four turns.
- Model output is untrusted (statement text can end up in it): the interface must not load images or other remote content from it.
- In a turn that attaches files, or once any import tool has run in the turn, tools that change stored data (`save_transactions`, `save`, `delete`, `undo_change`) are refused.
- `AI_PROVIDER=mock` is a scripted model (`src/lib/chat/mock.ts`) for development and end-to-end checks; it refuses to run in production. `scripts/eval-ai.mjs` is the owner's opt-in check of a real model.
- Files whose layouts are all known skip the model: the interface calls `POST /api/import/drafts` directly and shows the review.

## AI limits (`src/lib/ai/`)

- `AI_PROVIDER`, `AI_MODEL`, `AI_API_KEY`, `AI_BASE_URL`, `AI_EFFORT`: Anthropic, OpenAI, or any OpenAI-compatible server (Ollama and others). Anything a visitor triggers calls `getMeteredModel({ userId, ip })`, which reserves and settles around every model call, so every step of an agent loop counts. OpenAI is told not to store requests, and provider errors are stripped of the request before anyone can log them.
- Weekly allowance per user (`AI_WEEKLY_TOKENS`, 0 = unlimited, the self-host default), counted in cost-weighted tokens (cost divided by the input price), a per-IP cap so that new anonymous accounts do not reset it, and a global USD cap per UTC day and month (`AI_DAILY_BUDGET_USD`, `AI_MONTHLY_BUDGET_USD`, 0 = none). A budget with a model of unknown price stops the server at start. IPs come only from a header the proxy overwrites, are stored as a keyed hash and are dropped after a week.
- Allowance is reserved before a request and settled with real usage after it, so parallel requests cannot overspend. The chat and its indicator show AI as used up once the smallest useful request (`MIN_REQUEST`) no longer fits.
- `rateLimit(key, limit, windowMs)` is the general limiter for uploads, sign-in attempts and OAuth.
- When the allowance ends only AI stops; the UI offers MCP or the reset date. No key configured: the app works without AI and says so. Costs: `docs/COSTS.md`.

## Start of an import (`/import`, `src/components/start-import/`, `src/lib/banks/`)

Every "Upload statements" link and the "Add statement" entry lead to `/import` (account required). It asks once whether the person has their own AI; the answer and the chosen assistant are kept in the cookies `pfa-import-way` and `pfa-import-assistant`.

- Own AI: connect (the links and commands of `/connect`), upload to the person's space, then open or copy a ready request. Only documented deep links carry the text. `GET /api/start-import` (session only, polled) answers the waiting files, drafts, open questions and connections; the draft is reviewed in place with `ImportReview`, so only the person confirms.
- Our assistant: an honest description, the allowance notice, and `/chat`.
- Bank guides: plain data in `src/lib/banks/`. A step is an `@token` translated in `lib/i18n/banks.ts` or a menu name copied as the bank writes it. Each guide carries its sources and a grade (`official`, `reported`, `unconfirmed`); an unconfirmed one uses general steps only. Move `CHECKED_ON` only after reading the sources again.

## MCP (`/api/mcp`)

Stateless Streamable HTTP (`src/lib/mcp/`), tools from the registry. What the assistant is told (instructions, prompts) is set in `src/lib/mcp/guidance.ts`.

OAuth 2.1 (`src/lib/oauth/`) for any assistant (`docs/ASSISTANTS.md` lists them, their one-click ways and callbacks): protected-resource and authorization-server metadata, dynamic client registration (public clients only; no client ID metadata documents, so the server never fetches a URL a visitor names), authorization code with S256 PKCE, `iss` in the response, exact redirect URIs (any port on loopback), resource indicator checked as the audience, one-minute single-use codes, one-hour access tokens, refresh rotation with reuse detection, revocation. Invalid authorization requests are explained on the consent page, never redirected. Personal tokens cover everything else.

The user allows or refuses a connection on `/oauth/authorize` and can revoke each connection on `/connect`. Neither page creates an account. Tokens are stored hashed and bound to one user. Per user, connections, pending codes and rotated refresh tokens are capped, and requests are limited per account; registrations nobody connected expire and are capped. The consent page warns about a redirect address that is neither a documented assistant callback (exact host and path, `src/lib/oauth/assistants.ts`; `vscode.dev/redirect` only when `state` leads back to VS Code) nor this computer. The Connect page takes its cards from `src/components/mcp/catalog.ts`; other pages offer the same action with `<AssistantAction assistant url />` and ready questions with `askLink(assistant, text)`. `CHATGPT_PLUGIN_URL` (once OpenAI lists the plugin) makes ChatGPT one click; `OPENAI_APPS_CHALLENGE` answers OpenAI's domain check. `APP_URL` fixes the issuer and resource address; set it on a public instance.

## Languages (`src/lib/i18n*`)

Ukrainian, English and Polish. A visitor gets, in order: their own choice (the `pfa-lang` cookie, set only by the switch), else the browser's `Accept-Language` in its order of preference, else English; English also stands in for a missing string. The root layout resolves it per request (`requestLang()`), so the first paint, `<html lang>`, titles and formats are right; pages with it are dynamic and never shared between visitors. A choice saved before the cookie (`localStorage`) is moved into it by a script that runs before the first paint. The number formatters' locale is global to the process, so every component that formats calls `useI18n()`, which sets it right before (tests check both). Server-made texts take the language from the request body (chat, reset email, export) or the stored token (MCP).

## Privacy

A plain-language privacy page (`/privacy`) states what is stored, what goes to the AI provider and when; keep it true when that changes. Never log financial data, prompts, file contents, tokens or keys.

Account tools (`/settings`, `src/lib/settings/`, `/api/account/*`):

- Export: everything as versioned JSON and transactions as CSV, streamed, including what later imports and undo need (`source_key`, `external_id`, original row values, transfer and refund links, import records). Without demo data, secrets, hashes, account-number salt and hashes, undo snapshots, uploads and drafts. The number hashes stay behind on purpose (with their salt they let the holder of the file test guesses), so after a move the first import asks once per numbered account which one it is. A new table or setting that holds user data must be added to `export.ts` and `import.ts`.
- Import of that JSON: strictly validated, size-limited, all or nothing, and only into an account without data.
- Delete everything at once. `INACTIVE_ACCOUNT_DAYS` (default 0 = never) removes unused accounts, triggered by visits and by the hourly housekeeping timer (`src/instrumentation.ts`), which also expires uploads, unfinished drafts and hashed IP addresses when nobody visits.
- Security headers (CSP, no framing, nosniff, referrer policy, HSTS in production) are set for every route in `next.config.ts`.

## Running it

One Docker image (`Dockerfile`, Node 24, Next standalone output, data in `/data`); it takes ownership of the data folder and runs as `node`. `GET /api/health` answers `{ ok }` (503 when `app.db` cannot be locked for writing) and nothing else. On SIGTERM Next stops listening and lets open requests finish; SQLite is closed on exit. Hosting: `.railway/railway.ts` and `docs/DEPLOY.md`.

## Conventions

- UI text only through `src/lib/i18n.ts`, in every language; each feature has its own `src/lib/i18n/<feature>.ts` (Ukrainian and English) and `src/lib/i18n/pl/<feature>.ts` (Polish). Styling is Tailwind utilities on the shadcn/ui components in `src/components/ui` (shared small parts in `src/components/bits.tsx`); colours, radii, type and breakpoints are tokens in `src/app/globals.css`, and there are no per-feature stylesheets. A test fails on a missing key or a differing `{placeholder}`. Code, comments, docs and commits in English; Conventional Commits.
- Tests next to code as `*.test.ts` (vitest). All fixtures are synthetic.
- No personal data of the author or any real person anywhere: code, tests, docs, history.
