# Changelog

## [Unreleased]

### Changed
- `npm run build` now clears its previous output in `dist/` (keeping `dist/widget/`)
  and no longer emits sourcemaps; set `SOURCEMAP=1` for a debug build with maps.
  The unpacked extension drops from ~20 MB to ~7.5 MB.
- `npm run check:extension-package` now rejects sourcemaps, files not referenced by
  the manifest or extension pages, and packages over an 8.5 MB budget.
- Widget: `widget.js` shrinks from ~7.4 MB to ~29 KB. The widget no longer bundles the UK place index or geocodes in the browser; it sends `locationName` and the score API resolves it server-side. Coordinates are only sent when the page provides them (JSON-LD `geo` or `data-carbonrank-lat`/`-lon`). Remote, missing, and too-broad locations still render locally without a request.
- Widget: `npm run build:widget` now writes to `dist/widget/` (override with `WIDGET_OUTDIR`) instead of the extension's `dist/`, and fails if the bundle contains the location index or exceeds a 100 KB budget.
- Widget badges now look different per state: scores stay green, "No data" and
  "Calculating…" are neutral, and failures use a muted warning colour.
- "How we calculate" dialog explains employer signals inline, keeps keyboard focus
  inside while open, and scrolls on short screens.
- Widget styles resist element-level host page CSS (buttons, headings, lists, links).
- Large scores use thousands separators (`12,346 kgCO2e/yr`).

### Fixed
- Malformed payloads no longer render raw values such as `[object Object]`.
- Score requests time out after 10 seconds instead of showing a loading state forever.
- A slow, superseded score response can no longer overwrite a newer one.

## [1.0.0] - 2026-01-26

### Added
- White-label widget renderer with SSR payload support and modal attribution.
- JSON-LD detail scanning and job-card scanning for pilot integrations.
- Widget score API with partner auth, CORS allowlist, caching, and rate limits.
- Partner guide, examples, and versioned widget build outputs.
