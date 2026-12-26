# Task: Dependency security upgrades and toolchain refresh
Owner agent/tool: Claude Code (subagent)
Branch: agent/dependency-security-upgrades

## Scope
Will change: development dependency versions (`package.json`, `package-lock.json`), the
ONS workbook build script (to drop `xlsx`), minimal mechanical code/config changes needed
by dependency majors, and the CI Node/action versions.
Won’t change: runtime application behaviour, lint rules, formatter config, architecture.

## Files likely touched
- `package.json`, `package-lock.json`
- `scripts/build_ons_intensity.mjs`
- `scripts/build_open_names_index.mjs`, `scripts/build_sbti_snapshot.mjs` (csv-parse 7, if needed)
- `vitest.config.*`, `eslint.config.js` (only if a major requires it)
- `.github/workflows/ci.yml`

## Success criteria
- `npm audit` reports zero findings (or every residual finding is listed with a reason).
- `xlsx` removed from `package.json` and the lockfile; `ons_intensity_map.json` regenerates
  byte-identically.
- Each major upgrade is a separate commit that passes the full gate, or is reverted and deferred.
- CI runs on Node 24 with current major versions of `actions/setup-node` / `actions/cache`.

## Plan (short)
1. `npm audit fix` (no `--force`) + `npm update` + bump ranges for minor/patch updates.
2. Replace `xlsx` in `scripts/build_ons_intensity.mjs`.
3. Majors, one commit each: csv-parse 7, esbuild 0.28, @types/chrome 0.3, jsdom 31, vitest 5, eslint 10.
4. Evaluate TypeScript 7 (adopt only if `tsc --noEmit` is clean with minimal change).
5. CI Node 20 → 24, bump setup-node/cache, align `@types/node` to `^24`.

## Validation (commands)
Gate after every step:
`npm run lint && npm run typecheck && npm test && npm run build && npm run check:extension-package && npm run build:widget && npm run server:build`
Plus `npm audit`, `npm audit --omit=dev`, and an e2e smoke run after the Playwright bump.

## Risks / edge cases
- Major upgrades of dev tooling can change lint/test/build behaviour subtly; each is isolated
  in its own commit so it can be reverted independently.
- Local gate runs on Node v22.23.5 (this environment), while CI will run Node 24.

## Decisions / notes
- **AGENTS.md conflict (recorded per CLAUDE.md):** AGENTS.md says to stop for human review
  when "a major dependency upgrade is required". The repo owner explicitly asked (2026-12-19)
  for out-of-date libraries and significant security issues to be fixed, which includes the
  majors listed above. Options considered: (a) stop and only do in-range fixes; (b) do the
  majors, each as a separate revertable commit, gated on the full validation suite, deferring
  any that need more than small mechanical changes. Chosen: (b), because the user requested
  it and per-commit isolation keeps every major independently reviewable/revertable.
  Branch is local only (not pushed, no PR), so a human reviews before anything merges.
- Baseline (2026-12-19, before changes): gate passes (146 tests). `npm audit`: 15
  vulnerabilities (1 low, 10 moderate, 2 high, 2 critical), all dev-only;
  `npm audit --omit=dev` clean.
- Environment quirk: npm 10.9.9 (bundled with local Node 22) crashes in `npm update` /
  `npm audit fix` with `Cannot read properties of null (reading 'edgesOut')` (arborist bug).
  Dependency changes were therefore made with `npx npm@11` (11.21.3); the resulting lockfile
  installs cleanly with both npm 10 (`npm ci` on Node 22) and npm 11.19 (`npm ci` on Node 24).

### Step results
1. **Non-breaking fixes** — `npm audit fix` + `npm update` + range bumps (Playwright 1.66.1,
   typescript-eslint 8.76.0, Vitest 4.1.12, Prettier 3.10.3, proj4 2.23.0,
   eslint-config-prettier 10.2.0, @types/node 25.9.13). Audit 15 → 3. Gate passed; e2e smoke
   passed on Playwright 1.66.1.
2. **xlsx removed.** Choice: hand-rolled reader on `yauzl` (already a devDependency) instead
   of another spreadsheet library, because the script only needs raw cell values from one
   sheet of one checked-in workbook (shared strings + numbers; no formats, dates or formulas
   needed), so a ~130-line reader avoids adding any new dependency. Numeric SIC labels
   (e.g. `10.1`, `11.07`) are stored with the General format, so `String(value)` reproduces
   SheetJS's formatted text. Regenerated `ons_intensity_map.json` is byte-identical except the
   `generated_at` timestamp (the script always stamps the current time; the same diff appears
   when running the old SheetJS version). `xlsx` is gone from `package.json` and the lockfile.
