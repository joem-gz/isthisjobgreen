# Handoff: agent/extension-release-package

## Summary
- `npm run build` clears its previous output in `dist/` (keeps `dist/widget/`) and emits no sourcemaps unless `SOURCEMAP=1`.
- `npm run check:extension-package` now verifies the package contains exactly what the manifest and extension pages reference (plus an explicit page allowlist), no `.map` files, and ≤ 8.5 MB total.
- Unpacked extension: ~20.5 MB → 7.5 MB (13 files).

## Key files
- scripts/build.mjs
- scripts/check_extension_package.mjs
- tests/unit/extension_package_check.test.ts
- README.md, CHANGELOG.md

## How to verify
- `npm run lint && npm run typecheck && npm test && npm run build && npm run check:extension-package && npm run build:widget && npm run server:build` → all pass; check prints `Verified extension package: 13 files, 7517011 bytes (budget 8500000).`
- `find dist -name '*.map'` after `npm run build` → nothing (before a widget build).
- `SOURCEMAP=1 npm run build && npm run check:extension-package` → maps present; check fails listing them.
- `xvfb-run --auto-servernum -- npm run test:e2e -- tests/e2e/annotates_cards.spec.ts --trace off` → 1 passed.

## Behavior changes
- Release builds have no sourcemaps. Debug: `SOURCEMAP=1 npm run build` (linked maps in `dist/`) or `npm run dev` (watch, maps as before).
- Stale files in `dist/` (outside `dist/widget/`) are deleted on every `npm run build`.

## Risks / edge cases
- Until the widget outdir moves to `dist/widget`, `build:widget` and `tests/e2e/widget_build.ts` write `widget*` files to the `dist/` root; the package check flags them if run after a widget build (CI runs it before, so CI is fine). `tests/e2e/widget_build.ts` should move to `dist/widget` alongside the widget change.
- `dist/widget/` must be excluded when zipping `dist/` for the Web Store.

## Follow-ups
- Consider building the extension into its own dir (e.g. `dist/extension`) so widget output can never sit inside the package.
- Consider minifying release bundles / slimming the location index (service worker is 7.4 MB, close to its 8 MB budget).
- Decide whether `dist/help/index.html` (unreferenced standalone help copy) belongs in the extension package.
