# Running ThesisTracker on EC2

Branch `ec2-hosting`. Nothing here changes Vercel: the default build still uses adapter-vercel. Setting `ADAPTER=node` at build time produces a standalone Node server in `web/build/`.

Why: BSE blocks Vercel's shared AWS IPs. A dedicated Elastic IP in Mumbai may not be blocked. Check that first (step 1).

## Vercel-specific items and how each is handled

| Item | Where | On EC2 |
|---|---|---|
| adapter-vercel (`runtime: nodejs24.x`) | `web/vite.config.ts` | Stays the default. `ADAPTER=node` picks adapter-node. |
| `export const config = { maxDuration }` | cron/alerts (120), cron/sector-rotation (300), compare (60), master-tracker (300), refresh-batch (120) | Ignored by adapter-node. No platform limit; nginx timeouts are 330 s. |
| `vercel.json` crons | `web/vercel.json` | systemd timers `cron-*.timer` (below). `regions: sin1` is irrelevant. |
| Python Concall function bundling | `web/scripts/package-concall.mjs` | Skipped when `ADAPTER=node`. The server instead spawns `services/concall/internal.py` (existing non-Vercel path in `trackerDocuments.ts`), using `services/concall/.venv`. |
| `env.VERCEL` checks | `db/index.ts`, `hooks.server.ts`, `llm/client.ts`, `masterTrackerProvider.ts`, `trackerDocuments.ts` | Falsy on EC2: Postgres pool max 3 and 30 s idle, no keep-awake hook, in-process schedulers allowed, local Python spawn, no `CONCALL_SERVICE_TOKEN` required. |
| `@vercel/request-context` waitUntil | `hooks.server.ts` | No-op without Vercel (and without a direct, non-pooled DB). |
| `VERCEL_GIT_COMMIT_SHA` | `/api/health` | Falls back to `GIT_COMMIT`, written by `deploy.sh` into `/opt/thesistracker/commit.env`. |
| `VERCEL_URL`, `VERCEL_AUTOMATION_BYPASS_SECRET`, `x-vercel-protection-bypass` | `trackerDocuments.ts` | Vercel branch only. Unused. |
| `/tmp/logs/llm_calls` | `llm/client.ts` | New optional `LLM_LOG_DIR`; the service sets `/var/lib/thesistracker/llm_calls`. |
| PgBouncer, prepared statements | `db/index.ts` | Unchanged. A `-pooler` Neon URL still turns `prepare` off. Keep the pooled URL. |
| Cron auth | `lib/server/cron.ts` | Same `Authorization: Bearer $CRON_SECRET`; timers send it to `127.0.0.1:3000`. |
| Cookie `secure` flag | `login/+page.server.ts` | Uses `url.protocol`; correct because `ORIGIN` is https. |
| File writes | only the LLM log dir | Covered above. |

Not changed on purpose: the 24 h caches live in Postgres, not in memory or on disk, so a long-running process is fine.

## Scheduled jobs

`vercel.json` ran two crons (Hobby: once a day each). They are replicated as systemd timers, same UTC times:

| Endpoint | vercel.json | Timer |
|---|---|---|
| `/api/cron/sector-rotation` | `0 11 * * 1-5` (16:30 IST) | `cron-sector-rotation.timer`, `Mon..Fri 11:00 UTC` |
| `/api/cron/alerts` | `30 9 * * 1-5` (15:00 IST) | `cron-alerts.timer`, `Mon..Fri 09:30 UTC` |

To change the frequency edit `OnCalendar=` in the timer file (for example the four refresh slots in `refreshSlots.ts` as several lines: `OnCalendar=Mon..Fri 04:00 UTC`, `07:00`, `10:00`, `11:00`; or `OnCalendar=Mon..Fri *-*-* 04..10:00/10 UTC` for alerts every 10 minutes in market hours), (verify any expression with `systemd-analyze calendar "<expr>"`), then `sudo systemctl daemon-reload && sudo systemctl restart cron-<name>.timer`.

