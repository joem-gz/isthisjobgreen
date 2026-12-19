# Tech debt audit

Date: 2026-12-19

Scope: whole repo at `2c8376b` (`main`, after PRs #13–#21).

Method: re-checked every item in `docs/reviews/2026-10-02-security-tech-debt-review.md`, then ran `npm audit`, `npm outdated`, all checks and all builds, and looked at bundle sizes and module sizes.

Scoring: Priority = (Impact + Risk) × (6 − Effort), each 1–5. Higher is more urgent.

## Baseline

| Check | Result |
| --- | --- |
| `npm run lint` | pass |
| `npm run typecheck` | pass (was 42 errors in October) |
| `npm test` | pass: 36 files, 146 tests |
| `npm run build`, `check:extension-package`, `build:widget`, `server:build` | pass |
| `npm audit --omit=dev` | 0 findings |
| `npm audit` (dev tree) | 15 findings: 2 critical, 2 high, 10 moderate, 1 low |

## What the October review fixed

These are closed. No further action needed:

- SEC-01 widget auth. The server now rejects direct browser calls, and partners proxy through a same-origin endpoint.
- SEC-02 body limits and validation (`server/request_body.ts`, strict request parsing).
- SEC-03 provider proxy boundary.
- SEC-04 least privilege. The manifest now matches only `https://www.reed.co.uk/jobs*`, and host permissions are limited to the APIs it calls.
- SEC-05 and SEC-06 cache key and link-scheme hardening.
- SEC-08 bounded rate limiter and upstream timeouts.
- TD-01 typecheck is enforced in CI.
- TD-03 CI builds every shipped surface.
- TD-05 config validation (`server/config.ts`).
- TD-02 is partly done. The content script dropped from about 7 MB to 89 KB. The index still lives in the service worker, server and widget.

## Prioritised list

| # | Item | Type | I | R | E | Score | Status |
| - | ---- | ---- | - | - | - | ----- | ------ |
| 1 | Partner widget ships a 7.4 MB bundle | Architecture | 5 | 3 | 2 | **32** | Done: 7.4 MB → 29 KB |
| 2 | Extension package contains 12.7 MB sourcemaps and stray widget files | Infrastructure | 3 | 2 | 1 | **25** | Done: 20.5 MB → 7.5 MB |
| 3 | CI on Node 20 (end of life since April 2026) | Infrastructure | 2 | 3 | 1 | **25** | Done: Node 24, setup-node v7, cache v6 |
| 4 | Vulnerable dev tooling, including `xlsx` with no fix | Dependency | 2 | 4 | 2 | **24** | Done: audit 15 → 0, xlsx removed |
| 5 | No refresh process for the SBTi, ONS and Open Names data | Documentation | 3 | 3 | 2 | **24** | Backlog |
| 6 | No secret scanning; CI token has default permissions | Infrastructure | 1 | 3 | 1 | **20** | Backlog (quick win) |
| 7 | Undocumented legacy `CarbonRank*` public widget API | Documentation | 1 | 2 | 1 | **15** | Backlog |
| 8 | Major dev-tool versions behind | Dependency | 2 | 2 | 3 | **12** | Done except TypeScript 7 |
| 9 | One tsconfig mixes DOM, Node and test types | Code | 2 | 2 | 3 | **12** | Backlog |
| 10 | Service worker still carries the 7.3 MB location index | Architecture | 3 | 2 | 4 | **10** | Backlog |
| 11 | Large modules with mixed responsibilities | Code | 3 | 2 | 4 | **10** | Backlog |
| 12 | Stale package metadata | Code | 1 | 1 | 1 | **10** | Backlog |

## Items

### 1. Partner widget ships a 7.4 MB bundle (score 32)

- **Evidence:** `widget.js` is 7,397,744 bytes and `widget.js.map` is 12.7 MB. `widget/src/index.ts:8` imports `src/geo/place_resolver.ts`, which pulls in the whole `src/data/uk_places_index.json`.
- **Why it matters:** every partner job page downloads and parses 7 MB to show one badge. That slows partner pages and is the strongest argument a partner has against embedding us. The work is also redundant. The widget can only score through the server, and `server/widget_service.ts` `resolveLocation` already resolves `locationName` with the same resolver. Sending browser-computed coordinates also means the server trusts client input for scoring and caching.
- **Fix:** send `locationName`, let the server resolve it, and add a bundle-size guard to `scripts/build_widget.mjs`. Also move the widget output to `dist/widget`.
- **Effort:** about 1 day.

### 2. Extension package contains sourcemaps and stray files (score 25)

- **Evidence:** `dist/` is 46 MB. `service_worker.js.map` is 12.7 MB. `build:widget` writes widget files into the same `dist/`. `scripts/build.mjs` never cleans `dist/`.
- **Why it matters:** the folder you load or zip for the Chrome Web Store is mostly debug maps plus files that don't belong to the extension. That makes uploads larger and exposes full source.
- **Fix:** clean before building, make sourcemaps opt-in for release builds, and have `check_extension_package.mjs` fail on `.map` files or unreferenced files.
- **Effort:** under half a day.

### 3. CI on an end-of-life Node (score 25)

- **Evidence:** `.github/workflows/ci.yml` uses `node-version: "20"`, `actions/setup-node@v4` and `actions/cache@v4`. Node 20 went end of life in April 2026. `@types/node` is `^25`, which doesn't match any runtime the project actually uses.
- **Why it matters:** CI runs on a Node that gets no security fixes. Mismatched Node types can hide API mistakes.
- **Fix:** move to Node 24 LTS, bump the actions, and align `@types/node` to 24.
- **Effort:** 1 hour.

### 4. Vulnerable dev tooling (score 24)

- **Evidence:** `npm audit` reports critical `vite` (through vitest) and `cross-spawn`, high `ws` and `xlsx`, and moderate `@typescript-eslint/*`, `minimatch`, `semver`, `vitest` and `csv-parse`. `xlsx` 0.18.5 has prototype pollution and ReDoS advisories, and npm has no fixed version. It is used only by `scripts/build_ons_intensity.mjs`.
- **Why it matters:** runtime bundles are not affected. Developer machines and CI are, especially through the Vite dev server and when parsing workbooks.
- **Fix:** run `npm audit fix` and in-range bumps. Replace `xlsx` with a small reader built on `yauzl`, which is already a dependency.
- **Effort:** about half a day.

### 5. No data refresh process (score 24)

- **Evidence:** the SBTi snapshot is `sbti_targets_uk_companies20260127.csv`, about 11 months old. The ONS workbook and the OS Open Names index have no recorded source version or refresh steps. Build scripts exist (`scripts/build_sbti_snapshot.mjs`, `build_ons_intensity.mjs`, `build_open_names_index.mjs`), but README only names the sources.
- **Why it matters:** the product's value is whether its employer signals are accurate. A stale SBTi list misses employers who have set targets since January, and nobody knows how to refresh it.
- **Fix:** write a short runbook covering where to download each source, which script to run, and how to verify the output. Record the source date in each generated file's metadata. Set a refresh schedule, quarterly for SBTi.
- **Effort:** half a day, plus a person to download the sources.

### 6. Secret scanning and CI token permissions (score 20)

- **Evidence:** no secret-scanning config. `ci.yml` has no `permissions:` block, so the job gets the repo's default token permissions. The October review (SEC-09) found real-looking credentials in an ignored local `server/.env`.
- **Fix:** add `permissions: contents: read` to the workflow. Turn on GitHub secret scanning and push protection in repo settings, which needs no code. Adding a third-party scanner action is optional and needs approval under `AGENTS.md`.
- **Effort:** 30 minutes. This was held back only because the dependency agent is already editing `ci.yml`.

### 7. Legacy `CarbonRank*` identifiers in the public widget API (score 15)

- **Evidence:** `window.CarbonRankWidget`, `data-carbonrank` and `carbonrank-widget__*` classes appear in `docs/widget/partner-guide.md` and `widget/src/index.ts`, while the product is now "IsThisJobGreen?".
- **Fix:** state in the partner guide that these names are a stable compatibility API. If a rename is wanted, plan a versioned migration with aliases.
- **Effort:** 1 hour for the doc.

### 8. Major dev-tool versions behind (score 12)

- **Evidence:** eslint 9 vs 10, vitest 4 vs 5, jsdom 27 vs 31, typescript 5.9 vs 7.1, esbuild 0.27 vs 0.28, csv-parse 6 vs 7, `@types/chrome` 0.1 vs 0.3.
- **Fix:** upgrade one at a time, each in its own commit, and revert any that need more than mechanical changes. TypeScript 7 (the native compiler) is evaluate-only.
- **Effort:** about 1 day.

### 9. One tsconfig for every runtime (score 12)

- **Evidence:** `tsconfig.json` includes `src`, `server`, `widget`, `tests` and `scripts` with `lib: DOM` and `types: [chrome, node]` together.
- **Why it matters:** extension code can call Node APIs, and server code can touch `window`, without the compiler complaining.
- **Fix:** add per-surface tsconfigs with project references, and keep `npm run typecheck` as the single entry point.
- **Effort:** about 1 day.

### 10. Location index in the service worker (score 10)

- **Evidence:** `service_worker.js` is 7.4 MB and is parsed every time Chrome wakes the worker.
- **Fix:** compact the index, for example by quantising coordinates and dropping unused fields, or load it lazily from a packaged file. Measure the worker's cold start first.
- **Effort:** 2–3 days.

### 11. Large modules (score 10)

- **Evidence:** `src/features/page_score/index.ts` (1,098 lines), `widget/src/index.ts` (780), `server/widget_service.ts` (547), `server/index.ts` (517).
- **Fix:** split along existing seams: view, state and orchestration for page score; extract, render and API client for the widget; handlers and HTTP adapter for the server. Each split should be its own behavior-preserving PR. Do these alongside feature work in those files, not as a standalone project.

### 12. Stale package metadata (score 10)

- **Evidence:** in `package.json`, name is `gsc-jobsearchplugin`, `main` is `index.js` (no such file) and version is 1.0.0, while the manifest version is 0.1.0.
- **Fix:** set `"private": true`, drop `main`, and decide which version string is the source of truth.

## Remediation plan

**Phase 1 (in progress, this session):** items 1, 2, 3, 4 and 8, on three local branches. Merge them one at a time.

**Phase 2 (next sprint, small slices):**
- Item 6 (30 min), once the dependency branch has merged.
- Item 5, a data refresh runbook and SBTi refresh.
- Items 7 and 12, docs and metadata, in one small PR.

**Phase 3 (alongside feature work):**
- Item 9, split tsconfigs.
- Item 10, service worker index. Measure before changing anything.
- Item 11, split modules whenever a feature touches them.

## Phase 1 outcome (2026-12-19)

The three branches were merged one at a time into `claude/ecstatic-babbage-p1zomw`. Each branch's handoff note in `agents/handoff/agent/` has the details.

- **Checks:** lint, typecheck, unit tests (38 files, 164 tests) and every build pass. `npm audit` reports 0 vulnerabilities.
- **E2E:** smoke plus the 3 widget specs pass (4/4).
- **Deferred:**
  - **TypeScript 7.** typescript-eslint 8.x doesn't support it yet. Only one type error showed up (`page_score/index.ts:954`, the `hidden` type).
  - **`actions/checkout`** stays on v6 (v7 is available).
  - **`@types/node`** stays at `^24`, matching the CI runtime.
- **New follow-ups:**
  - **Pre-existing failure:** `tests/e2e/page_score_jobposting.spec.ts` fails with "element(s) not found", including on base `2c8376b`. Investigate it separately.
  - **Zipping:** `dist/widget/` sits inside `dist/`. Leave it out when zipping the extension, or move the extension build to `dist/extension`.
  - **Widget cache:** widget cache keys change, so partner caches start empty after deploy. Deploy scripts must copy widget assets from `dist/widget/`.
  - **Toolchain versions:** jsdom 31 needs Node ≥ 22.22.2 or ≥ 24.15. Playwright 1.66 expects Chromium revision 1260.
