# Task: Slim, clean, verified extension release package
Owner agent/tool: Claude Code (subagent of tech-debt audit)
Branch: agent/extension-release-package

## Scope
Will change:
- `scripts/build.mjs`: clean previous extension output in `dist/` (preserve `dist/widget/`); no sourcemaps by default, `SOURCEMAP=1` opt-in.
- `scripts/check_extension_package.mjs`: reject `.map` files, unreferenced files, and packages over a total size budget; accept an optional package dir argument (for tests).
- New unit test for the package check; README build section; CHANGELOG entry.
Won't change:
- `scripts/dev.mjs` (watch keeps sourcemaps), `scripts/build_widget.mjs`, `widget/`, `package.json`, `package-lock.json`, CI workflow, dist layout, minification.

## Files likely touched
- scripts/build.mjs
- scripts/check_extension_package.mjs
- tests/unit/extension_package_check.test.ts
- README.md, CHANGELOG.md

## Success criteria
- `npm run build` output in `dist/` contains no `.map` files and no stale files.
- `npm run check:extension-package` fails on maps, stray files (e.g. `widget*.js` at dist root), missing references, or > 8.5 MB total.
- Location-index and per-bundle byte-budget checks unchanged.
- CI order (build → check:extension-package → build:widget → server:build) still passes.

## Plan (short)
- Clean all `dist/` entries except `widget/` before building.
- `sourcemap: emitSourcemaps` where `SOURCEMAP` env is `1`/`true`.
- Check: expected set = manifest refs (service worker, popup, content scripts js/css, icons, web_accessible_resources, options/side panel) + allowlisted pages opened via `chrome.runtime.getURL` (`pages/search/search.html`, `pages/help/help.html`) + `help/index.html`, followed transitively through local `src`/`href` refs in HTML. Walk `dist/` (skipping top-level `widget/`) and diff.

## Validation (commands)
- `npm run lint && npm run typecheck && npm test && npm run build && npm run check:extension-package && npm run build:widget && npm run server:build` — passed (37 test files / 150 tests).
- `xvfb-run --auto-servernum -- npm run test:e2e -- tests/e2e/annotates_cards.spec.ts --trace off` (PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers) — 1 passed.
- Manual: `SOURCEMAP=1 npm run build` emits maps and the check fails listing them + budget; stray `dist/widget-1.0.0.js` fails the check; `dist/widget/` survives `npm run build` and is ignored by the check.

## Risks / edge cases
- `SOURCEMAP=1` choice: esbuild writes maps next to outputs; writing them outside the package would need post-processing of `sourceMappingURL` comments. Linked maps in `dist/` work with Chrome DevTools out of the box, and the package check guarantees such a build can't be shipped accidentally.
- `dist/widget/` lives inside the load-unpacked folder; it must be excluded when zipping (documented in README).
- Until the widget outdir change merges, `npm run build:widget` (and `tests/e2e/widget_build.ts`) still write `widget*.js` to the `dist/` root. CI runs the package check before `build:widget`, so CI is unaffected; running the check locally after a widget build fails until `npm run build` is re-run.

## Decisions / notes
- Total budget 8.5 MB = service-worker budget (8 MB) + headroom for the small bundles/pages (current total 7,517,011 bytes).
- `help/index.html` (standalone copy of the help page) is allowlisted to preserve current output; nothing in the extension references it.
- Before: `dist/` 46 MB with widget (extension files ~20.5 MB incl. 12.7 MB `service_worker.js.map`). After: `dist/` 7.3 MB, 13 files, no maps.
