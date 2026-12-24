# AI costs

**Everything here is an estimate made before the app was measured.** The token counts are assumptions
about prompts that are still being written. Replace them with real numbers from `ai_usage` once people
use the app (see "Measuring" below).

## Prices

USD per million tokens, Claude API, checked 2026-12-23 on the
[official pricing page](https://platform.claude.com/docs/en/about-claude/pricing).

| Model | Input | Cache write (5 min) | Cache read | Output |
| --- | --- | --- | --- | --- |
| Haiku 5.5, prompt up to 100K | 0.10 | 0.125 | 0.01 | 0.50 |
| Haiku 5.5, prompt over 100K | 0.50 | 0.625 | 0.05 | 2.50 |
| Sonnet 5.6 | 2 | 2.50 | 0.10 | 10 |
| Opus 5.6 | 4 | 5 | 0.20 | 20 |

The app's copy of this table is in `src/lib/ai/pricing.ts`; `AI_PRICE_*` overrides it.

## Three scenarios

Assumptions: about 9K tokens of system prompt and tool descriptions; effort `medium`, with hidden
thinking counted as output; prompt caching on; no prompt over 100K tokens. The prompt sizes come from
request bodies captured with a fake provider and synthetic statements (about 3.8 characters a token);
thinking and the length of answers and parsers are guesses.

- **First import, 3 statements of unknown formats.** About 12 model calls in one chat turn: list the
  files, one parser per format, the draft, about 400 merchant names in three rounds, and the answer.
  The prompt grows from 9K to about 30K tokens and is sent again on every call, mostly from the cache.
- **Import in a known format, asked for in the chat.** About 4 calls. The interface skips the model
  when every layout is known, which costs nothing.
- **10 questions.** About 3 model calls per question. The conversation grows from 10K to 40K tokens, so
  almost all input is read from the cache.

| Scenario | New input | Cache write | Cache read | Output | Haiku 5.5 | Sonnet 5.6 | Opus 5.6 | Allowance used on Haiku |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| First import, 3 statements | 0 | 30K | 180K | 28K | $0.020 | $0.37 | $0.75 | ~200K |
| Known-format import | 0 | 12K | 30K | 3K | $0.003 | $0.06 | $0.13 | ~33K |
| 10 questions | 0 | 70K | 700K | 25K | $0.028 | $0.50 | $0.99 | ~280K |

Real use can easily be 2-3 times higher: long statements, repeated parser fixes, long answers.

## What "allowance used" means

Users are not charged raw tokens. Each call is converted to tokens of the model's ordinary input price:

`charged = cost of the call / price of one input token`

So on Sonnet 5.6 a new input token counts 1, a cache write 1.25, a cache read 0.05 and an output token 5.
The allowance therefore follows money, and caching makes it last longer. One sentence for the UI is in
`src/lib/i18n/ai.ts` (`ai.allowanceUnit`).

Because the unit is relative to the model, the same `AI_WEEKLY_TOKENS` is worth about 20 times more
money on Sonnet 5.6 than on Haiku 5.5. **Change the budgets together with the model.**

## Recommended hosted settings

```
AI_MODEL=claude-haiku-5-5
AI_EFFORT=medium
AI_WEEKLY_TOKENS=1500000
AI_IP_WEEKLY_TOKENS=4500000
AI_DAILY_BUDGET_USD=10
AI_MONTHLY_BUDGET_USD=50
```

- **Weekly allowance 1.5M:** a full first import plus 10 questions is about 500K, so there is room for
  roughly three times that. On Haiku 5.5 a user who uses all of it costs about $0.15 a week.
- **Per IP 4.5M:** three full users behind one address.
- **Budgets:** a typical first visit costs about $0.05 on Haiku 5.5, so $10 is about 200 new users in a
  day and $50 about 1000 in a month. The monthly figure is the most the app lets the AI cost you; lower
  both if that is more than you want to pay. Someone with about 20 addresses can use up a day's budget,
  which stops the AI for everyone until midnight UTC but costs no more. Also set a spend
  limit in the provider's console: it is the only limit that does not depend on this code.
- **Model:** Haiku 5.5 is chosen for price. Whether it writes parsers reliably enough is not measured. If
  imports often fail, try `claude-sonnet-5-6`; at these settings the monthly budget then covers only
  about 50 first visits, and one user's full allowance is worth $3 a week.

## How limits behave

- Each model call first reserves its worst case (the estimated prompt plus `maxOutputTokens`, 8192 by
  default) and is then settled with the provider's real usage. A call that does not fit is refused, so a
  user may see "limit reached" with a small remainder left.
- A call that is stopped or breaks midway charges the user for the prompt and the output received (at
  least 1000 output tokens). The model may have been thinking unseen, so the budgets keep the whole
  reserved amount. The prompt size is still an estimate: budgets are close, not exact to the cent.
- A user's week starts at the weekday and time the account was created. The per-IP week is rolling.
  Budget days and months are UTC.

## Measuring

`ai_usage` in `app.db` keeps 35 days of calls with real token counts:

```sql
SELECT date(created_at / 1000, 'unixepoch') AS day, COUNT(*) AS calls, SUM(input_tokens) AS input,
       SUM(cache_read_tokens) AS cache_read, SUM(output_tokens) AS output, SUM(cost_usd) AS usd
FROM ai_usage WHERE settled = 1 GROUP BY day;
```
