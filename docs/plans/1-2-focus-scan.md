# Plan: Focus scan (ideas 1 and 2)

Written Tue, 15 Dec 2026. Status: approved at Gate 2 and built on 15 Dec 2026. Not deployed. See "What the build found" at the end.

Gate 1 proposed combining several presets and a market cap range. The thresholds chosen since then make a smaller design
possible: **one new preset, "Focus scan", that holds the whole rule.** Gate 2 is asked for this smaller version.

## Outcome

**Problem.** The scanner applies one preset and one market cap band at a time. Nobody can ask it for companies of
Rs 1,000 to 20,000 crore that have high growth, momentum and good margins together.

**Afterwards.** An analyst picks "Focus scan" once and sees the companies that pass, the figures behind each one, and
which companies could not be judged. They can save it and be alerted when a new company passes.

**How we will notice.** Analysts save the scan and open companies from it. If nobody has after a month, the rule is wrong
or the need was not real. There is no usage tracking today, so this is a conversation and not a report.

**Out of scope.** Combining any presets freely, editing thresholds on screen, ranking or scoring companies, valuation
limits, margin improvement, and any buy or sell suggestion.

## The rule

All four must be true.

| Test | Passes when | Source |
| --- | --- | --- |
| Size | Average market cap is Rs 1,000 crore or more, and below Rs 20,000 crore | AMFI six-month average, to 30 Jun 2026 |
| Growth | Sales grew **more than 30%** a year and net profit **more than 20%** a year, over 3 financial years | Stored Screener yearly statements |
| Margin | Operating margin is **15% or more** in the latest financial year | Same |
| Momentum | The app says Stage 2 (advancing, or a confirmed breakout) **and** the 6-month return is above the Nifty 500's | Stored daily prices |

The growth, margin and momentum answers are the user's, given on 15 Dec 2026. These details are mine and need a look:

- **Banks, lenders, insurers and brokers are left out.** Their operating margin does not mean the same thing.
- **Figures older than 18 months do not count.** A year ending Mar 2026 counts until Sep 2027.
- **No index, no momentum.** The existing "Relative strength" preset falls back to a rank when the Nifty 500 is not stored.
  This rule does not, because "beating the index" cannot be known without it.

**Worked example** (StockScans figures, 15 Dec 2026, if the app also says Stage 2):

| Company | Size | Sales | Profit | Margin | Against Nifty 500 | Result |
| --- | --- | --- | --- | --- | --- | --- |
| Krishna Defence | Rs 2,151 crore | 56.7% | 71.3% | 25.1% | +12.8 points | Passes |
| Dr Agarwals Health Care | Rs 19,319 crore | 26.9% | 29.3% | 27.6% | +26.9 points | Fails: sales growth is not above 30% |
| Choice International | Rs 17,417 crore | 42.2% | 26.3% | 35.3% | +5.6 points | Left out: broker |

**How many to expect.** StockScans finds 23 companies with a close version of this rule, one of them a broker. Our number
will differ and is likely to be lower: Stage 2 also needs the 50-day average above a rising 200-day average, our market
cap is an average and not today's, and Screener rounds the margin to a whole number, so 14.6% reads as 15%.

### When a figure is missing

[Open the decision flowchart](1-2-focus-scan-rule.html). It shows the order of the checks and the three possible answers.
It explains one decision: a known failure beats a missing figure, and only a company that could still pass is listed as
"could not be judged".

| Situation | Result |
| --- | --- |
| Sales growth is 5%, margin is missing | Does not pass. The missing figure cannot change the answer |
| Growth and momentum pass, margin is missing | Could not be judged: no margin |
| Fewer than four yearly statements, or a missing year between them | Could not be judged: no 3-year growth |
| Profit was zero or negative three years ago | Could not be judged: growth from a loss has no percentage |
| Fewer than 200 days of prices | Could not be judged: short price history |
| Latest year ended more than 18 months ago | Could not be judged: old statements |
| Not on the market cap list | Outside the range. Not counted |
| Growth of 1,864% from a tiny base or a merger | Passes, with the real figure shown so the analyst can see it is unusual |

## Journey

