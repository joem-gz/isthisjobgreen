# Task: Rebuild the widget around the job seeker
Owner agent/tool: Claude Code
Branch: claude/admiring-dijkstra-r06ysj (session-assigned; AGENTS.md prefers `agent/…`, kept the assigned branch)

## Request
"Review the current widget and rebuild it to be more useful to job seekers - brainstorm ideas
including other data sets to integrate, and give the UX more polish. Make it delightful to use!"

## Conflicts with AGENTS.md (recorded before proceeding)
| Rule | Conflict | Options | Chosen |
|---|---|---|---|
| Small, reviewable diff / minimal change | The user asked for a rebuild | (a) restyle only, (b) rebuild in separate commits | (b), one commit per concern |
| No new network calls without approval | New data sets were requested | (a) call providers from the browser, (b) ship snapshots on the server and reuse the existing same-origin endpoint | (b): no new hosts, no new partner route |
| No production default changes | `WIDGET_HOME_*` (central London) drives today's number | (a) change the default, (b) leave the API alone and stop the widget showing that number as the visitor's commute | (b) |

## Review findings
1. The commute is measured from central London for everyone, always by car. A Manchester job
   shows ~12 tonnes a year to a job seeker who lives in Manchester.
2. Place names shared by several places resolve to the first match. 34 of 153 common job towns
   were wrong (Cambridge -> a suburb in Yorkshire, Newport -> a village in the Highlands).
3. `kgCO2e/yr` on its own gives no sense of scale, and nothing on time or money.
4. SBTi employer data is on the server but never reaches the widget.
5. "Hybrid remote in Leeds" is scored as fully remote (0 kg).
6. Each listing card carries a badge, a button and an attribution line: noisy at 20 cards a page.
7. Failures have no retry.

## Scope
Will change:
- Widget UI, split into small modules
- Score API response: additive `place` and `employerSignals` fields; postcode districts accepted in `locationName`
- Shared place resolver ranking (also corrects the extension)
- Server data snapshots: postcode districts, railway stations

Won't change:
- Public widget API (`init`, `renderAll`, `resolveScoreEndpoint`, option names) or existing SSR payloads
- Existing API fields, auth, rate limits, defaults
- Extension UI and scoring

## Success criteria
- A visitor enters a postcode or town once and every job on the site shows their own time, cost and carbon
- Only the first half of a postcode leaves the browser; travel choices never do
- Old partner payloads still render

## Validation (commands)
See the handoff note for results.
- `npm run lint`, `npm run typecheck`, `npm test`
- `npm run build`, `npm run check:extension-package`, `npm run build:widget`, `npm run server:build`
- `npx playwright test tests/e2e/widget_*.spec.ts --trace off`
- Screenshots at 1100px and 360px, on normal and hostile host CSS
