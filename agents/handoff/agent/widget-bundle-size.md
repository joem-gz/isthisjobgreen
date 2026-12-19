# Handoff: agent/widget-bundle-size

## Summary
- Widget no longer imports `src/geo/place_resolver` (and so the 7.3 MB `uk_places_index.json`). It sends `locationName` and lets the score API resolve it server-side with the same resolver.
- Page-provided coordinates still pass through: JSON-LD `geo` and card `data-carbonrank-lat/lon` (or `-latitude/-longitude`). Only both-or-neither are sent.
- Local short-circuits kept (`classifyLocation`): remote → wfh, missing / too broad → no_data, no request.
- `scripts/build_widget.mjs`: default output `dist/widget/` (still `WIDGET_OUTDIR`-overridable); esbuild metafile guard fails the build if the index is bundled or `widget.js` > 100,000 bytes.
- `widget.js`: 7,397,744 → 28,863 bytes; `widget.js.map`: 12,761,964 → 52,190 bytes.

## Key files
- `widget/src/index.ts`
- `scripts/build_widget.mjs`
- `tests/e2e/widget_build.ts` (now shells out to the real build script)
- `tests/unit/widget_cards.test.ts`, `tests/unit/widget_jsonld.test.ts`, `tests/unit/widget_location_parity.test.ts`
- `examples/widget-*.html`, `docs/widget/partner-guide.md`, `CHANGELOG.md`

## How to verify
```
npm run lint && npm run typecheck && npm test && npm run build && npm run check:extension-package && npm run build:widget && npm run server:build
# expect: "widget: 28863 bytes; location index: no", dist/ root has no widget.* files
npm run test:e2e -- tests/e2e/widget_jsonld.spec.ts tests/e2e/widget_jobcards.spec.ts tests/e2e/widget_ssr.spec.ts --trace off
```

## Behavior changes
- Request body: `locationName` is now the page's raw location text (e.g. "Manchester, UK") instead of the resolver's chosen name, and `lat`/`lon` are absent unless the page supplied them. Scores are identical (pinned by `widget_location_parity.test.ts`).
- Place names the resolver cannot match now make one request; the server answers `no_data` / "Cannot resolve place", rendering the same badge and reason as before after a brief "Loading..." state.
- Server cache keys for widget traffic change (different `locationName`, no `lat`/`lon`), so the per-partner cache starts cold after deploy.
- Server API contract unchanged; SSR partners can keep sending `lat`/`lon`.
- Widget assets move from `dist/` to `dist/widget/`; examples and the partner guide updated. Any external deploy script copying `dist/widget-<version>.*` must use the new path.

## Risks / edge cases
- Partner proxies that dropped requests without coordinates would now fail; the guide now says to forward them unchanged.
- The two widget e2e workers each run the build concurrently into the same folder (same as before with in-process esbuild); harmless so far.

## Follow-ups
- Consider moving widget output fully outside `dist/` (e.g. `dist-widget/`) if the extension is ever packaged by zipping `dist/` wholesale.
- The server still trusts partner-supplied `lat`/`lon` (by design for SSR); no change made here.