| Step | Today | After |
| --- | --- | --- |
| Choose the size | Four bands, one at a time. The lowest starts at Rs 500 crore | Part of the scan |
| Apply growth, margin and momentum | One preset at a time, export each to Excel, match the lists by hand | One choice |
| See why a company is there | Only for the single preset chosen | All the figures in one line |
| Know what is missing | A count for statements only | A list with a reason for each company |
| Come back tomorrow | Repeat everything | Open the saved scan, or wait for the alert |

**On a phone (390 px).** Open Scanner, then pick "Focus scan", first in the preset list. The figures sit under the company
name, because the "Why it matches" column is off-screen on a phone. **On desktop** the figures stay in that column.

The line reads: *Sales +56.7%, profit +71.3% a year (3 years to Mar 2026). Margin 25%. 12.8 points ahead of Nifty 500 over 6 months.*

A separate journey diagram was not drawn. It needs to say how each step feels, and we have not asked an analyst.

### Screen states

| State | What the page says |
| --- | --- |
| Loading | "Scanning... 300 of 1,495 done", as today |
| Results | "22 companies pass. 1,040 of 1,133 in the range could be judged." (example numbers) |
| Nothing passes | "No company passes the Focus scan today", with how many could be judged |
| No data loaded | "No company can be judged yet", and for writers a link to the "Data" section that loads it |
| Some not judged | A closed list at the end, "Could not be judged (93)", grouped by reason |

## Access

| Who | Can do |
| --- | --- |
| Admin, analyst | Use it, save it, share it, switch on alerts, load missing data |
| Read-only | Use it and open shared scans. No saving and no loading, as today |
| Guest | Use it on every company, as the scanner already works for guests. Company pages stay limited. No saved scans |

No permission changes. The server already refuses saves and loads from read-only accounts and guests.

## Design

| Where | Change |
| --- | --- |
| `web/src/lib/valuation/focusScan.ts` (new) | The thresholds and one pure function that returns passes, fails, cannot be judged (with reasons) or outside the range |
| `web/src/lib/valuation/fundamentals.ts` | Add the latest year's operating margin to `FundamentalMetrics` |
| `web/src/lib/valuation/presetScans.ts` | New preset `focus` in its own group at the top; `PresetInput` gains the market cap |
| `web/src/lib/valuation/savedScans.ts` | `evaluateScan` passes the market cap it already has |
| `web/src/lib/valuation/server/presetStore.ts`, `mcapUniverseStore.ts` | Read the market cap, so the badge on the watchlist and company page agrees with the scanner |
| `web/src/lib/valuation/server/fundamentalStore.ts` | "Missing financials" also includes old statements (see Data) |
| `web/src/routes/valuation/stage-scanner/+page.svelte` | Counts, reason line on phones, "Could not be judged" list, preset name in the Excel note |
| `PRODUCT.md`, `docs/SYSTEM.md`, `docs/user-guide.md` | The agreed thresholds and how to use the scan |

Saved scans, share links, the daily snapshot and alerts need no change of their own: they already work with any preset.
The Excel note leaves out the chosen preset today. That is a small existing gap, fixed here because the list would be
misleading without it.

## Data

- **Tables and migration:** not affected. A saved scan already stores its preset by name.
- **Existing rows:** old saved scans and links keep working, because no existing preset or band changes.
- **Freshness:** today "Load missing financials" skips any company that has yearly statements, however old. So next July
  every company would still show Mar 2026. The button will also offer a company whose latest year ended more than
  15 months ago and was last fetched more than 30 days ago. The 30 days stop it asking again and again for a company that
  has not published yet. The Results page shares this list, so its count will rise too.
- **Undo:** put the previous version back. Scans saved with "Focus scan" disappear from the list in that older version but
  stay in the database, and return when the new version does.

## Outside calls

Choosing the scan calls nothing new. It reads stored data, and the page's live price refresh stays as it is.

Statements come from Screener only when a writer presses "Load missing financials": 15 companies at a time with at least
0.8 seconds between requests. For all 1,495 companies in the scanner that is 20 minutes at the very least. A company that
fails is reported and can be tried again. No new provider and no new cost.