Important: unlike Vercel, a normal Node server also starts the in-process schedulers (4 price refreshes a day and alert checks every 10 minutes in market hours). The env template sets `DISABLE_BACKGROUND_JOBS=true` so only the timers run and behaviour matches today. If you prefer the in-process schedulers (higher frequency, no timers), delete that line and run `sudo systemctl disable --now cron-*.timer`.

## 1. Check BSE from the box FIRST (5 minutes)

Launch the instance (step 2), SSH in, and before any other setup:

```
sudo apt-get install -y nodejs   # or any Node 20+
node deploy/ec2/bse-check.mjs    # copy the file over if the repo is not cloned yet
```

`OK: BSE returned N announcements` means go on. `BLOCKED ... 403` means stop: try another Elastic IP (release and allocate again), another region, or a non-AWS host. (`research/scripts/bse_fetch.mjs` does the same with more options, but it is not committed.)

## 2. AWS setup

- Region: `ap-south-1` (Mumbai). Neon is in a different region today; ask which Neon region the project uses and, if it is far away (Singapore or US), expect higher DB latency per query than Vercel sin1 had. Moving the Neon project is a separate decision.
- Instance: `t3.small` (2 vCPU, 2 GB) is enough to run: Node ~300 to 500 MB resident, nginx, and the occasional Python Concall run. `npm run build` peaks near 1.5 to 2 GB, so add a 2 GB swap file (below) or build on a `t3.medium` (4 GB). Recommendation: `t3.small` plus swap, 20 GB gp3 disk.
- OS: Ubuntu 24.04 LTS (commands below assume it). Amazon Linux 2023 also works; swap `apt` for `dnf` and the nginx paths.
- Elastic IP: allocate and associate it (BSE decisions, DNS, and the Neon allowlist should all use this stable IP).
- Security group: inbound 22 from YOUR IP only (`x.x.x.x/32`), 80 and 443 from anywhere. No other inbound. Port 3000 is bound to localhost only.
- Node: 24 LTS (Vercel runs `nodejs24.x`; local dev is 24.15). Install from NodeSource: `curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash - && sudo apt-get install -y nodejs`.
- Neon: if the project has an IP allowlist (Settings, IP Allow), add the Elastic IP. Default Neon projects have none.

## 3. Server setup (once)

```
sudo apt-get update && sudo apt-get install -y nginx git curl python3-venv python3-pip certbot python3-certbot-nginx
# swap for builds
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab

sudo useradd --system --create-home --shell /bin/bash thesis
sudo mkdir -p /opt/thesistracker && sudo chown thesis:thesis /opt/thesistracker
sudo -u thesis git clone <repo-url> /opt/thesistracker/app      # use a deploy key or token
sudo -u thesis git -C /opt/thesistracker/app checkout ec2-hosting

# env file: copy names from the Vercel project, set ORIGIN to the final https URL
sudo cp /opt/thesistracker/app/deploy/ec2/thesistracker.env.example /etc/thesistracker.env
sudo chown root:thesis /etc/thesistracker.env && sudo chmod 640 /etc/thesistracker.env
sudo nano /etc/thesistracker.env

# let the deploy user restart the service without a password
echo 'thesis ALL=(root) NOPASSWD: /usr/bin/systemctl restart thesistracker' | sudo tee /etc/sudoers.d/thesistracker

cd /opt/thesistracker/app/deploy/ec2
sudo cp thesistracker.service cron-*.service cron-*.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable thesistracker cron-sector-rotation.timer cron-alerts.timer
sudo -u thesis bash deploy.sh ec2-hosting       # builds, starts the service, prints the health result
sudo systemctl start cron-sector-rotation.timer cron-alerts.timer
```

The first deploy fails the health check if `/etc/thesistracker.env` is incomplete; read `journalctl -u thesistracker -n 50`.

nginx:

```
sudo cp deploy/ec2/nginx-thesistracker.conf /etc/nginx/sites-available/thesistracker   # edit server_name
sudo ln -s /etc/nginx/sites-available/thesistracker /etc/nginx/sites-enabled/ && sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
```

