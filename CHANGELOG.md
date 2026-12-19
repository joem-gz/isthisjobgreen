# Changelog

## [Unreleased]

### Changed
- Widget: `widget.js` shrinks from ~7.4 MB to ~29 KB. The widget no longer bundles the UK place index or geocodes in the browser; it sends `locationName` and the score API resolves it server-side. Coordinates are only sent when the page provides them (JSON-LD `geo` or `data-carbonrank-lat`/`-lon`). Remote, missing, and too-broad locations still render locally without a request.
- Widget: `npm run build:widget` now writes to `dist/widget/` (override with `WIDGET_OUTDIR`) instead of the extension's `dist/`, and fails if the bundle contains the location index or exceeds a 100 KB budget.

## [1.0.0] - 2026-01-26

### Added
- White-label widget renderer with SSR payload support and modal attribution.
- JSON-LD detail scanning and job-card scanning for pilot integrations.
- Widget score API with partner auth, CORS allowlist, caching, and rate limits.
- Partner guide, examples, and versioned widget build outputs.