**The live site has no company data yet.** Until the market cap list, prices, the Nifty 500 and statements are loaded,
the scan will correctly say that nothing can be judged. Loading them is a production write and needs its own yes. Save the
scan with alerts after loading, not before, or the first full load will send one large alert.

## Trade-offs

| Option | For | Against |
| --- | --- | --- |
| **One Focus scan preset (chosen)** | One click, same answer on every page, nothing to migrate | Changing a threshold means a code change and a deploy |
| Combine any presets, plus a range filter (the Gate 1 idea) | Flexible | None of today's growth presets matches the chosen numbers, so new presets would be needed anyway; saved scans change shape |
| Thresholds in Settings | Changed without a deploy | One person's edit changes everybody's alerts. Worth doing only if the numbers keep moving |

**The main cost of these thresholds:** 30% sales growth for three years is rare. With the 15% and 15% bar the list was
about 62. The stricter bar gives a short list, and leaves out steady compounders.

## Risks

- A short list can look like a recommendation. The page shows figures and does not rank or score.
- Three-year growth looks backwards. It can be high after a merger, or for a company that has already slowed down.
- Screener can change its page. Loading then fails visibly, and existing figures stay until they are 18 months old.

## Phases

**Phase 1: the rule.** `focusScan.ts`, `fundamentals.ts`, `presetScans.ts`, `savedScans.ts`, `presetStore.ts`,
`mcapUniverseStore.ts` and their tests.

- Exactly Rs 1,000 crore passes the size test. Exactly Rs 20,000 crore does not.
- Exactly 30% sales growth or 20% profit growth fails. Exactly 15% margin passes.
- Every row of "When a figure is missing" has a test with that result. This covers the failure cases.
- The scanner, saved scan, watchlist badge and company page give the same answer for the same stored data.
- A saved scan from before the change reads back unchanged.
- Stop if an existing preset's matches change.

**Phase 2: the screen.** The scanner page, the old-statement rule in `fundamentalStore.ts`, and their tests.

- Pick "Focus scan", reload, and the same list is there. Save it, reopen it, share it, export it.
- With one company's margin removed, that company moves to "Could not be judged" with the reason "no margin".
- With the Nifty 500 removed, no company passes and the page says why.
- A company with old statements is offered by the load button once, and not again for 30 days.
- Read-only and guest sign-ins see the scan and no save button, and the server refuses a direct save.
- Browser journey at 390 px and desktop width, with screenshots, a long company name and no sideways page scrolling.
- Stop if the scanner becomes noticeably slower with about 1,500 companies.

**Phase 3: documents and the full check.** `PRODUCT.md`, `docs/SYSTEM.md`, `docs/user-guide.md`, then every CI check.

- Load real statements for a sample on this computer and compare at least five passes and five failures with Screener by hand.
- Stop if any figure differs for a reason we cannot explain.

**Needs its own yes afterwards:** pushing to master, which deploys, and loading company data on the live site.

## What the build found

- **Choice International** is filed by Screener as a "Holding Company", not a broker. Holding and investment companies are
  therefore left out too, otherwise the plan's own example would have passed.
- **Guests** see the whole scanner list. The plan first said they see only the companies chosen for guests, which is wrong.
- **Companies without group accounts could not be judged.** Screener's group page marks their years "Mar 2026 (S)", which
  the app could not read, so the older growth presets missed them too. Two of the 22 sampled companies were affected. The
  user approved the fix on 15 Dec 2026, knowing those presets will match more companies: the app now reads Screener's plain
  page for them. The mark itself is still refused, because group tables often mix both kinds of year.
- **Some companies stopped publishing group accounts.** Cera's stop at Mar 2025 while its stand-alone page has Mar 2026.
  With the user's approval (15 Dec 2026) the app switches to stand-alone figures when they have a newer year.
- **Screener and StockScans differ on profit growth.** Krishna Defence is 102% on Screener and 71% on StockScans. Deep
  Industries is 16% and 23%, so it passes on one and fails on the other. The app uses Screener.
- **Checked with made-up prices.** Statements were real. Momentum on real prices was not checked, because there is no price
  login on this computer.
