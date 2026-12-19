# Handoff: claude/ecstatic-babbage-p1zomw

## Summary
- Tech debt audit: docs/reviews/2026-12-19-tech-debt-audit.md.
- Phase 1 fixes from sub-agent branches merged here serially (see git log merge commits).

## Key files
- docs/reviews/2026-12-19-tech-debt-audit.md
- agents/tasks/2026-12-19-*.md, agents/handoff/agent/*.md

## How to verify
npm ci && npm run lint && npm run typecheck && npm test && npm run build && npm run check:extension-package && npm run build:widget && npm run server:build && npm audit

## Behavior changes
- See each merged branch's handoff note.

## Risks / edge cases
- See each merged branch's handoff note.

## Follow-ups
- Phase 2/3 items in the audit doc.
