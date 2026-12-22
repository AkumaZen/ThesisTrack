# Project Memory

Updated 2026-12-14. Single continuity record, kept by the main session. Historical references, loaded only as relevant: `harness/memory/STATE.md`,
`harness/memory/decisions.md`, `harness/memory/gotchas.md`. Do not treat old records as current task queues.

## Architecture and constraints
- Thesis Tracker: team Indian-equity research app. Thesis `/`: 7-pillar theses, append-only
  versions, kill triggers, reviews and decisions. Valuation tools under `/valuation/*`.
- Single SvelteKit/Svelte 5 runes/TypeScript app in `web/`; Drizzle migrations `web/drizzle/`;
  APIs `web/src/routes/api/`; valuation logic `web/src/lib/valuation/`.
- Postgres 16: thesis tables `public`, valuation tables `valuation`. Hosting (since 2026-12-14 branch
  claude/thesistracker-vps-migration-4d0555): Bluehost VPS 129.121.184.229 in Docker (web adapter-node,
  concall, postgres, caddy, cron), /home/deploy/projects/thesistrack, user deploy. Push to master = CI, GHCR images by SHA,
  automatic deploy (no approval click), deploy/deploy.sh (migrate, health, auto rollback). Runbook
  deploy/README.md. Neon and Vercel to be shut down after VPS verification. Auth `tt_session`, roles
  admin/read_write/read_only.
- Page views read stored prices; Angel One refresh jobs batch 50. Master Tracker research uses
  `services/concall/` Python container (`CONCALL_INTERNAL_URL`), Screener financials and OpenAI `gpt-5.6-luna`.
- Neo-brutalist CSS: `web/src/routes/layout.css`, `web/src/lib/styles/shell.css`; valuation styles
  scoped `.vd`; fit 390px phones. No em dashes; no unnecessary abstractions or dependencies.
