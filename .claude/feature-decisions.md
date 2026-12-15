# Feature decisions

The user's product decisions and why, newest first. Read this before proposing a feature, so a settled question is not
reopened. Only record what the user actually decided. Technical decisions up to October 2026 are in `harness/memory/decisions.md`.

To add one: date, decision, reason in the user's terms (or "not given"), and the idea number from
`.claude/feature-opportunities.md` if there is one. Record a "no" as carefully as a "yes". If a decision is reversed,
keep the old row and say what replaced it.

## Decisions

| Date | Decision | Reason |
| --- | --- | --- |
| 15 Dec 2026 | Gate 2 yes for the Focus scan plan, `docs/plans/1-2-focus-scan.md`, as written. Deploying and loading live data are separate. | Not given. |
| 15 Dec 2026 | Focus scan thresholds: sales growth above 30% and profit growth above 20% a year over 3 years, operating margin 15% or more, Stage 2 and ahead of the Nifty 500 over 6 months. | Not given. |
| 15 Dec 2026 | Gate 1 yes for ideas 1 and 2: one scanner screen for the focus range, growth, momentum and margins. Prepare a plan. | Not given. |
| 15 Dec 2026 | Investment focus: Rs 1,000 to 20,000 crore market cap, high growth, momentum and good margins. No numeric thresholds set. | The goal is high growth, momentum and good margins. |
| 15 Dec 2026 | New capabilities pass two approvals: the problem first, then the plan. | Claude decides engineering; the user decides product. |
| 15 Dec 2026 | Normal deploys have no approval click in GitHub. Claude still asks before pushing to master. | The user does not want manual steps. |
| 14 Dec 2026 | Start on an empty database. Import the old data later, if it becomes available. | The old database had hit its quota. |
| 25 Oct 2026 | Guests can see every company, read only. | Not given. |
| 20 Oct 2026 | Navigation became five modules. Lists, scans and settings are not tabs. The export page was removed. | Reduce clutter. |

## Earlier decisions that still shape the product

Exact dates are not recorded here; the numbers refer to `harness/memory/decisions.md`.

- Each analyst has their own thesis on a company (ADR-026), and others can read it but not change it (ADR-030).
- Buy and sell decisions are tracked beside the thesis (ADR-024).
- Guidance notes and custom tables are part of the product (ADR-018).
- Named logins with roles (ADR-016), later extended with an admin role.

## Rejected ideas

None recorded yet.
