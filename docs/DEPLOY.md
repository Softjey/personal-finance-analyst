# Hosting on Railway

One service built from the `Dockerfile`, one volume at `/data`, one replica. The service settings are
in [.railway/railway.ts](../.railway/railway.ts) (Railway's Infrastructure as Code; `railway.json` is
deprecated and closed to new services).

A volume cannot be shared, so Railway stops the old version before starting the new one: each deploy
has a short gap, and running answers get up to 60 seconds to finish.

## First deploy

1. Fork or use the repository. In a fork, change the repository name in `.railway/railway.ts`. Give
   Railway's GitHub app access to it.
2. Install the [Railway CLI](https://docs.railway.com/cli), then from the project folder:

```bash
railway login
```

```bash
railway init
```

```bash
npm install --prefix .railway
```

```bash
railway config plan
```

```bash
railway config apply
```

3. Set the variables below on the service (dashboard, **Variables**; keys never go into files), and set
   a spend limit in your AI provider's console.
4. Create the public address (`railway domain`, or **Settings → Networking**), put it into `APP_URL`,
   and redeploy. `NEXT_PUBLIC_REPO_URL` is built into the pages, so changing it needs a redeploy too.

`railway config apply` removes what the file does not list. After adding a custom domain or changing
settings in the dashboard, run `railway config pull` and review the difference before the next apply.

Without the CLI, set the same things in the dashboard: deploy from the GitHub repository (the
`Dockerfile` is found by itself), add a volume mounted at `/data`, health check path `/api/health`,
one replica, restart policy "On failure", and the variable
`RAILWAY_DEPLOYMENT_DRAINING_SECONDS=60`.

## Variables

A public site **must** set the allowance, both budgets, the free disk floor and the inactivity period.
Without them anyone can spend your money or fill the disk, and data is kept for ever.

```ini
APP_URL=https://your-app.up.railway.app
NEXT_PUBLIC_REPO_URL=https://github.com/Softjey/personal-finance-analyst
DATA_DIR=/data

AI_PROVIDER=anthropic
AI_MODEL=claude-haiku-5-5
AI_API_KEY=
AI_EFFORT=medium

AI_WEEKLY_TOKENS=1500000
AI_IP_WEEKLY_TOKENS=4500000
AI_DAILY_BUDGET_USD=10
AI_MONTHLY_BUDGET_USD=50

MIN_FREE_DISK_MB=200
INACTIVE_ACCOUNT_DAYS=400
```

| Variable | Required | Meaning |
| --- | --- | --- |
| `APP_URL` | yes | The public address, without a trailing slash. MCP sign-in depends on it |
| `AI_*` model | for AI | Provider, model, key and thinking effort |
| `AI_WEEKLY_TOKENS` | yes | One user's weekly allowance. `0` = unlimited |
| `AI_IP_WEEKLY_TOKENS` | no | The same for all accounts behind one address. Default: 3 times one user's |
| `AI_DAILY_BUDGET_USD`, `AI_MONTHLY_BUDGET_USD` | yes, both | The most the app lets the AI cost per UTC day and month. `0` = no limit |
| `MIN_FREE_DISK_MB` | yes | New data is refused when the volume has less than this free. `0` turns it off |
| `INACTIVE_ACCOUNT_DAYS` | yes | Accounts unused this long are deleted, and `/privacy` says so. `0` = never |

The numbers are estimates, explained in [COSTS.md](COSTS.md). A budget needs a known price: for a model
other than Claude also set `AI_PRICE_INPUT` and `AI_PRICE_OUTPUT` (USD per million tokens), or the
server refuses to start.

Do **not** set `PORT` (Railway does), `COOKIE_SECURE` or `TRUSTED_IP_HEADER`: on Railway the app trusts
`X-Real-IP`, which Railway's edge sets. `RAILWAY_RUN_UID` is not needed: the container takes ownership
of the volume and then drops to an unprivileged user.

## Check after the first deploy

Set your address once:

```bash
SITE=https://your-app.up.railway.app
```

1. Health: `{"ok":true}`.

```bash
curl -s $SITE/api/health
```

2. MCP address: `issuer` must be exactly your `APP_URL`.

```bash
curl -s $SITE/.well-known/oauth-authorization-server
```

3. **A forged `X-Real-IP` is not trusted.** Eleven wrong access keys, each pretending to be another
   address. The output must end in `429`. If all eleven are `404`, either the header is taken from the
   visitor or the per-address limit is off: do not open the site until that is fixed. (This blocks key
   sign-in from your own address for 15 minutes.)

```bash
for i in $(seq 1 11); do curl -s -o /dev/null -w '%{http_code} ' -X POST $SITE/api/account/restore -H "Origin: $SITE" -H 'content-type: application/json' -H "X-Real-IP: 203.0.113.$i" -d '{"key":"wrong"}'; done; echo
```

4. In the browser: load the demo, then in a private window upload a made-up CSV, confirm it and ask one
   question in the chat (this costs a little). Then delete that account in Settings.
5. Redeploy and check that the demo data is still there: the volume is mounted.
6. Logs show no "per-IP AI cap is off" warning, and `$SITE/privacy` states that unused accounts are
   deleted after 400 days.
7. The server does not run as root: in `railway ssh`, `ps -o user,args` shows `node` next to
   `node server.js` (or `next-server`).

## Spending

Real usage is in `app.db` (kept 35 days). Open a shell with `railway ssh` and paste:

```bash
node - <<'JS'
const { DatabaseSync } = require("node:sqlite");
const db = new DatabaseSync("/data/app.db", { readOnly: true });
console.table(db.prepare(`
  SELECT date(created_at / 1000, 'unixepoch') AS day, COUNT(*) AS calls,
         COUNT(DISTINCT user_id) AS users, ROUND(SUM(cost_usd), 4) AS usd
  FROM ai_usage GROUP BY day ORDER BY day`).all());
JS
```

Compare with the provider's console now and then: the app's figures are its own calculation. Railway's
costs (memory, CPU, disk, traffic) are on the project's usage page.

## Backups

`.railway/railway.ts` turns on daily (kept 6 days) and weekly (kept 27 days) volume backups; see them
under the service's **Backups** tab, where you can also restore one. After applying, check that the
schedules are there.

Restoring brings back accounts that were deleted after the backup. Backups can only be restored inside
the same project, and wiping the volume deletes them.

## Updates

Push to `main`: Railway builds and deploys it. A failed build changes nothing. Once it builds, the old
version stops before the new one starts, so open the site after each update. Make a manual backup before
an update that changes the database. To go back, redeploy an earlier deployment from the dashboard.