TLS (after DNS points at the Elastic IP): `sudo certbot --nginx -d tracker.example.com --redirect -m you@example.com --agree-tos`. Renewal is automatic (`systemctl list-timers | grep certbot`; test with `sudo certbot renew --dry-run`).

## 4. Environment variable names

Sourced from `$env/dynamic/private` and `process.env` in the code. Values come from the Vercel project; never commit them.

- Required: `DATABASE_URL` (Neon pooled URL), `JWT_SECRET`, `CRON_SECRET`, `ORIGIN` (adapter-node, public https URL).
- Scripts and links: `API_KEY`, `APP_BASE_URL`.
- Prices: `ANGEL_API_KEY`, `ANGEL_CLIENT_CODE`, `ANGEL_PIN`, `ANGEL_TOTP_SECRET`.
- LLM and Master Tracker: `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `OPEN_AI_KEY` (or `OPENAI_API_KEY`), `OPENAI_MODEL`, `SCREENER_MCP_URL`, `SCREENER_MCP_TOKEN`, `SCREENER_MCP_COMMAND`, `SCREENER_MCP_ARGS`, `CONCALL_SERVICE_URL`, `CONCALL_SERVICE_TOKEN` (not required on EC2).
- Alert email: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `ALERT_EMAIL_TO`, `ANALYST_NAME`.
- Server tuning: `DISABLE_BACKGROUND_JOBS`, `LLM_LOG_DIR`, `GIT_COMMIT` (set by deploy).
- Test only, leave unset: `MASTER_TRACKER_TEST_MODE`, `MASTER_TRACKER_LIVE_TEST_MODE`.
- Vercel pull masks the `ANGEL_*` values as "[SENSITIVE]", so copy those from their original source, not from `vercel env pull`.
- Set by the service file: `NODE_ENV`, `HOST`, `PORT`, `PROTOCOL_HEADER`, `HOST_HEADER`, `ADDRESS_HEADER`, `XFF_DEPTH`, `BODY_SIZE_LIMIT`.

## 5. Test before cutover

On the box, then from your laptop using the Elastic IP (or a temporary hostname):

- `curl http://127.0.0.1:3000/api/health` returns `status ok` and the commit.
- `curl -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3000/api/cron/alerts`.
- `systemctl list-timers 'cron-*'` shows both next runs. Trigger one with `sudo systemctl start cron-alerts.service` and read `journalctl -u cron-alerts`.
- Log in, open a company page, run Refresh, run a Master Tracker analysis (checks the Python venv and the 300 s path), and re-run the HFCL guidance check with BSE.

## 6. Cutover

1. Lower the DNS TTL to 60 s a day ahead.
2. Keep Vercel deployed and running. Do not delete it.
3. Both hosts share one Neon DB, so there is no data migration. Turn off Vercel crons before or at cutover to avoid double refreshes: in the Vercel project either remove the crons from `web/vercel.json` on master (a master deploy, needs your approval) or accept one overlapping day.
4. Point the domain's A record at the Elastic IP, run certbot, confirm login works over https.
5. Watch for a few days. Rollback is switching the DNS record back to Vercel.
6. When stable: merge `ec2-hosting` into master (safe, the default build is still Vercel; a master push deploys Vercel, so get approval), then optionally enable deploy-on-push (below) and retire the Vercel project.

The domain: this runbook assumes you own a domain and can edit its DNS. If the site currently lives on a `*.vercel.app` address, you need a real domain for TLS on EC2 (certbot cannot issue for vercel.app).

## 7. Deploying updates

- By hand: `ssh thesis@<ip>` then `bash /opt/thesistracker/app/deploy/ec2/deploy.sh` (branch `master` by default; pass another branch, or a full 40-character commit SHA, as the argument).
- It keeps the previous build in `web/build.prev`, restarts, runs the health check, and restores the previous build by itself if the check fails. Manual rollback: `deploy.sh --rollback`.
- Database migrations are NOT run by the script or by GitHub Actions (applied by hand via `web/_prod_migrate.mjs`, see STATE.md). Apply them before deploying code that needs them.

