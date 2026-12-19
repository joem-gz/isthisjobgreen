# Changelog

## [Unreleased]

### Changed
- `npm run build` now clears its previous output in `dist/` (keeping `dist/widget/`)
  and no longer emits sourcemaps; set `SOURCEMAP=1` for a debug build with maps.
  The unpacked extension drops from ~20 MB to ~7.5 MB.
- `npm run check:extension-package` now rejects sourcemaps, files not referenced by
  the manifest or extension pages, and packages over an 8.5 MB budget.

## [1.0.0] - 2026-01-26

### Added
- White-label widget renderer with SSR payload support and modal attribution.
- JSON-LD detail scanning and job-card scanning for pilot integrations.
- Widget score API with partner auth, CORS allowlist, caching, and rate limits.
- Partner guide, examples, and versioned widget build outputs.
