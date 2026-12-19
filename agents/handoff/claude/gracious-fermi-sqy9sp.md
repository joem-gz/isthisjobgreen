# Handoff: claude/gracious-fermi-sqy9sp

## Summary
- Per-state badge styling (ok/wfh green, no data/loading/invalid neutral, error warm), loading pulse with reduced-motion fallback, forced-colours borders.
- Host-page CSS isolation: `all: revert` on widget and dialog subtrees, explicit text resets on the roots, CSS custom properties for colours.
- "How we calculate" dialog: employer signals as an inline `<dl>` (the old nested tooltips were unstyled because their CSS was scoped to `.carbonrank-widget` and the dialog lives on `<body>`), focus trap, focus pulled back if it lands behind the dialog, scrollable on short screens, 32px close target.
- Payload hardening: `normalizePayload` (exported) keeps known fields with correct types, allowed statuses only, collapses whitespace, caps badge text at 40 and reason at 160 chars. Used for SSR attributes and API responses.
- Requests: 10s timeout via AbortController, superseded responses dropped, no duplicate in-flight request for the same host + key.
- Copy: "Calculating…", "Unavailable" + plain-English reasons; same-origin misconfiguration logs a console warning instead of showing the technical message to end users.
- Screen readers: hidden "Estimated commute emissions:" label before the badge; `aria-busy` while loading; empty reason element no longer rendered.
- Score text format unchanged (`123 kgCO2e/yr`, shared with the extension); large numbers gain separators.

## Key files
- `widget/src/index.ts`
- `widget/src/styles.css`
- `tests/unit/widget_hardening.test.ts` (new)
- `docs/widget/partner-guide.md`, `CHANGELOG.md`

## How to verify
- `npm run typecheck` — passes
- `npm run lint` — passes
- `npm test` — 37 files, 158 tests pass
- `npx playwright test tests/e2e/widget_ssr.spec.ts tests/e2e/widget_jsonld.spec.ts tests/e2e/widget_jobcards.spec.ts --trace off` — 3 pass
- Visual: `npm run build:widget`, open `examples/widget-ssr.html`, click "How we calculate", press Tab repeatedly (focus stays in the dialog), Escape (focus returns to the button).

## Behavior changes
- Badge text for null/invalid payloads: "Invalid data"/"Unknown" → "Unavailable"; loading "Loading..." → "Calculating…"; error badge "Error" → "Unavailable".
- Error reasons are user-facing copy; HTTP status codes and the same-origin message are no longer shown on the page.
- Dialog no longer uses tooltip triggers; descriptions are always visible.
- `data-status` on `.carbonrank-widget` can now be `invalid` (was `unknown`).

## Risks / edge cases
- `all: revert` needs Chrome 84+, Firefox 67+, Safari 9.1+; older browsers ignore it and get the previous behaviour.
- Host rules with class/ID specificity or `!important` can still reach widget elements. Full isolation needs Shadow DOM, which would change the SSR/light-DOM contract.

## Follow-ups
- Consider a "Try again" action on the error state.
- Consider documenting the `--carbonrank-*` custom properties as a supported theming API once naming is agreed.
