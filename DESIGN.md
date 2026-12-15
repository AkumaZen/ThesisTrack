---
name: ThesisTrack
description: Polished neo-brutalism for a stock research tool. White paper, black ink, one cobalt accent.
colors:
  bg: "#ffffff"
  ink: "#0a0a0a"
  accent: "#2563eb"
  accent-strong: "#1d4ed8"
  accent-soft: "#eff4ff"
  accent-ink: "#ffffff"
  surface: "#f4f4f5"
  surface-3: "#e4e4e7"
  rule: "#d4d4d8"
  muted: "#52525b"
  good: "#15803d"
  warn: "#a16207"
  danger: "#dc2626"
typography:
  heading:
    fontFamily: "Space Grotesk, ui-sans-serif, system-ui, sans-serif"
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  page-title:
    fontFamily: "Space Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(1.5rem, 2.4vw, 2rem)"
    fontWeight: 700
    letterSpacing: "-0.02em"
  body:
    fontFamily: "Plus Jakarta Sans, ui-sans-serif, system-ui, sans-serif"
    lineHeight: 1.55
  number:
    fontFamily: "JetBrains Mono, ui-monospace, Menlo, Consolas, monospace"
    letterSpacing: "-0.01em"
  eyebrow:
    fontFamily: "JetBrains Mono, ui-monospace, Menlo, Consolas, monospace"
    fontSize: "0.6875rem"
    fontWeight: 500
    letterSpacing: "0.08em"
rounded:
  all: "0"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "16px"
  "4": "24px"
  "5": "32px"
  "6": "48px"
  "7": "64px"
---

# Design System: ThesisTrack

Rewritten 15 Dec 2026 from the code. The source of truth is `web/src/routes/layout.css` (tokens and shared
components), then `web/src/lib/styles/shell.css` (header, menus) and `web/src/lib/valuation/styles/dashboard.css`
(valuation tools, scoped to `.vd`). If this file and those disagree, the code wins and this file gets corrected.

## Overview

Crisp and plain: white page, near-black text, square corners, 2px ink frames and small hard shadows. One blue marks
what to press and where you are. There is one light theme; there is no dark mode.

The reader is an analyst scanning many companies, often on a phone. Numbers and evidence lead, decoration stays out.

## Colour

Use the CSS variables, never a raw hex value.

| Token | Value | Use |
| --- | --- | --- |
| `--bg` | `#ffffff` | Page and cards |
| `--ink` | `#0a0a0a` | Text, frames, hard shadows |
| `--accent` | `#2563eb` | Main action, current place, focus ring, selection |
| `--accent-strong` | `#1d4ed8` | Main action on hover |
| `--accent-soft` | `#eff4ff` | Current menu row, information tag |
| `--surface`, `--surface-3` | `#f4f4f5`, `#e4e4e7` | Borderless secondary areas, toolbars, empty states |
| `--rule` | `#d4d4d8` | 1px dividers inside a card or list |
| `--muted` | `#52525b` | Secondary text |
| `--good`, `--warn`, `--danger` | `#15803d`, `#a16207`, `#dc2626` | Meaning only |

- Status colours appear as text, small markers, or the matching `-soft` tint in a notice or tag. Never as a large strong fill.
- Never show meaning by colour alone; write the word too.
- No second accent and no gradients.

## Type

- **Space Grotesk**: headings. Page titles use `.page-title`.
- **Plus Jakarta Sans**: everything people read or press.
- **JetBrains Mono**: numbers and metadata, through `.num` or `.font-mono`, with equal-width digits so columns line up.
- `.eyebrow` is the small uppercase label above a section.

## Layout

- Spacing steps are 4, 8, 16, 24, 32, 48 and 64px (`--space-1` to `--space-7`).
- The header and wide content use up to 1280px (`--content-max`). Valuation pages use 1040px, or 1240px with `.wrap-wide`.
- The header is sticky. Anything that sticks below it uses `--shell-h`, which is taller on phones.
- Breakpoints: 1100px, 860px (search and account move into the menu) and 640px (phone).

## Frames and depth

- A 2px ink border frames a card, input or button. A single-side border is a light 1px divider inside one.
- A bordered panel is white. Grey is for borderless areas, so a panel never looks like both.
- Shadows are hard offsets with no blur: 2px, 4px or 6px. Cards are flat unless they use `.card-raised`.
- Behind a dialog or menu is a flat ink wash, no blur.
- Corners are square everywhere except status dots.

## Components

| Need | Use |
| --- | --- |
| Button | `.btn`, with `.btn-primary` for the main action, `.btn-dark`, `.btn-ghost`, `.btn-danger`, `.btn-sm` |
| Quiet text action | `.calm-btn` |
| Form field | `.field`, `.field-label`, `.input`, `.field-hint`, `.field-error` |
| Card | `.card`, `.card-raised` |
| Message | `.notice` with `-ok`, `-warn` or `-error` |
| Label, status or filter chip | `.tag` with `-accent`, `-ink`, `-info`, `-good`, `-warn`, `-danger` or `-muted`; `.tag-on` when selected |
| Filter row | `.calm-toolbar`, with quiet actions in `.calm-end` |
| Help, more filters, maintenance | `.calm-disclosure` |

- Buttons lift by 1px with a hard shadow on hover and press down on click.
- Each page has a one-sentence subtitle; longer help goes under "How this works".
- Filters fit one row, with extras under "More filters". Evidence an analyst needs is never hidden there.
- Wide tables scroll inside their own container. The page itself never scrolls sideways.

## Phones

- Every page fits 390px without sideways scrolling.
- On phones, buttons, fields and tags are at least 40px tall, and field text is 16px so iPhones do not zoom in.
- Long company names wrap (`.tag-wrap`).

## Motion and access

- Transitions take 160ms. Reduced-motion settings switch them off.
- Keyboard focus shows a 3px accent outline, or the accent ring on fields. Never remove it without a replacement.
- Text must keep readable contrast (WCAG AA) on its background.

## Words

- Plain labels, no raw field names or status codes.
- Dates people can read in Indian time, such as "Thu, 22 Oct 2026, 11:16 am". Amounts in rupees with Indian grouping.
- No em dashes.

## Do not

- Add rounded corners, soft shadows, gradients, a dark theme or a second accent.
- Invent a new button, tag or notice style when one above fits.
- Use status colours for decoration.
