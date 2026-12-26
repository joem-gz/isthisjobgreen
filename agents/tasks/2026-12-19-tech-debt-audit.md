# Task: Tech debt audit + Phase 1 remediation

## Scope
Audit the repo for tech debt (follow-up to the 2026-10-02 review) and run the high-impact fixes in parallel sub-agents.

## Files likely touched
- docs/reviews/2026-12-19-tech-debt-audit.md (this branch)
- Sub-agent branches: agent/dependency-security-upgrades, agent/widget-bundle-size, agent/extension-release-package

## Success criteria
- Prioritised, scored audit committed.
- Each sub-agent branch passes the full validation gate and has its own task + handoff note.

## Plan (short)
- Re-verify October findings, run audit/outdated/builds, score items.
- Sub-agents in isolated worktrees, one concern each, non-overlapping files.
- Merge branches serially into the session branch.

## Validation (commands)
- npm run lint / typecheck / test / build / check:extension-package / build:widget / server:build — all pass at 2c8376b.

## Risks / edge cases
- Dependency majors: AGENTS.md says pause on major upgrades. The user explicitly asked for out-of-date libraries to be updated, so majors are done one commit each and reverted if not mechanical.

## Decisions / notes
- Conflict: AGENTS.md wants one `agent/<topic>` branch per task; this cloud session may only push `claude/ecstatic-babbage-p1zomw`. Options: (a) push each agent branch separately (needs user OK), (b) merge them serially into the session branch as separate merge commits. Chose (b) for now; the per-task local branches stay reviewable as merge commits, and can be pushed separately if the user approves.