### Automatic deploys from GitHub Actions

- `.github/workflows/ci.yml` runs on every push and pull request: svelte-check and the full Vitest suite against a `postgres:18` service (all `web/drizzle/*.sql` files applied in order, then `web/tests/ci-seed.sql` for the taxonomy rows), and the Python unit tests.
- `.github/workflows/deploy.yml` runs when CI succeeds for a push to `master` (or by hand with `workflow_dispatch`, input `ref`). It SSHes to the server and runs `deploy.sh` for the exact commit CI tested, then polls `EC2_HEALTH_URL` until `/api/health` reports that commit (3 minutes at most). Runs are serialised (`concurrency: deploy-production`).
- `.github/workflows/rollback.yml` (manual only) runs `deploy.sh --rollback` and waits for a healthy `/api/health`.
- Both deploy workflows use the GitHub Environment `production` (create it under Settings, Environments; add required reviewers there if you want an approval before each deploy).

Settings, under Settings, Secrets and variables, Actions (or on the `production` environment):

| Kind | Name | Value |
|---|---|---|
| Secret | `EC2_HOST` | Elastic IP or DNS name of the server |
| Secret | `EC2_USER` | SSH user, normally `thesis` |
| Secret | `EC2_SSH_KEY` | Private key (full PEM text) whose public half is in that user's `~/.ssh/authorized_keys` |
| Secret | `EC2_KNOWN_HOSTS` | Output of `ssh-keyscan -t ed25519 <EC2_HOST>`, checked against the fingerprint shown on the server (`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`). Host checking is strict. |
| Variable | `EC2_DEPLOY_ENABLED` | `true` to turn deploys on (anything else skips the job) |
| Variable | `EC2_HEALTH_URL` | Public URL, for example `https://tracker.example.com/api/health` |

Server prerequisites:

- The deploy user can run `deploy.sh` and `sudo systemctl restart thesistracker` without a password (the sudoers line in section 3; on Ubuntu use `/usr/bin/systemctl`).
- A read-only deploy key for this repository is installed for that user, so `git fetch origin` works non-interactively.
- Port 22 accepts connections from GitHub-hosted runners. Their addresses change and are published at `https://api.github.com/meta` (`actions`), so in practice that means port 22 open to the internet with key-only login (`PasswordAuthentication no`), or a self-hosted runner / SSM instead. This conflicts with "22 from your IP only" in section 2.

## 8. Cost (ap-south-1, approximate, on-demand)

- t3.small about 18 USD/month; t3.medium about 36 USD/month.
- 20 GB gp3 about 2 USD; the public IPv4 address (Elastic IP) is charged about 4 USD/month.
- Data transfer out: first 100 GB/month free; this app uses far less.
- Total about 24 USD/month for t3.small. Reserved or savings plans cut it by around 30 to 40 percent. Check current AWS prices; these are estimates.

## 9. What you lose from Vercel and the mitigations

- Preview deployments per branch: keep the Vercel project connected for previews (it builds the default adapter) or test on a second small instance.
- Automatic TLS and CDN: certbot handles TLS; static assets are gzip'd by nginx and are content-hashed. Add CloudFront later if needed.
- Zero maintenance: you now patch the OS. Enable `unattended-upgrades`, keep the SG tight, reboot occasionally. Systemd restarts the app on crashes.
- Autoscaling and multi-region failover: one instance is a single point of failure. Mitigation: keep Vercel as the cold standby (DNS flip), enable an EC2 status-check alarm, and take an AMI snapshot after setup.
- Observability: use `journalctl -u thesistracker -f`; add CloudWatch agent if wanted.
- The Python Concall function is now a child process of the Node server on the same 2 GB box, not a separate function. Large PDF runs raise memory; swap covers it, or use `t3.medium`.
