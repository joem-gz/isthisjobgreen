# Handoff: claude/admiring-dijkstra-r06ysj

## Summary
- The widget now shows each visitor's own commute: time, cost and carbon, from one postcode or town.
- The score API also returns where the job is and the employer's climate target.
- Shared place names resolve to the city or town instead of the first match.
- Ideas and further data sets: `docs/plans/2026-12-widget-ideas.md`.

## Key files
- `widget/src/views.ts` (screens), `commute.ts` (sums), `copy.ts` (all wording), `styles.css`
- `server/widget_service.ts`, `server/travel_data.ts`, `server/widget_employer.ts`
- `src/geo/place_resolver.ts` (shared with the extension)
- `examples/job-board/`, `scripts/widget_demo.mjs`

## How to verify
- `npm run build:widget && npm run demo:widget`, then open http://127.0.0.1:8788/
- `npm run lint`, `npm run typecheck`, `npm test`
- `npm run build && npm run check:extension-package`, `npm run server:build`
- `npx playwright test tests/e2e/widget_*.spec.ts --trace off`

Results on 2026-12-26:

| Check | Result |
|---|---|
| Lint, typecheck | Pass |
| Unit tests | Pass (274) |
| Widget e2e | Pass (5) |
| Extension build, package check, server build | Pass |
| Extension e2e | 2 of 3 pass. `page_score_jobposting` fails the same way on the original commit in this sandbox, which blocks `example.com` |
| Screenshots | Checked at 900px and 360px, light and dark, and under hostile page CSS |

## Behavior changes
- The extension's scores change for shared place names, because the resolver is shared.
- Listing cards show "See your commute" instead of a score measured from London.
- Remote JSON-LD jobs make one request, for the employer check.
- Home choices are saved in `localStorage` on the partner's site.
- Payloads without `place`, and server-rendered pages without `apiBaseUrl`, look much as before.

## Risks / edge cases
- Times are typical speeds, not routes. The widget says so and links to live directions.
- `stations.json` is under the ODbL. Changes to that file must stay under the same licence.
- Partner endpoints must accept a request with only `locationName`, and pass `place` through.
- Deploy `server/data/travel/` with the server.
- Northern Ireland home postcodes aren't covered.

## Follow-ups
- Check the electric car factor (0.045 kg/km, provisional) against the government tables.
- Bump the package version before publishing: asset names carry it and are cached for a year.
- Decide whether the extension should use the widget's 30% detour as well.
