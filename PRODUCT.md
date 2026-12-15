# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

A small team of investment analysts tracking their own/prop capital's investment theses, primarily in Indian small/mid-cap equities. Multi-user by design, not single-player: roles are `admin`, `read_write` (shown as "Analyst") and `read_only`, plus a read-only guest preview without an account, with shared visibility across the team rather than per-analyst siloed data. Not managing external client money - this is a personal/prop discipline tool, not a compliance-facing system.

## Product Purpose

A shared, structured decision log where multiple analysts track companies, log ongoing performance against pre-committed invalidation conditions ("kill triggers"), record guidance/notes on specific parts of a thesis, and store other structured supporting data (e.g. shareholding patterns) - all in one place, replacing scattered spreadsheets and notes. Success is dual: (1) better real-time investing discipline for the team today, and (2) the accumulated structured data is usable later to fine-tune (SFT) a model on investment decision-making - this is a named product goal. The old export feature was removed in October 2026, so today the app only captures the data; there is no export.

## Positioning

Not just a data store - every thesis is captured in a deliberately falsifiable, structured shape (kill triggers with severity/thresholds, Premise-to-Conclusion reasoning chains, append-only version history that can never be retroactively edited) specifically because that same structure is what makes the accumulated data usable to fine-tune a model later, not merely readable by a human. A spreadsheet or a Screener.in-style tracker gives you data; this gives multiple people a shared, versioned, queryable decision log built for daily use AND downstream ML training from the same structured capture - a spreadsheet or generic tracker cannot honestly make the second claim.

## Investment Focus

Set by the user on 15 Dec 2026. Use it to judge which research and product ideas matter most.

- Market cap: Rs 1,000 crore to Rs 20,000 crore.
- What we look for: high growth, momentum and good margins.
- The breakout scanner's "Focus scan" preset applies all of this at once. Elsewhere it is a focus, not a filter: the market cap list starts at Rs 500 crore, the breakout scanner stops at
  Rs 20,000 crore, and its lowest band is Rs 500 to 2,000 crore, so only the Focus scan uses the exact range.
- Agreed thresholds: sales growth above 30% and profit growth above 20% a year over 3 years, operating margin 15% or more,
  Stage 2 and ahead of the Nifty 500 over 6 months. They live in `web/src/lib/valuation/focusScan.ts`.
  Ask before changing them.

## Operating Context

Indian small/mid-cap equity research. INR is the default currency. Companies are classified against a controlled taxonomy (broad_industry > specific_niche) and one of five operating models (factory, subscription, money_lending, retail_stores, services), each with its own metric registry. Review cadence is quarterly (period format like `FY26Q1`). Status (on_track/watch_closely/broken) can be proposed by a rule engine or an AI reviewer but always resolves through human review, with overrides requiring a written rationale. Guidance notes attach to one of the thesis's fixed structural blocks (the business, growth engine, kill triggers, etc.) or a company generally. Extra structured data (e.g. peer comps) lives in fully user-defined custom tables, not fixed schemas.

## Capabilities and Constraints

One SvelteKit app (Svelte 5, TypeScript, Drizzle, PostgreSQL 16) in `web/`, plus a Python document service in `services/concall/`. It runs in Docker on the team's own server at https://thesistrack.unwavering.in. `docs/SYSTEM.md` is the technical reference; do not repeat its details here.

Five modules: Thesis, Valuation, Markets, Filings and Alerts.

- Thesis history (`thesis_versions`) and buy/sell decisions (`position_decisions`) are append-only, enforced by database triggers. A version can never be edited. The only way to remove one is an admin deleting the whole company.
- Pages show stored data. Outside sources are called only by scheduled jobs or an explicit button.
- Metrics, taxonomy and custom table columns are extended by adding rows, not code.
- AI output is advisory and validated. It never sets a thesis status.

## Brand Commitments

The name is "ThesisTrack", as shown in the app and the browser tab. Older documents say "Thesis Tracker". There is no separate logo file; the header uses a square blue "T" mark.

## Evidence on Hand

`docs/SYSTEM.md` describes what exists today and `docs/user-guide.md` is the guide for analysts. `BUILD_PLAN.md` is history. No testimonials, case studies or marketing content exist, and none should be invented.

## Product Principles

- Structure pays off twice: every thesis field is captured in a shape rigorous enough to both discipline the analyst's own decision-making today and serve as clean SFT training data later - never trade structure away for faster typing.
- Human judgment overrides automation, but must leave a reason: the rule engine and AI reviewer inform status, never silently set it; every override requires a written rationale.
- Nothing is retroactively rewritten: thesis versions are permanent once written - the audit trail is the product, not an afterthought.
- Extend the data model without code changes wherever possible: metric registry, taxonomy, and user-defined custom tables all follow "add a row, not a migration."
- Multi-user by design: the team, not an individual, tracks companies together, with shared visibility gated by role rather than by owner.