- `thesis_versions`/`position_decisions` append-only. Never edit applied migrations. Apply required
  production migrations before deploying dependent code. Explicit approval for destructive work,
  deployment, irreversible migrations and production writes. Preserve unrelated changes and secrets.
  `.production.env` is stale Aiven configuration. Commit messages: no AI
  co-author line and no em dashes (user's global rule).

## Completed and established behavior
- Thesis/valuation unified; Master Tracker shipped; mobile fit and batched prices implemented.
  merge-valuation, scorecard, scanner-universe and HFCL document fix merged/deployed.
- HFCL downloader accepts nseSymbol/isin/documentLinks; sources Screener, NSE, then BSE; reports
  short failed-source reasons. Forced-BSE-403 live test retrieved HFCL transcripts/decks via Screener.
  Production browser verification remains pending.
- Announcement alerts live: personal `/valuation/tracking`, NSE polling, AI summaries, Web Push.
  `/api/cron/announcements` bearer CRON_SECRET called every minute by cron-job.org; also tops up
  market feeds within budget. Core: announcements.ts, server/announcementJob.ts, server/webPush.ts.
- StockScans round live (master f77b37f plus TO DO commit): results/tags, insider/SAST, corporate
  actions/deals/shareholding, presets/lists/alert rules/saved scans, returns/breadth, concalls/red flags.
  Neon migrations 0022-0032 applied; 0029 absent. Scan alerts share server/notify.ts.
- Concall guidance bases: growth_pct, level, margin_pct, margin_change_pp; contraction negative;
  PROMPT_VERSION 2. ConcallPanel hidden outside Master Tracker. Analysis nav near 1280px limit.
- DB-backed Vitest seeds taxonomyFixture.ts; fresh local migrations 0000-0032 previously yielded
  1066 passed/5 skipped. Signed-in mobile overflow previously 70/70 plus 8 concall routes.
  Stage scanner preset selection switches to All stage tab. These are historical, not current checks.
- market-story-post deck spec locked (~/.claude skill): palette #FFFFFF/#0A0A0A/#F4F4F5 + only accent #2563EB,
  3 fonts, hard 4-6px shadows, no gradients/tints/radius; enforced by `story.py check` (run by png/build).

## Nav and declutter round (2026-10-20, uncommitted on feat/breadth-50dma)
- Nav is 5 modules in `web/src/lib/modules.ts` (Thesis, Valuation, Markets, Filings, Alerts); URLs
  unchanged. Lists/scans/settings are not tabs; Settings and admin Sector baskets live in the account menu.
  "New" badges removed; PushPrompt shows only on Alerts pages. `/export` and its API/exporter removed.
- Lists merged into watchlist sections by migration 0034 (`0034_merge_team_lists_into_sections.sql`):
  production must apply 0034 BEFORE deploying the dependent code.
- Declutter conventions: one-sentence subtitle, long help in a `calm-disclosure` "How this works";
  one-row filters, extras under "More filters"; maintenance actions under a "Data" disclosure or quiet
  `calm-btn` at toolbar end; row actions text-style; fewer borders. Shared classes (calm.css removed) all in
  `web/src/routes/layout.css`: `calm-btn`, `calm-disclosure` (+`-body`), `calm-toolbar`/`calm-end`,
  `calm-field`, `calm-more`, `calm-data`, `calm-meta`, `calm-flat`. Thesis `+page.ts` loads pass their
  own `fetch` to `$lib/api` (optional last arg), avoiding SvelteKit window.fetch warnings.
- Master Tracker: quarters without guidance are a checkbox strip, quarters with guidance stack,
  superseded versions under "Earlier versions"; e2e spec updated accordingly. Run Playwright e2e
  exclusively (port 5179 and web/test-results collide across workers).

## Active product work and unresolved decisions
- `feat/breadth-50dma` NOT merged/deployed: `/valuation/breadth` 50/200 DMA percentage-below chart,
  6M/1Y/All, DmaBreadthChart.svelte. Migration 0033 adds breadth_closes arrays/status and
  market_breadth_dma aggregates. Angel NSE EQ universe (BE fallback), funds excluded;
  history 2024-03-01, display 2025-04-01; denominator uses sufficient closes per stock/day.
- Breadth backfill: server/breadthDmaStore.ts runBreadthBackfill, resumable 240s slices at 2/s;
  admin POST /api/valuation/breadth/backfill, /api/cron/breadth-backfill,
  `node scripts/breadth-backfill.mjs`. Daily append in /api/cron/sector-rotation skips weekends,
  marks missed symbols stale. Historical local run: 2678 symbols, 0 failures, 22.6min, 12MB,
  latest 76.3 on Oct19. Production needs approved migration0033 BEFORE merge, then one backfill
  (~6 slices or CLI --base using secret safely). Current-listing survivorship; missed day needs --rebuild.
- User still needs scanner Load missing history, Load missing financials, Load 5-year highs and
  browser checks. Segments require Screener premium. Optional Telegram needs TELEGRAM_BOT_TOKEN,
  TELEGRAM_BOT_USERNAME, TELEGRAM_WEBHOOK_SECRET and setWebhook. Never record secret values.
- Weekend candles in 518/521 production company_growth_series_cache rows; cleanup NOT approved.
- Verify HFCL on Vercel Master Tracker June2026: Screener/NSE documents, concise BSE403 warning.
  Retry/Upload for failed downloads remains open. BSE API403 is a known cloud limitation.
- `feat/guidance-tables-import-redesign` remains unmerged. Rotate leaked Vercel bypass secret.
  Confirm whether 35 production companies with only 2 thesis_scenarios (siddhesh.dige) is expected.

## Verification workflow
- Read `harness/skills/master-tracker-testing.md` before Master Tracker browser work. Live AI tests
  use gpt-5.6-luna only unless user changes instruction. Distinguish mocks from provider coverage.
- From web/: npm run check; npx vitest run <relevant files>; npm run test:tracker (mock desktop/mobile);
  tests/e2e/mobile-overflow.spec.ts. DB tests need local Docker and skip without it. Apply local
  migrations with docker exec -i thesistrack-postgres-1 psql -U thesis -d thesis;
  _prod_migrate.mjs refuses non-production hosts.
- Python: services/concall/.venv/Scripts/python.exe -m unittest test_server test_hints -v from
  services/concall. `npm run build` (adapter-node) works on Windows. Migrations: `npm run migrate`
  (web/scripts/migrate.mjs, public.schema_migrations); fresh DB needs MIGRATE_ALLOW_EMPTY=1.

## Working mode (decided 2026-10-24)
- Opus 5.5 works directly in the main session. The master, executor-medium, executor-low and
  executor-haiku agent definitions were removed on user request (too slow, too many tokens).
  Use built-in subagents only when the user explicitly asks. Older harness notes: git history.
- 2026-11-01: product-review agent removed too, and the project model/effort pin dropped from
  .claude/settings.json; sessions use plain Opus 5.5 from the user-level settings.

## Background runs and unpriced companies (feat/breadth-50dma, Oct 22, not pushed)
- Commits 65cc9b2, 51077a4, 4d75301. Long batch jobs (Refresh all sectors, Load missing history,
  financials, 5-year highs) live in lib/valuation/backgroundRun.svelte.ts + valuationRuns.ts, not in
  panels; leaving the page keeps them running. shell/BackgroundRuns.svelte shows progress, Cancel and
  Open on every page (compact strip under 600px). Full reload or tab close still ends a run.
- Verified locally: check 0 errors, vitest 1182 pass/5 skip twice, Playwright navigation/cancel/mobile.
  Unreproduced flake once: telegram.integration "links the chat with a valid one-time token".
- Test fixes: concall integration mocks aiEnabled; marketIntel trending test uses 20 mentions.
- Prod company import done earlier: +352 added, 1481 updated, 15 deactivated; taxonomy 35 majors,
  197 baskets. Backup JSON kept in that session's scratchpad (not in git).
- 13 active mcap_universe rows have no price source (blank NSE/BSE in the AMFI CSV): merged
  (J.B. Chemicals into Torrent, GSPL into Gujarat Gas, Cigniti into Coforge, Sanghi likely Ambuja)
  or suspended/delisted. Deactivating them is a prod write and NOT approved yet.
- Angel scrip master dropped COLAB, SPELS, RRP, RRPDEFENSE, JAYTEX, SATANIBRG between Oct 19 and 22
  (likely surveillance/suspension); INDLMETER looks like a wrong ticker.

## Guest mode (feat/guest-mode, not pushed)
- Design: "Explore without an account" on /login sets the `tt_guest` cookie; hooks.server.ts maps it to `GUEST_USER` (id 0, role 'guest') only when no real session exists.
- Policy lives in `web/src/lib/guest.ts` (page/API allowlists, locked features, `guestShowcaseTarget`) and `web/src/lib/access.ts`; every guest write is 403, locked pages redirect to `/locked/<key>`.
- Showcase: one flag per listing symbol in `showcase_symbols` (migration `web/drizzle/0037`, renamed from 0035 when merging master), read via `web/src/lib/server/showcase.ts` (30s cache). Non-showcase companies, valuations, notes, team and thesis tables are 404 for guests; lists are filtered.
- Admin toggle: `web/src/lib/components/shell/ShowcaseToggle.svelte` on both company pages, PUT `/api/admin/showcase`.
- Guests never trigger live loads: `web/src/lib/server/guestContext.ts` blocks cross-origin fetch inside guest requests; companyCache and price routes serve stored data or a friendly "sign in to load it" 404.
- UI: guest banner, locked nav, `LockedAction.svelte` ("Subscribers only - coming soon") in place of saving, refresh, AI, team writes; strength prefs not loaded or saved for guests.
- Production: migration 0037 (then numbered 0035) applied 2026-10-25 and a `'*'` row inserted (show every company to guests, user's choice). `'*'` (`SHOWCASE_ALL`) opens all companies incl. future ones; ShowcaseToggle offers "Choose companies instead".
- Guests see no role on the owner chip; one-word names are redacted case-sensitively; the team directory is rebuilt per guest request (no cache).
- Friendly refusals: guest API 403s carry `guest: true` + `GUEST_WRITE_MESSAGE`; `web/src/lib/guestNotice.svelte.ts` wraps fetch for guests and `GuestNotice.svelte` shows a toast with Sign in. Page refusals and unopenable pages go to `/guest/members-only`; `+error.svelte` has a guest card (no status codes). Shared `apiErrorMessage` in `web/src/lib/api.ts` returns '' for guest refusals; valuation panels use `GuestNote.svelte`. `seriesRefresh.ts` stops at the first 403.
- Identity redaction: every guest response passes `redactGuestResponse` (`web/src/lib/server/guestResponse.ts`, pure rules in `guestRedact.ts`, unit-tested): person fields become "Analyst N" by user id (unknown "Team member"), account ids null, `members` emptied, emails/display names in text replaced; `?owner=Analyst N` is mapped back to the email, anything else dropped. Leak probe (116 guest responses) found 0 emails/names. Thesis-page write prompts (Start Your Own Thesis, CustomTables Add/Edit/Delete) are hidden when `session.isReadOnly`.
- Evidence (2026-10-24, local DB): guest/access/guestContext vitest 39 passed; `npm run check` 0 errors; Playwright guest walkthrough 41/41 at 390px with no guest console errors, 401/403 or 5xx; 0 live fetches blocked in the walkthrough (all routes served stored data). adapter-vercel build not run.
- Master agent definition removed on user request; sessions run Opus directly, agents only when asked.

## VPS migration (live since Tue, 15 Dec 2026, master b9ab90e)
- Live at https://thesistrack.unwavering.in (Let's Encrypt through Caddy, http redirects, /api/cron blocked).
- Started on a fresh, empty database (migrations 0000 to 0038). Started once from the server with
  `deploy.sh <sha> --allow-empty`, approved by the user, after GitHub runs 2 to 4 stopped at the empty database.
  Run 4 had "Rollback drill" ticked instead of "First start only". Normal deploys go through GitHub;
  deploys need no approval click (checked: runs 3 to 6 never waited), and the user wants it that way.
  Never send the user to GitHub for a normal deploy: push after their yes, follow it, verify the live site.
- Admins: rohit.negi@unwavering.in and siddhesh.dige@unwavering.in, both must set a password at first sign-in.
  Temporary passwords are in /root/first-logins.txt until the user deletes it.
- Roles: web and concall connect as thesis_app, migrations as owner thesis, thesis_readonly for queries.
- Not done: rollback drill with a healthy previous release, Neon import (quota exceeded; it replaces VPS data, so it
  needs explicit approval), Phase C (audit log, retention), epoch-ms columns to timestamptz, Web Push (VAPID_SUBJECT),
  backups, shutdown of Vercel, Neon and cron-job.org, GitHub variable APP_URL.
- Server folder: every project lives in /home/deploy/projects/<name> (user's rule, 15 Dec 2026; not /opt). Root has the
  shortcut ~/projects. The old /opt/thesistrack link is removed.
- Open: the live `showcase_symbols` is empty (checked 15 Dec 2026), so guests see no companies even after data is added.
  The user's 25 Oct choice was the `'*'` row (all companies). Adding it is a production write and needs a yes.
- Guest sign-in fix (2d96f91) is live and checked: /login is open to guests, all three Sign in links open the form.

## Prices update by themselves (user's request, 22 Dec 2026)
- Users must never have to press Refresh or load anything. Passes run every 10 minutes in market hours, whole-market
  history loads itself after hours, and open sector rotation and Breadth pages follow within a minute (docs/SYSTEM.md 8).
- 21 Dec 2026 was stored as a copy of 18 Dec (1,703 of 1,776 stocks unchanged). StockScans shows different real closes.
  How the copy got in was not proven; a re-dated Angel One quote is the likely cause and is now refused, and the
  repair refetches such days.
- About 30 companies still have no Angel One match (10 BSE codes, 20 tickers), so they show no price.

## Operating plan for Claude (user's document, Phases 1 to 3 approved 15 Dec 2026)
- Phase 1 done: rules and two gates in CLAUDE.md, PRODUCT.md and DESIGN.md corrected, project skills allowed in git.
- Phase 2 done: .claude/quality-standards.md, feature-decisions.md, feature-opportunities.md (3 unresearched ideas).
  No separate project map or strategy file: docs/SYSTEM.md and PRODUCT.md already cover them.
- Phase 3 done: /feature-discovery and /feature-plan in .claude/skills. Plans go in docs/plans/. Diagrams use the
  `thesistrack` profile in ~/.diagram-design/profiles, selected by .diagram-design.
  /feature-discovery was tried on ideas 1 and 2 by following its file: new project skills load only in a new session, so
  calling either command by name is still untested. Gate 1 yes on 15 Dec 2026. Gate 2 yes the same
  day. The Focus scan is built on this branch (docs/plans/1-2-focus-scan.md) and is not deployed. The "(S)" year-label bug is
  fixed too (docs/SYSTEM.md 7.10): never make `monthIndex` accept "(S)", group tables mix stand-alone and group years.
- The live site has no company records, prices or scan results yet (15 Dec 2026); scanner and breadth are empty until loaded.
- Next phases, each needs its own go-ahead: 4 /implement-approved and /visual-qa,
  5 /app-review (its documented skill file never reached git; no run is logged) and /release-review, 6 a trial.
- The user's old master/executor agents in ~/.claude/agents contradict the one-agent rule; their choice to remove.
- The main folder (D:/My Projects/notes-archive/tracker) has uncommitted CLAUDE.md and .gitignore edits. The SSH rules
  from it are now in CLAUDE.md here; expect a small conflict when that folder is updated.
