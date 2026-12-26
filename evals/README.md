# Evals

Does a change to the MCP tools or prompts make the assistant better? Run the same synthetic data against the version before and after, and compare.

```bash
npm run eval -- run --ref main --label before --short
npm run eval -- run --folder . --label after --short
npm run eval -- compare before after
```

`--ref` takes any git ref, `--folder` a working copy. Each version is built once into `~/.cache/pfa-evals` and started with an empty temporary `DATA_DIR`, its clock set to 2026-12-10; each attempt gets a new synthetic user and a personal MCP token. Results go to `evals/results/<label>/` (`report.md`, `results.jsonl`, one transcript per attempt).

**Agent.** Claude Code headless with Sonnet 5.6 on your subscription (no API key): only our MCP server, no built-in tools, no settings or memory, an empty folder. A run is aborted if anything else is visible to it. Set `CLAUDE_CODE_EXECPATH` to a current `claude` and sign in first (`claude auth login`, or `claude setup-token` for unattended runs).

**Suites** (`--suite analytics|import|all|actions`)

- `analytics`, two tiers. *Basic*: 93 direct questions about five tidy households. *Hard*: 87 questions as people ask them ("why do I have less although I earn more?"), some as conversations of 2-3 turns, about three untidy households: raw bank wording, gateways hiding the shop, own top-ups and paybacks the app has not linked, a company account, a missing month, an unfinished one, planned rows. True answers are sums over the households' own rows, not the app's code. Graded: figures with tolerance, yes or no, months, names, required caveats, honest "cannot tell".
- `import`: 95 cases over 34 statement layouts (CSV, TSV, XLS, XLSX, HTML-XLS, PDF): local shops and saved rules, second and third imports, five banks at once, a year in one file, instructions in the person's own words. **The main figure is cases fully correct**; the weighted share comes second. Asking who a person or an unknown shop is costs nothing. The layouts are imitations: check them against a real export before trusting one bank's score.
- `actions` (by name only, for versions whose tools can change data): 27 requests such as recategorise, make a rule, undo, delete a period, move a row. Graded on the exports before and after: done, and nothing else moved.

**Without a model** (seconds, free): `--agent fake` is a scripted agent that answers from the truth (it must score 100%), `fake-wrong` and `fake-nonsense` must not. `--agent builtin --suite import` types in what a perfect reader would see and does nothing else, which measures the app's own duplicate, transfer, refund and category code. The app has no reader of its own for an unknown layout, so reading itself is only measured with an agent.

**Running.** `--short` takes 15 cases per suite (analytics: hard tier only), one attempt each; the full run takes every case 3 times (`--reps`). `--parallel 3`, `--max-runs` caps the attempts of one command, `--only id,id`, `--with-files` also gives the import agent the files and the Read tool. Run the same command again to resume. Only outages are retried, and are counted apart.

**Reading results.** Score is the share of weighted checks passed, with a 95% bootstrap interval over cases. Tokens, seconds, tool calls and words per answer are reported and compared case by case too. `compare` pairs the versions case by case and says **better**, **worse** or **cannot tell** (interval includes zero, or fewer than 10 cases). About 30% of cases are held out by a hash of their name: reports give only their totals. While improving, do not open `transcripts/heldout/` or look up those cases (`list` shows which they are). Use the full run to accept a change.

**Changing the evals.** Cases are in `analytics/questions.ts`, `analytics/hard.ts`, `import/cases.ts` and `actions/cases.ts`; `import/draft.ts` is the only code that knows the app's draft routes. After any change run `npm run test:evals` (not part of `npm test`) and compare only results produced by the same evals.
