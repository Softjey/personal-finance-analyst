# Self-hosting

One process and one folder of SQLite files. There is no separate database server and no cron job.

## Settings

Put them in `.env` in the project folder. [.env.example](../.env.example) lists all of them. All are
optional; the ones you are most likely to need:

| Variable | Meaning |
| --- | --- |
| `AI_PROVIDER`, `AI_MODEL`, `AI_API_KEY`, `AI_BASE_URL` | Your AI model, see the [README](../README.md#bring-your-own-ai-model) |
| `DATA_DIR` | Where the data lives. Default `./data`. Docker always uses the `data` volume |
| `APP_URL` | The address people type, e.g. `https://balance.example.com`. Needed behind a proxy and for MCP |
| `COOKIE_SECURE` | `0` to sign in over plain `http`. Docker Compose sets `0` for you: set `1` once you serve `https` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Sign in with Google |
| `RESEND_API_KEY`, `EMAIL_FROM` | Password reset by email. In production it also needs `APP_URL` |
| `INACTIVE_ACCOUNT_DAYS` | Delete accounts unused this long. `0` (default) = never |
| `MIN_FREE_DISK_MB` | Refuse new data when the disk has less free. Default `200`, `0` = off |
| `RATES_OFFLINE` | `1` = never fetch exchange rates, use the bundled ones |

Limits (`AI_WEEKLY_TOKENS`, `AI_*_BUDGET_USD`) are off by default. Turn them on if other people use
your key, see [DEPLOY.md](DEPLOY.md#variables).

## Accounts

Everything except the demo needs an account, also on your own copy. Email and password works with no
settings at all. Google sign-in and password reset by email are optional and only offered when
configured: see [DEPLOY.md](DEPLOY.md#google-sign-in-optional). Without email reset a forgotten
password cannot be recovered.

If you used the app before accounts existed, your data is still there: open the site in the same
browser and create an account. Access keys no longer work.

## Docker

```bash
docker compose up -d --build
```

The app listens on <http://localhost:3000> and only on this computer. Use another port with
`APP_PORT=8080` in `.env`. Logs: `docker compose logs -f`. Stop: `docker compose down` (the data stays;
adding `-v` deletes it).

The image runs as the unprivileged `node` user. It starts as root only to take ownership of `/data`.

## Node.js

Needs Node.js 24 or newer.

```bash
npm ci
npm run build
npm start -- -H 127.0.0.1
```

Another port: add `-p 8080`. On Safari, or when opening the app from another device over `http`, set
`COOKIE_SECURE=0`. Use a process manager (systemd, pm2) to keep it running.

## Opening it to others

- Put a proxy with HTTPS in front (Caddy, nginx, Traefik) and set `APP_URL` and `COOKIE_SECURE=1`.
  With Docker on the same machine the proxy reaches `127.0.0.1:3000`.
- The proxy must keep the `Host` header, or set `X-Forwarded-Host` itself and drop the visitor's.
- Set `TRUSTED_IP_HEADER` to a header your proxy **overwrites** with the visitor's address (for
  example `X-Real-IP`). Never name a header visitors can set themselves.
- Turn off response buffering for `/api/chat`, or answers arrive all at once. Allow requests of 31 MB.
- Run exactly one copy. Two processes must not share the data folder.
- Everyone who can open the site can use your AI key. Set limits.

## Backups

Stop the app, copy the data folder, start it again. Copying a running SQLite database can give a broken
copy.

Docker:

```bash
docker compose stop
docker compose cp app:/data ./backup
docker compose start
```

To restore, stop the app, run `docker compose cp ./backup/. app:/data`, and start it.

Node.js: stop the app and copy `data/`.

A backup holds everyone's financial data, including accounts deleted after it was made. Store it like a
password, and delete old copies.

## Updating

```bash
git pull
docker compose up -d --build
```

Without Docker: `git pull && npm ci && npm run build`, then restart. The databases update themselves
when opened. Make a backup first.

## Health check

`GET /api/health` answers `{"ok":true}`, or status 503 when the database cannot be written.
