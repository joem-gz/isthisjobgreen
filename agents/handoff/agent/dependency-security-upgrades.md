# Handoff: agent/dependency-security-upgrades

## Summary
- `npm audit`: 15 findings (2 critical, 2 high, 10 moderate, 1 low; all dev-only) → **0**.
- Non-breaking fixes + minor/patch bumps (Playwright 1.66.1, typescript-eslint 8.76, Vitest
  4.1.12, Prettier 3.10.3, proj4 2.23, eslint-config-prettier 10.2).
- Removed `xlsx` (SheetJS, no npm fix): `scripts/build_ons_intensity.mjs` now reads the
  workbook with `yauzl` + a minimal OOXML cell reader. Output identical except `generated_at`.
- Majors, one commit each: csv-parse 7, esbuild 0.28, @types/chrome 0.3, jsdom 31, Vitest 5
  (config renamed to `vitest.config.mts` to fix the config-loader warning), ESLint 10.
- CI: Node 20 → 24, `actions/setup-node@v7`, `actions/cache@v6`; `@types/node` → `^24`.
- TypeScript 7 evaluated and **not adopted** (see Follow-ups).

## Key files
- `package.json`, `package-lock.json`
- `scripts/build_ons_intensity.mjs`
- `vitest.config.mts` (renamed from `vitest.config.ts`)
- `.github/workflows/ci.yml`
- `agents/tasks/2026-12-19-dependency-security-upgrades.md` (per-step detail and evidence)

## How to verify
```bash
npm ci
npm run lint && npm run typecheck && npm test && npm run build \
  && npm run check:extension-package && npm run build:widget && npm run server:build
npm audit                     # found 0 vulnerabilities
node scripts/build_ons_intensity.mjs && git diff server/data/ons   # only generated_at changes
git checkout server/data/ons
xvfb-run --auto-servernum -- npm run test:e2e -- tests/e2e/annotates_cards.spec.ts
```
Expected: all pass, 36 test files / 146 tests. Verified locally on Node 22.23.5 and 24.22.3.

## Behavior changes
- No application/runtime behaviour changes; all changes are dev tooling, a build script and CI.
- Local development now needs Node `^22.22.2` or `^24.15.0`+ (jsdom 31 / Vitest 5); Node 20
  is no longer supported by the toolchain.
- `vitest.config.mts` is not matched by ESLint's `**/*.ts` glob (7-line config, not linted).

## Risks / edge cases
- Commits between jsdom 31 and the CI commit would fail on CI's old Node 20; merge the branch
  as a whole (or the CI commit first).
- jsdom 31 and Vitest 5 release notes could not be read from this environment (GitHub releases
  and vitest.dev blocked by the proxy); acceptance rests on the full unit suite passing.
- The new XLSX reader is intentionally minimal (single sheet, raw values, General-format
  numeric labels). If ONS changes the workbook layout or uses number formats on the header
  labels, re-check the output.
- npm 11 on Node 24 prints "install scripts not yet covered by allowScripts" for esbuild's
  postinstall; esbuild works via its platform optional dependency, builds pass.
- E2E: `page_score_jobposting.spec.ts` fails in this sandbox on both this branch and the base
  commit (pre-existing/env-specific). Local e2e used Chromium 1243 symlinked as 1260; CI
  installs the matching browser via `npx playwright install --with-deps chromium`.

## Follow-ups
- TypeScript 7: blocked on typescript-eslint support (peer range `<6.1.0`; TS 7 drops the JS
  compiler API). Also fix `src/features/page_score/index.ts:954` (`hidden` is
  `boolean | "until-found"` in the TS 7 DOM lib) when adopting.
- `@types/node` 26.x intentionally not taken; keep aligned with the CI Node major.
- `actions/checkout@v7` is available (CI is on v6); out of scope here.
- Investigate the `page_score_jobposting` e2e failure seen in this sandbox.
