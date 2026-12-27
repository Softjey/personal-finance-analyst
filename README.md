# Personal Finance Analyst

[Українською](README.uk.md)

**Upload your bank statements. AI shows where your money goes.**

Drop them into a chat, check what the AI read, and see balances,
spending by category, monthly trends, refunds, several currencies. Ask questions about your own money.
Try the demo without an account. In English, Ukrainian and Polish: it follows your browser's language
until you pick one. Free and open source (MIT).

![Overview page with demo data](docs/images/dashboard-en.jpg)

## Use the hosted version

The link is at the top of the [repository page](https://github.com/Softjey/personal-finance-analyst).

1. Open the site and press the demo button to look around with made-up data. No account needed.
2. Create an account (email and password, or Google) and go to **Chat**. It keeps your data, so you can
   come back from any browser.
3. Drop in your statements: CSV, TSV, TXT, XLS, XLSX, PDF, or photos and screenshots (JPG, PNG, WebP).
4. Check the result and confirm it. Nothing is saved as your data before that.

The hosted version has a weekly AI allowance. Everything else keeps working when it runs out, and you
can connect your own assistant instead (see below).

## Run it yourself

With Docker:

```bash
git clone https://github.com/Softjey/personal-finance-analyst.git
cd personal-finance-analyst
docker compose up -d --build
```

Or with Node.js 24 or newer:

```bash
git clone https://github.com/Softjey/personal-finance-analyst.git
cd personal-finance-analyst
npm ci
npm run build
npm start -- -H 127.0.0.1
```

Open <http://localhost:3000> and create an account on your copy (it stays on your computer). There are
no limits on your own copy. Without an AI model the app still
shows the demo and takes manual entries, but it cannot read a new bank format or chat.

More: [docs/SELF_HOSTING.md](docs/SELF_HOSTING.md) (settings, backups, updates, HTTPS) and
[docs/DEPLOY.md](docs/DEPLOY.md) (hosting it for others on Railway).

## Bring your own AI model

Put the settings into a file named `.env` in the project folder, then restart
(`docker compose up -d` or `npm start`).

Anthropic:

```ini
AI_PROVIDER=anthropic
AI_API_KEY=your-key
AI_MODEL=claude-haiku-5-5
```

OpenAI:

```ini
AI_PROVIDER=openai
AI_API_KEY=your-key
AI_MODEL=gpt-6-luna
```

[Ollama](https://ollama.com), on your own computer, so nothing leaves it:

```ini
AI_PROVIDER=openai-compatible
AI_MODEL=qwen3
# With Docker:
AI_BASE_URL=http://host.docker.internal:11434/v1
# With Node.js:
# AI_BASE_URL=http://localhost:11434/v1
```

```bash
ollama pull qwen3
```

Ollama needs a large context window, or it silently cuts the instructions: start it with
`OLLAMA_CONTEXT_LENGTH=64000`. Small local models often fail at reading a new bank format.

## Connect your assistant (MCP)

ChatGPT, Claude, Claude Code, Codex and other MCP clients can read your data and, if you allow it,
prepare imports and fix categories. They cannot delete anything.

Open **Connect** in the app: it has the steps and ready commands for each assistant. The server address
is `https://<your site>/api/mcp`. For example, in Claude Code:

```bash
claude mcp add --scope user --transport http personal-finance-analyst http://localhost:3000/api/mcp
```

ChatGPT and Claude on the web can only reach a public `https` address, not `localhost`.

## Privacy in brief

- Each user has a separate database file on the server. An account is an email and
  a password (kept only as a hash) or Google sign-in. No names, no trackers.
- Statement files are deleted when you confirm or discard the import, at the latest after about 7 days.
- The AI provider sees samples of unknown formats (numbers and most names masked), shop names for
  categories, photos, screenshots and scanned PDFs as they are, and, when you chat, your messages and
  whatever data the answer needs, unmasked.
- Whoever runs the server can technically read its disk. Run your own copy if that matters.
- You can export or delete everything in Settings.

The full text is on the `/privacy` page of the app.

## Limits

- No bank connections: you upload statements yourself.
- Photos, screenshots and scanned PDFs (up to 10 pages) are read by the AI, so they need it switched
  on, count against the allowance and can be misread. HEIC is not read.
- Up to 10 files at once, 10 MB each, 30 MB together.
- Check the import before confirming, and check important figures: the AI can be wrong.
- It is not financial advice.

## How the code is organised

Next.js (App Router), TypeScript, SQLite built into Node, one process and one data folder.

| Folder | What is in it |
| --- | --- |
| `src/app` | Pages and API routes |
| `src/components` | Interface |
| `src/lib/db`, `auth`, `dataset` | Storage (one file per user), identity, all reads and writes |
| `src/lib/import` | Reading files, AI-written parsers, duplicates, transfers, refunds |
| `src/lib/sandbox` | The only place AI-written code runs (QuickJS in a worker thread) |
| `src/lib/agent`, `chat`, `mcp`, `oauth` | Tools shared by the built-in chat and MCP |
| `src/lib/ai` | Model providers, allowance and budgets |

The full design is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md); AI cost estimates are in
[docs/COSTS.md](docs/COSTS.md).

## Contribute

Issues and pull requests are welcome. Use made-up data only: never attach a real statement.

```bash
npm ci
npm run dev
```

Before a pull request:

```bash
npm run typecheck && npm run lint && npm test && npm run build
```

Change `docs/ARCHITECTURE.md` first if you change how parts fit together. Interface text goes through
`src/lib/i18n*`, in Ukrainian, English and Polish. Commit messages follow
[Conventional Commits](https://www.conventionalcommits.org).

## Licence

[MIT](LICENSE)