3. Majors (each its own commit, all gated):
   - **csv-parse 7.0.3** — 7.0.0 changelog says "published by mistake, there is no breaking
     changes"; 7.0.2 fixes GHSA-8cw4-87c7-c6xx. SBTi snapshot regenerated identically (except
     `generated_at`). OS Open Names script could not be run end-to-end (needs a downloaded
     `data/os-open-names.zip`; api.os.uk not reachable here); its stream + sync csv-parse calls
     were smoke-tested with the same options.
   - **esbuild 0.28.2** — breaking change is only install-script integrity checks; fixes
     GHSA-g7r4-m6w7-qqqr. Extension, widget and server bundles byte-identical to 0.27.7.
   - **@types/chrome 0.3.10** — typecheck clean, no source changes.
   - **jsdom 31.3.0** — all unit tests pass unchanged. Release notes could not be read (GitHub
     release pages / changelog not reachable through the proxy); relied on the test suite.
     jsdom 30+ requires Node `^22.22.2 || ^24.15.0 || >=26`, i.e. it drops Node 20 (CI moves
     to 24 in step 5).
   - **Vitest 5.1.2** — tests pass unchanged. Renamed `vitest.config.ts` → `vitest.config.mts`
     to fix the "ESM syntax in a file loaded as CommonJS" config-loader warning (adding
     `"type": "module"` would break CommonJS `eslint.config.js`). Side effect: ESLint's
     `**/*.ts` glob no longer lints the 7-line config (it was not in `tsconfig` either).
     Vitest docs site was not reachable; migration guide not read.
   - **ESLint 10.17.0** — no config change. Read the official 10.0.0 migration guide: the
     relevant items (eslintrc removal, `eslint:recommended` changes, config lookup) don't apply
     to this flat config. Verified the same 113 files are linted with 0 messages and the
     resolved rules (`--print-config` for a `.ts`, `.mjs` and `.js` file) are equivalent; the
     only diff is ESLint 10 printing default options for the already-off core `no-unused-vars`.
4. **TypeScript 7.1.2 — not adopted (stays on 5.9.3).** `tsc --noEmit` is fast (~1.3 s) but
   reports 1 error (`src/features/page_score/index.ts:954`, `HTMLElement.hidden` is now
   `boolean | "until-found"` in the DOM lib). The blocker is lint: typescript-eslint 8.76
   supports `typescript >=4.8.4 <6.1.0` and fails with "typescript-eslint does not support TS
   7.0" — the `typescript@7` package no longer exposes the classic JS compiler API. Reverted.
5. **CI** — Node 20 → 24, `actions/setup-node` v4 → v7 (latest v7.2.0), `actions/cache` v4 → v6
   (latest v6.1.0); versions found via `git ls-remote --tags` because `gh api` is not enabled
   for these repos in this session. `@types/node` → `^24.19.5`. Did **not** add
   `engines.node`: the package is private/unpublished, npm only warns on engines mismatch, and
   jsdom/ESLint already emit EBADENGINE warnings on unsupported Node, so a root field adds
   little beyond another place to keep in sync with CI.

### Validation run
- Full gate after every step on Node v22.23.5 (local default): all passed, 36 files / 146 tests.
- Final: `npm ci` + full gate on Node v24.22.3 (`/opt/node24`, mirroring CI) — passed.
- Final: `npm ci` (npm 10) + full gate on Node 22 — passed.
- `npm audit` → **found 0 vulnerabilities**; `npm audit --omit=dev` → 0.
- E2E (xvfb, Node 24, Playwright 1.66.1): `annotates_cards` smoke **passed**. Playwright 1.66
  expects Chromium revision 1260 but only 1243 is preinstalled, so runs used a scratch
  `PLAYWRIGHT_BROWSERS_PATH` with `chromium-1260` / `chromium_headless_shell-1260` symlinked to
  the preinstalled 1243 builds (no `playwright install`). Full suite: 5/6 passed;
  `page_score_jobposting.spec.ts` fails with "element(s) not found" — it fails identically on
  the untouched base commit `2c8376b` (Playwright 1.63, native 1243 browser), so it is
  pre-existing in this environment, not a regression.
- `git diff --check 2c8376b..HEAD` clean.
