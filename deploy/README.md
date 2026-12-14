# Production on the VPS

ThesisTrack runs on one Bluehost VPS (129.121.184.229, Ubuntu 26.04, 1 vCPU, 4 GB RAM, 50 GB)
in Docker. GitHub Actions builds every image; the VPS only pulls and runs them.

```
Internet :80 ──> caddy ──> web:3000 (SvelteKit, adapter-node) ──> postgres:5432 (Postgres 16, volume pgdata)
                                 └──> concall:8000 (Python document service) ──┘
                 cron ──> web:3000/api/cron/*  (Bearer CRON_SECRET)
```

| File | Role |
| --- | --- |
| `docker-compose.prod.yml` | The stack. Postgres has no public port; only Caddy publishes 80. |
| `caddy/Caddyfile` | Reverse proxy. Blocks `/api/cron/*` from outside. HTTPS: see "Domain later". |
| `cron/` | Scheduler image (busybox crond + curl). Schedules in `cron/crontab`, in UTC. |
| `deploy.sh` | Pull, migrate, start, health check, automatic rollback. Called by GitHub Actions. |
| `dc` | `docker compose` with the right env files: `./dc ps`, `./dc logs --tail 50 cron`. |
| `docker-compose.drill.yml` | Breaks the web container on purpose for the rollback drill. |
| `scripts/server-setup.sh` | One-time server setup (root). |
| `scripts/restore-from-neon.sh` | One-time data move from Neon. |

On the server everything lives in `/opt/thesistrack` (owner `deploy`): the files above, `.env`
(secrets, written by hand, chmod 600), `release.env` (current image tag, written by `deploy.sh`)
and `backup/` (dump and row-count reports from the data move).

## Deploy flow

1. Push to `master` (or Actions > Deploy > Run workflow).
2. CI runs (`ci.yml`): type check, Vitest against a Postgres service, Python unittests, build.
3. The three images are pushed to GHCR: `ghcr.io/akumazen/thesistrack-{web,concall,cron}:<commit sha>`.
4. The `production` environment waits for an approval click.
5. Over SSH as `deploy`: copy the files above, log in to GHCR, run `deploy.sh <sha>`:
   pull, start Postgres, `migrate` (applies new `web/drizzle/*.sql`), `up -d`, then poll
   `http://127.0.0.1/api/health` until it reports the new commit (2 minutes).
6. Not healthy: `deploy.sh` puts the previous release back, checks its health, and the job fails.
   A failed migration stops before anything is restarted.

Migrations must stay additive (new tables/columns, `IF NOT EXISTS`), because a rollback runs the
previous app against the already-migrated database.

## One-time setup

1. Generate the GitHub Actions deploy key on your PC (separate from your own `thesis_tracker` key):
   `ssh-keygen -t ed25519 -N "" -C github-actions-deploy@thesistrack -f ~/.ssh/thesistrack_gha_deploy`
2. Server setup (already run once without the key; run again to add it):
   `ssh vps "DEPLOY_PUBKEY='$(cat ~/.ssh/thesistrack_gha_deploy.pub)' bash -s" < deploy/scripts/server-setup.sh`
3. Write `/opt/thesistrack/.env` on the server (as deploy, chmod 600). Names are in
   "Environment" below.
4. GitHub: secrets and the `production` environment (below).
5. Data move (below), then approve the first deploy.

## Environment (`/opt/thesistrack/.env`)

Compose builds `DATABASE_URL` itself; do not put it in `.env`.

Required: `POSTGRES_PASSWORD` (hex only, e.g. `openssl rand -hex 24`), `CRON_SECRET`,
`CONCALL_SERVICE_TOKEN`, `JWT_SECRET`, `API_KEY`, `ANALYST_NAME`, `APP_ORIGIN`
(`http://129.121.184.229` until the domain), `APP_BASE_URL` (same value).

Same as on Vercel, copy the values over: `ANGEL_API_KEY`, `ANGEL_CLIENT_CODE`, `ANGEL_PIN`,
`ANGEL_TOTP_SECRET`, `OPEN_AI_KEY`, `OPENAI_MODEL`, `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`,
`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, and any optional ones you use:
`SCREENER_SESSION_ID`, `SCREENER_MCP_URL`, `SCREENER_MCP_TOKEN`, `TELEGRAM_BOT_TOKEN`,
`TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`,
`SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `ALERT_EMAIL_TO`, `AI_FEATURES`.

Not used any more: `VERCEL_*`, `NEON_DB_URL`, `CONCALL_SERVICE_URL` (the stack sets it empty).

## GitHub settings

Repository > Settings > Environments > New environment `production`:
required reviewers = you; deployment branches = `master` only. Environment secrets:

| Secret | Value |
| --- | --- |
| `VPS_HOST` | `129.121.184.229` |
| `VPS_SSH_KEY` | contents of `~/.ssh/thesistrack_gha_deploy` (the private key) |
| `VPS_KNOWN_HOSTS` | output of `ssh-keyscan -t ed25519 129.121.184.229` (check the fingerprint against `ssh vps ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`) |

GHCR needs nothing: the workflow uses `GITHUB_TOKEN`.

## Data move from Neon (one time, before the first deploy)

The first deploy refuses an empty database on purpose, so restore first:

1. After the merge to master, the Deploy run builds the images and waits for approval. Leave it waiting.
2. On the server as deploy: put Neon's direct connection string (not `-pooler`) in
   `/opt/thesistrack/neon.url`, `chmod 600`.
3. `cd /opt/thesistrack && ./scripts/restore-from-neon.sh 0037 <commit sha>`
   It refuses a database that already has tables, dumps `public` and `valuation` from Neon
   (read-only), restores, prints exact row counts for every table on both sides
   (`backup/counts-compare.txt`) and records migrations through `0037` as applied.
4. `rm neon.url`, then approve the deploy.

## Day to day

- Status: `./dc ps`. Logs: `./dc logs --tail 100 web`, `./dc logs --tail 50 cron`.
- Migration status: `./dc run --rm migrate node scripts/migrate.mjs --status`.
- Manual rollback: `./deploy.sh <previous sha>` (needs `docker login ghcr.io` if the images were pruned).
- Rollback drill: Actions > Deploy > Run workflow > tick "Rollback drill". It must end green with
  "Rollback drill passed".
- psql: `./dc exec postgres psql -U thesis -d thesis`.

## Domain later

Point the domain's A record at the VPS, replace `:80` in `caddy/Caddyfile` with the domain,
uncomment the 443 ports in `docker-compose.prod.yml`, set `APP_ORIGIN` and `APP_BASE_URL` to
`https://<domain>` in `.env`, and set `HEALTH_URL` for `deploy.sh` if port 80 starts redirecting.
Web Push needs HTTPS, so it waits for this step.
