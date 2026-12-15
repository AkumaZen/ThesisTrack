# Feature opportunities

Ideas that might be worth building. **Being listed here is not approval.** Check `.claude/feature-decisions.md` first.

Status moves in this order: Idea, Researched, Gate 1 approved, Planned, Gate 2 approved, Built. It can also be Rejected or
Parked. Only the user moves an idea past a gate, and that answer goes into the decisions file.

Keep this list short. Bugs and unfinished work do not belong here; they go in `.claude/project-memory.md`.

## Ideas

"Seen in the code" means the gap was confirmed in the source on the date shown. It does not mean analysts need it solved.

| No. | Idea | Status | Seen in the code (15 Dec 2026) | Still unknown |
| --- | --- | --- | --- | --- |
| 1 | Select the user's exact range, Rs 1,000 to 20,000 crore, in the breakout scanner | Idea | One band at a time; the lowest is Rs 500 to 2,000 crore (`mcapUniverse.js`, `scannerFilters.ts`) | Whether companies from Rs 500 to 1,000 crore should stay visible elsewhere |
| 2 | One screen that combines growth, momentum and margins | Idea | The scanner applies one preset at a time. "Growth + Stage 2" joins growth and price stage but not margins; "OPM expansion" covers margins alone (`presetScans.ts`, scanner page) | What "high growth" and "good margins" mean in numbers, and whether margin level or margin improvement matters |
| 3 | Bring back the training-data export | Idea | Structured theses are still captured, but the export was removed in October 2026 | Whether it is wanted now, and whether there is enough data for it |

Ideas 1 and 2 overlap and should be researched together.

## How to look for more

Follow what an analyst does, and ask where they must leave the app or rely on memory. This shows what exists today, not
how well it works.

| Analyst step | Where it happens now |
| --- | --- |
| Find companies | Breakout scanner, saved scans, sector rotation, results |
| Understand the business | Thesis sections, segments, company filings |
| Study past performance | Company valuation page, compare, red flags |
| Judge management | Master Tracker, concalls, insider trades |
| Understand the industry | Sector pages, compare |
| Value it | Bear, base and bull cases, reverse DCF |
| Record the thesis and what would break it | New company, kill triggers |
| Watch for change | Alerts, announcements, review queue |
| Decide and learn | Buy and sell decisions, close out, scorecard |

## Proposal template (Gate 1)

Copy this below when an idea has been researched. Keep it to what changes the decision.

1. Problem, who has it, and the decision it affects
2. What ThesisTrack does today, and the gap
3. Evidence, with source, date and how far to trust it
4. The case against, and other explanations
5. What would improve, and how we would notice
6. Data needed, and whether we can get it reliably and legally
7. Effort, running cost, speed, privacy and upkeep
8. Risks, confidence, and what is still unknown
9. Recommendation
10. The question: is this worth solving, and should I prepare a detailed plan?

Sources that repeat the same original count as one. Look for the failure cases, and say what would change the conclusion.

## Researched proposals

None yet.
