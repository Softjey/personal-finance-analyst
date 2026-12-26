# Evals

Does a change to the MCP tools or prompts make the assistant better? Run the same synthetic data against the version before and after, and compare.

```bash
npm run eval -- run --ref main --label before --short
npm run eval -- run --folder . --label after --short
npm run eval -- compare before after
npm run eval -- regrade before   # after a grader fix: same replies, no model
```

`--ref` takes any git ref, `--folder` a working copy. Each version is built once into `~/.cache/pfa-evals` and started with an empty temporary `DATA_DIR`, its clock set to 2026-12-10; each attempt gets a new synthetic user and a personal MCP token. Results go to `evals/results/<label>/` (`report.md`, `results.jsonl`, one transcript per attempt).

**Agent.** Claude Code headless with Sonnet 5.6 on your subscription (no API key): only our MCP server, no built-in tools, no settings or memory, an empty folder. A run is aborted if anything else is visible to it. Set `CLAUDE_CODE_EXECPATH` to a current `claude` and sign in first (`claude auth login`, or `claude setup-token` for unattended runs).

**Suites** (`--suite analytics|import|all|actions`)

- `analytics`, reported and compared **by depth**, so it shows where answers break. *L0*: 93 direct questions about five tidy households (full run only). *L1-L6*: 100 cases about three untidy ones (raw bank wording, own top-ups and paybacks the app has not linked, a company account, a missing month, an unfinished one). True answers are sums over the households' own rows, not the app's code.

| Level | Cases | What is asked and graded |
|---|---|---|
| L1 look-up | 9 | one figure or list |
| L2 combine | 18 | several filters, periods or accounts; tables in a requested shape |
| L3 explain | 27 | why something changed: drivers and their sizes, price or count, one-offs, missing data |
| L4 model | 21 | runway, forecasts, "what if": the figure within tolerance, said to be an estimate, a range where asked |
| L5 investigate | 15 | "what am I not noticing?": share of 5-8 planted findings found, their figures, unsupported claims, what matters comes first, advice that respects the person's notes |
| L6 long conversation | 10 | 6 turns with a correction or changed assumption; the final summary must not use the old figures |

  L5 and L6 get twice the turns and time. A model also reads their answers for usefulness and clarity only (rubric in `analytics/judge.ts`); that score is reported apart and never changes pass or fail. Its cost in tokens is not counted in the case.
- `import`: 95 cases over 34 statement layouts (CSV, TSV, XLS, XLSX, HTML-XLS, PDF): local shops and saved rules, second and third imports, five banks at once, a year in one file, instructions in the person's own words. **The main figure is cases fully correct**; the weighted share comes second. Asking who a person or an unknown shop is costs nothing. The layouts are imitations: check them against a real export before trusting one bank's score.
- `actions` (by name only, for versions whose tools can change data): 27 requests such as recategorise, make a rule, undo, delete a period, move a row. Graded on the exports before and after: done, and nothing else moved.

`bash evals/verdict.sh` compares `feat/agent-depth` with `main` on every L4-L6 case and on the memory, duplicate, ambiguity and local-shop imports.

**Without a model** (seconds, free): `--agent fake` is a scripted agent that answers from the truth (it must score 100%), `fake-wrong` and `fake-nonsense` must not. `--agent builtin --suite import` types in what a perfect reader would see and does nothing else, which measures the app's own duplicate, transfer, refund and category code. The app has no reader of its own for an unknown layout, so reading itself is only measured with an agent.

**Running.** `--short` takes 27 analytics cases (every level, mostly L3-L6) and 15 per other suite, one attempt each; `--levels 3,5` picks levels; the full run takes every case 3 times (`--reps`). `--parallel 3`, `--max-runs` caps the attempts of one command, `--only id,id`, `--with-files` also gives the import agent the files and the Read tool. Run the same command again to resume. Only outages are retried, and are counted apart.

**Reading results.** Score is the share of weighted checks passed, with a 95% bootstrap interval over cases. Tokens, seconds, tool calls and words per answer are reported and compared case by case too. `compare` pairs the versions case by case and says **better**, **worse** or **cannot tell** (interval includes zero, or fewer than 10 cases). About 30% of cases are held out by a hash of their name: reports give only their totals. While improving, do not open `transcripts/heldout/` or look up those cases (`list` shows which they are). Use the full run to accept a change.

**Changing the evals.** Cases are in `analytics/questions.ts`, `analytics/levels.ts` (L1-L4, L6), `analytics/investigate.ts` (L5), `import/cases.ts` and `actions/cases.ts`; `import/draft.ts` is the only code that knows the app's draft routes. After any change run `npm run test:evals` (not part of `npm test`) and compare only results produced by the same evals.
