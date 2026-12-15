---
name: feature-plan
description: Write the detailed plan and diagrams for a ThesisTrack idea that passed Gate 1, and stop at Gate 2. Use when the user approves an opportunity or asks for the plan of one.
---

# Feature plan

Turn an approved problem into a plan someone could build without rediscovering the requirements. The output is
`docs/plans/<idea number>-<slug>.md` and one question to the user. No application code changes.

## 1. Check the gate

Find the Gate 1 yes in `.claude/feature-decisions.md`. The user saying yes in this conversation counts: record it first.
Without one, offer `/feature-discovery` and stop.

## 2. Settle the open choices

List what the proposal left unknown. Answer what the code can answer. Ask the user, in one message, only for choices that
are theirs: scope, what a field means, investment thresholds. Recommend an answer for each.

Done when no remaining unknown would change the design.

## 3. Design against the current code

Read every module the change touches, plus `docs/SYSTEM.md` section 12. Prefer extending what exists.

## 4. Write the plan

Cover each item, or write "Not affected" with the reason:

- **Outcome:** the problem, who has it, what they can do afterwards, how we will notice, and what is out of scope.
- **Journey:** today and after, at 390 px and on desktop.
- **Behaviour:** rules with a worked example; missing, stale and extreme data; empty, loading and error states.
- **Access:** what admin, analyst, read-only and guest each see and can do.
- **Design:** pages, components, APIs and checks, with file paths.
- **Data:** tables, migration, existing rows, source and freshness, and how to undo it.
- **Outside calls:** which job or button makes them, limits, cost, and what happens when they fail.
- **Trade-offs:** the options considered and why this one.
- **Phases:** small enough to review one at a time. Each has its files, tests, acceptance criteria, browser journey and
  what would make you stop.

Done when each acceptance criterion can be observed, and at least one covers a failure.

## 5. Draw what words explain badly

Use the `diagram-design:diagram-design` skill. This project has its own `thesistrack` profile, chosen by the
`.diagram-design` file. If that profile is missing on this computer, recreate it from the colours in `DESIGN.md`.

| Draw this | When the plan has |
| --- | --- |
| User journey | a changed workflow |
| Data flow | data that is fetched, transformed or stored differently |
| Architecture | a new service, job or boundary |
| Flowchart | rules with branches, human approval or recovery from failure |

Draw only those that apply. Save them beside the plan. Under each link, say what it shows and which decision it
explains. Open each in a browser and look at it before linking it.

## 6. Stop at Gate 2

Set the idea's status to Planned. Summarise for the user: what they will be able to do, the main trade-off, the risks, the
phases, and anything needing separate approval, such as a production migration or deployment.

End with the question: do you approve this plan for implementation?

Record the answer in `.claude/feature-decisions.md`. Building starts only after a yes, and the yes covers this plan as written.
