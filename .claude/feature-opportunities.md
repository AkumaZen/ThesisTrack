# Feature opportunities

Ideas that might be worth building. **Being listed here is not approval.** Check `.claude/feature-decisions.md` first.

Status moves in this order: Idea, Researched, Gate 1 approved, Planned, Gate 2 approved, Built. It can also be Rejected or
Parked. Only the user moves an idea past a gate, and that answer goes into the decisions file.

Keep this list short. Bugs and unfinished work do not belong here; they go in `.claude/project-memory.md`.

## Ideas

"Seen in the code" means the gap was confirmed in the source on the date shown. It does not mean analysts need it solved.

| No. | Idea | Status | Seen in the code (15 Dec 2026) | Still unknown |
| --- | --- | --- | --- | --- |
| 1 | Select the user's exact range, Rs 1,000 to 20,000 crore, in the breakout scanner | Gate 2 approved | One band at a time; the lowest is Rs 500 to 2,000 crore (`mcapUniverse.js`, `scannerFilters.ts`) | Whether companies from Rs 500 to 1,000 crore should stay visible elsewhere |
| 2 | One screen that combines growth, momentum and margins | Gate 2 approved | The scanner applies one preset at a time. "Growth + Stage 2" joins growth and price stage but not margins; "OPM expansion" covers margins alone (`presetScans.ts`, scanner page) | What "high growth" and "good margins" mean in numbers, and whether margin level or margin improvement matters |
| 3 | Bring back the training-data export | Idea | Structured theses are still captured, but the export was removed in October 2026 | Whether it is wanted now, and whether there is enough data for it |

Ideas 1 and 2 were researched together; the proposal is at the end of this file.
Their plan is `docs/plans/1-2-focus-scan.md`. Gate 2 was approved on 15 Dec 2026.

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

### Ideas 1 and 2: a focus screen for growth, momentum and margins (15 Dec 2026)

Waiting for the user's Gate 1 answer. The case against is self-critique, not independent confirmation.

**Question set beforehand:** does the user's focus cut the market to a list an analyst can work through, and is
ThesisTrack the right place for it? Yes, if one rule set gives a workable list that existing tools cannot produce in the
app. No, if another tool already does it well enough, or the list is too long, too short or unstable.

**1. Problem.** An analyst choosing what to research next cannot ask for "my range, growing, in an uptrend, with good
margins" in one step.

**2. Today.** The scanner takes one size band and one preset at a time (`scannerFilters.ts`, scanner page). It stores yearly
and quarterly operating margin, but no preset tests the margin level, only its improvement (`fundamentals.ts`). The live site
holds no company records, price history or scan results yet (checked 15 Dec 2026), so every scan there is empty.

**3. Evidence.**

Counts from StockScans on 15 Dec 2026, market cap Rs 1,000 to 20,000 crore. Good for size, but its formulas were not checked
against ours.

| Rule | Companies |
| --- | --- |
| Range only | 1,250 (our own list has 1,133, on average market cap to June 2026) |
| Growth: sales and profit both up 15% a year over 3 years | 320 |
| Momentum: ahead of the Nifty 500 over 6 months and above the 200-day average | 406 |
| Margin: operating margin 15% or more | 593 |
| **All three** | **62** |
| Growth and momentum, with quarterly margin better than a year ago instead | 84 |
| Stricter: sales 20%, profit 25%, 10 points ahead of the index, margin 20% | 22 |

The list moves. The same rules gave 93 companies on 15 Sep 2026; 45 of those remain today, 48 left and 17 are new.

Published research, read as abstracts and search summaries, not full papers:
- Momentum has been documented in India, driven by past winners (Maheshwari and Dhankar, Journal of Advances in Management
  Research, https://ideas.repec.org/a/eme/jamrpp/jamr-11-2015-0081.html). An older study cited in the same search found
  insignificant momentum profits for India, so the evidence is mixed.
- Momentum can fall hard in rebounds after market declines (Daniel and Moskowitz, 2016, https://www.nber.org/papers/w20439).
- Past profit growth says little about future profit growth, while sales growth persists somewhat (Chan, Karceski and
  Lakonishok, 2003, US data, https://www.nber.org/papers/w8282).
- Nothing found tests this combination in this size range. It is a way to choose what to study, not a signal to buy.

**4. Case against.**
- StockScans already has close matches, such as "Super Growth Scan", "Techno Funda" and "Turbo Surge", and accepts custom
  rules. Using it costs nothing to build.
- Choosing on past growth can favour companies at their peak. On today's list, 25 of 62 trade above 50 times earnings.
- One margin cut-off favours some industries. Hotels, property and hospitals pass easily; good distributors never will. For
  lenders, operating margin does not mean the same thing.
- A low base distorts growth: one company on the list shows sales growth of 1,864% a year.

**5. What would improve.** Shortlisting in one step, inside the tool where the thesis, valuation and alerts live. Saved scans
already alert on new matches, so the same rules could report who joined. We would notice if analysts open companies from this
screen and start a thesis or valuation from them.

**6. Data.** No new provider. Prices come from Angel One and financials from Screener, as now. Both must first be loaded on the
new server. Screener requests are spaced 0.8 seconds apart, so 1,133 companies take at least 15 minutes.

**7. Effort, smallest version.** Let several presets apply together, accept a market cap range, and add a margin-level preset
that leaves out lenders. It reuses existing calculations. Saved and shared scans store one preset today, so old ones must keep
working. No new running cost beyond loading and refreshing data.

**8. Confidence.** High that the gap exists and that the data can be obtained. Medium on usefulness: no analyst has been asked
how they shortlist today. Unknown: the user's own thresholds, and whether StockScans already meets the need.

Choices that belong to the user, if this goes ahead:

| Choice | Options | Consequence |
| --- | --- | --- |
| Growth | 15% and 15%, or 20% sales and 25% profit | The stricter full set gives 22 companies, not 62 |
| Margin | Level, improvement, or either | Level favours certain industries; improvement finds turnarounds |
| Momentum | 6-month lead with 200-day average, or Stage 2 | Stage 2 reuses the scanner's own rule; its count is not measured |

**9. Recommendation.** Worth solving, in the smallest version, after the live site has data. Do nothing instead if the user is
happy to shortlist in StockScans and add companies by hand. What would change this: analysts saying StockScans is enough.

**10. Gate 1 question.** Is this worth solving, and should I prepare a detailed plan?
