# Quality standards

What "done" means for a change to ThesisTrack. What needs the user's approval is in `CLAUDE.md`, how to run each test is in
`docs/SYSTEM.md` section 11.1, and how screens should look is in `DESIGN.md`. This file only says what must be true.

## Before starting
- Know the branch and the working tree, and keep changes that are not yours.
- Read the current code for the area, not only the documents.
- Write down what must be observably true at the end, including one failure case.

## Code
- Follow the pattern already used nearby. No new dependency or abstraction without a need you can name.
- Keep the invariants in `docs/SYSTEM.md` section 12. The ones most often at risk:
  - opening a page never calls an outside source;
  - thesis versions and buy/sell decisions are never edited;
  - AI proposes, a person decides;
  - an applied migration is never changed.
- Check input where it enters, and check permission on the server, not only by hiding a button.

## Numbers an analyst will rely on
- Show the unit, the period and how fresh the figure is. Say where it came from when that is not obvious.
- Missing data reads as missing, never as zero, and never silently drops a company from a list.
- When a figure rests on an assumption, show the assumption next to it.
- A warning leads to its evidence and to what to do next.

## Checks by type of change

| Change | Minimum check |
| --- | --- |
| Any TypeScript or Svelte | `npm run check` with 0 errors, plus the related Vitest files |
| Calculation or rule | A unit test with a worked example, a missing value and an edge case |
| API or permission | Tests for allowed, refused and bad input; consider admin, analyst, read-only and guest |
| Database | Migration on a fresh database and on existing data, run as the restricted app role, as in CI |
| Screen | Browser check, below |
| Document service | Its Python unit tests |
| Anything going to master | The full CI run passes first |

Fix a bug by reproducing it first. Where practical, leave a test that fails without the fix.

## Browser check
- Walk the whole journey as the user would, at 390 px and at desktop width, with screenshots.
- Press the controls that changed. Reload and confirm the data is still there.
- Look at the loading, empty and error states, and at a long company name.
- Check for sideways scrolling, console errors and failed requests.
- After a fix, repeat the journey that was broken.
- A background browser tab may not draw, which delays page changes. Bring it to the front before calling it a bug.
- Remove test data afterwards. Never test by writing to the live site without approval.

## Reporting
- Say what changed, what was run and what it returned. A check that was not run is named as not run.
- Keep mock results, local results and live results apart.
- A passing build does not prove a screen is right, and an old pass does not prove new code.
- List known limits and anything that still needs the user's decision.
