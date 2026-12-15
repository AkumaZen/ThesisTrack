# Learned Review Rules

Persistent, reusable project rules for the Continuous Application Review
agent (`/app-review`, harness/skills/continuous-review.md). Every rule here
came from the user confirming or correcting something, not from the
reviewer's own taste. The reviewer must read this file before every run and
never re-flag something a rule below already settles.

Format per rule: statement, then **Why** (what feedback produced it) and
**Applies to** (what kind of finding it constrains).

---

## Visual design

The earlier rules here (three neutrals and no accent, ink-filled primary buttons,
Poppins and Inter, light and dark themes, rounded cards) were replaced by the
later redesign. They are in git history. Follow `DESIGN.md`.

## Interaction / workflow

- **Amend Thesis and company-creation share the same Custom Sections
  builder** — a feature added to one form must also work in the other
  unless there's a stated reason it shouldn't. **Why**: "Amend thesis should
  have an option of adding new sections... instead of custom sections" — the
  builder had been create-mode-only and the user wanted it everywhere it's
  conceptually the same action. **Applies to**: feature-parity findings
  across ingest/amend, and generally "does X work the same way everywhere
  it conceptually should."
- **Named user content gets a named nav entry, not a generic bucket
  label.** Each custom data table a user adds should appear in the company
  page's left nav under its own name, not lumped under one generic "Custom
  Sections" entry. **Why**: direct request, screenshot-driven. **Applies
  to**: any list of user-created items that also needs a nav/index
  representation elsewhere on the page.
- **Zod validation errors must go through the shared `zodErrorMessage()`
  formatter** (`web/src/lib/server/http.ts`) — never let `ZodError.message`
  (a JSON-stringified issues array) reach the UI raw. **Why**: "Add rows is
  not working" bug report turned out to be an unreadable raw-JSON error.
  **Applies to**: any form/API validation-error finding.
- **Custom table/column keys are auto-slugified from the user-typed label**
  (lowercase snake_case, via the shared `slugifyKey()` helper) rather than
  rejecting a normal label like "Shishir" with a 422. **Why**: same bug
  report as above — the lowercase-key requirement was invisible to the user.
  **Applies to**: any "form silently rejects normal input" finding.
- **Write actions are gated by `session.isReadOnly`** (e.g. "Edit Details"
  button only shows for the user who can write). Don't propose exposing a
  write action to a read-only session. **Applies to**: permission/RBAC
  findings.

## Process / how this agent should operate

- **Test only against the local dev server** (`http://localhost:5173`),
  never rebuild the Docker image or restart the container as part of a
  review — hot reload (Vite `usePolling`) keeps it live already. Rebuilding
  is the user's call, done explicitly and separately. **Why**: "I want you
  to use local server only for this playwright visual testing then and
  after all the changes i will tell you to rebuild the image and the
  container." **Applies to**: every review/verification cycle this agent
  runs.
- **Verify what you build with chrome-devtools MCP / Playwright by
  default** — but if the user says to stop verifying for a specific task
  ("don't perform this verification for now, I will do it myself"), stop
  immediately for that task and don't resume it unasked. **Why**: both
  instructions were given explicitly in the same project, in that order.
  **Applies to**: deciding whether to browser-verify a given fix.
- **Don't push to GitHub or deploy to production as a side effect of a
  review.** Land fixes locally, let the user try them, wait to be told to
  ship. **Why**: standing preference recorded in harness/memory/STATE.md
  from earlier sessions. **Applies to**: every fix this agent makes.
- **Clean up test data created during verification** (temp rows, temp
  companies) once a check is done, unless the user asks to keep it as a
  demo fixture. **Why**: established practice this session — verification
  custom-table rows were deleted from the dev DB after confirming the
  feature worked. **Applies to**: any review that writes data to the dev DB
  to exercise a flow.

---

_Update this file whenever the user reviews a finding and confirms or
corrects it — see harness/skills/continuous-review.md step 7. Keep entries
in this rule+why+applies-to shape so a future review can judge edge cases,
not just pattern-match the literal wording._
