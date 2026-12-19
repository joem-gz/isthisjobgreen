# Changelog

## [Unreleased]

### Changed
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
