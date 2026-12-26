# Task: Shortlist and compare jobs in the widget
Owner agent/tool: Claude Code
Branch: claude/admiring-dijkstra-r06ysj

## Request
"Build shortlist first then open PR"

## Conflicts with AGENTS.md (recorded before proceeding)
| Rule | Conflict | Options | Chosen |
|---|---|---|---|
| One task per branch | The user wants the shortlist in before the PR for the rebuild | (a) separate branch and PR, (b) same branch, own commits | (b), as asked |

## Scope
Will change:
- Visitors can shortlist up to three jobs, from a listing card, its dialog or a job page
- A "Compare" button appears once something is shortlisted, on every page that runs the widget
- Side-by-side view: time, cost, carbon, money left after tax and travel, employer facts, and
  one line that sums up the trade-off
- Pay is read from listing cards, so a job shortlisted there can be compared on money
- Pages restored by the Back button pick up changes made on the page after it
- `shortlist: false` turns it off

Won't change:
- The API, or what is sent to it. The shortlist stays in the visitor's browser
- The extension

## Validation (commands)
See the handoff note for results.
