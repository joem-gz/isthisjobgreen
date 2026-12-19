# Task: Widget polish and hardening
Owner agent/tool: Claude Code
Branch: claude/gracious-fermi-sqy9sp (session-assigned; AGENTS.md prefers `agent/…`, kept the assigned branch)

## Scope
Will change:
- Widget badge, reason, footer and "How we calculate" dialog styling
- Widget payload parsing, request timeout and stale-response handling
- Dialog keyboard handling (focus trap)
- Widget unit tests

Won't change:
- Widget public API (`init`, `renderAll`, `resolveScoreEndpoint`, option names)
- Badge text format for scores (`123 kgCO2e/yr`, shared with the extension)
- Server, extension, shared tooltip component

## Files likely touched
- widget/src/index.ts
- widget/src/styles.css
- tests/unit/widget_render.test.ts
- tests/unit/widget_cards.test.ts

## Baseline findings (screenshots of examples + a stress page)
- Dialog tooltips are unstyled: tooltip CSS is scoped to `.carbonrank-widget`, but the
  dialog is appended to `<body>`, so the descriptions show inline next to bare `?` buttons.
- Every state uses the same green badge: "Error", "No data" and "Loading..." look like scores.
- Bad SSR payloads leak through: non-string `reason` renders `[object Object]`, non-number score shows "Unknown".
- Long unbroken text overflows the card.
- Tab moves focus out of the open dialog into the page behind it.
- Host page element styles (button, h2, p, li, span) restyle the widget and dialog.
- No client timeout: a hung endpoint leaves "Loading..." forever.
- A slow, superseded response can overwrite a newer one.
- Small hit targets: "How we calculate" (~18px), dialog close (~20px).

## Plan (short)
- Sanitize payloads (types, allowed statuses, length caps) for SSR and fetched data
- Per-status badge styles, loading pulse (respects reduced motion), forced-colors border
- Host-CSS isolation via `all: revert` on widget subtrees + explicit text resets on roots
- Dialog: inline definitions instead of nested tooltips, focus trap, scrollable on short screens
- Fetch timeout (10s) + drop stale responses
- Thousands separators on large scores

## Validation (commands)
- `npm run typecheck` — pass
- `npm run lint` — pass
- `npm test` — pass (37 files, 158 tests)
- `npx playwright test tests/e2e/widget_*.spec.ts --trace off` — pass (3)
- Before/after Playwright screenshots of a states page with normal and hostile host CSS,
  at 1100px, 360px and a 360x420 viewport — reviewed

## Risks / edge cases
- `all: revert` needs modern browsers (Chrome 84, Firefox 67, Safari 9.1); older ones ignore it and fall back to current behaviour.
- Host rules with class/ID specificity can still reach widget elements; full isolation needs Shadow DOM (out of scope).

## Decisions / notes
- `/impeccable:impeccable` skill was not available in this session; polish done by hand.
