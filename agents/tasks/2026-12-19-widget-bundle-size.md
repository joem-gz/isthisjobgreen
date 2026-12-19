# Task: Drop the location index from the partner widget bundle
Owner agent/tool: Claude Code (subagent of tech-debt audit)
Branch: agent/widget-bundle-size

## Scope
Will change: widget client location handling (send `locationName`, let the server resolve), widget build output dir + bundle guard, e2e widget build helper, example/doc paths, widget unit tests, CHANGELOG.
Won’t change: server API contract (still accepts `lat`/`lon`), server resolver/scoring, extension build, `package.json`/`package-lock.json` (parallel dependency-upgrade agent owns them).

## Files likely touched
- `widget/src/index.ts`
- `scripts/build_widget.mjs`
- `tests/e2e/widget_build.ts`
- `tests/unit/widget_jsonld.test.ts`, `tests/unit/widget_cards.test.ts`, `tests/unit/widget_api.test.ts`
- `examples/widget-*.html`, `docs/widget/partner-guide.md`, `CHANGELOG.md`

## Success criteria
- `widget.js` no longer bundles `src/data/uk_places_index.json`; build fails if it does or exceeds a byte budget.
- Requests contain `locationName` and no derived coordinates when the page provides none; page-provided coordinates (JSON-LD geo, `data-carbonrank-lat/lon`) still pass through.
- Remote / missing / too-broad short-circuits still render locally without a request.
- Server-side resolution yields the same score as the old client-resolved coordinates.
- Widget builds into `dist/widget/` by default (overridable via `WIDGET_OUTDIR`), so the extension `dist/` no longer contains widget assets.

## Plan (short)
- Replace client `resolvePlaceFromLocationTokens` call with a local `classifyLocation`-only pre-check.
- Add metafile-based guard + budget to `scripts/build_widget.mjs`; default outdir `dist/widget`.
- Point the e2e helper at the real build script so it gets the guard and the new path.
- Update examples/docs/CHANGELOG; add tests.

## Validation (commands)
- `npm run lint && npm run typecheck && npm test && npm run build && npm run check:extension-package && npm run build:widget && npm run server:build` — passed (37 files, 160 tests; extension budgets unchanged; widget 28,863 bytes, no index)
- `npm run test:e2e -- tests/e2e/widget_jsonld.spec.ts tests/e2e/widget_jobcards.spec.ts tests/e2e/widget_ssr.spec.ts --trace off` — passed (3/3, preinstalled Chromium via `PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers`)
- Guard check: temporarily importing `place_resolver` into the widget made `npm run build:widget` exit 1 with "widget.js unexpectedly contains src/data/uk_places_index.json" (reverted).
- Not run: extension e2e (`annotates_cards`, `page_score_jobposting`, `search_page`) — extension code untouched.

## Risks / edge cases
- Unresolvable place names (e.g. a typo) now make a request; the server returns `no_data` / "Cannot resolve place", so the rendered result is the same but there is a brief loading state.
- Server cache key now uses the raw location text rather than the resolver's chosen name; scores are unaffected.

## Decisions / notes
- Baseline (HEAD 2c8376b): `widget.js` 7,397,744 bytes; `widget.js.map` 12,761,964 bytes.
- After: `widget.js` 28,863 bytes; `widget.js.map` 52,190 bytes; CSS unchanged (4,186 bytes).
- Budget set to 100,000 bytes (~3.5x current) to leave room for features while catching any data-file regression.
- `tests/e2e/widget_build.ts` now runs `scripts/build_widget.mjs` instead of duplicating its esbuild config, so e2e uses the guarded build and the new path.
- `dist/widget/` is still under `/dist` (as requested). If the extension is ever zipped straight from `dist/`, exclude `widget/` or move the widget to a sibling folder.
