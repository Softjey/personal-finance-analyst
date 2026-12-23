# Account Balance Analyzer

Upload bank statements and see where your money goes: balances, spending by category, trends, refunds,
several currencies. No sign-up. Ukrainian and English.

```bash
npm install
npm run dev -- -p 3100
```

Requires Node.js 24+. Data stays in `./data` (one SQLite file per user). Settings: [.env.example](.env.example).
Design: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Licence: MIT.
