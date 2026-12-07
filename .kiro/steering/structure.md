---
inclusion: always
---

# Repository structure and rules

```
api/            Lambda API: src/handler.ts (routes), service.ts (business rules), auth.ts, dynamoStore.ts / store.ts, scripts/ (seed, dev), template.yaml (SAM)
web/            Tablet/operator/stage app: src/domain (scoring, rubric, ranking, ties, deliberation, teams.ts), src/storage, src/sync, src/ui, judges.ts, public/ (sw.js, brand/ KVs, juri/ brief), sim/
docs/HANDOFF.md Full handoff (Indonesian): architecture, deploy, event-day runbook, decisions, PR history, open work
docs/adr/       ADR 0001–0011 (add a new one for any rule change)
docs/materi/    HTML sources of the judge brief, judge list, participant criteria; judge tutorial
docs/agents/    Issue tracker (GitHub Issues via gh) and triage labels
tools/          Door prize wheel (separate static site + stack), tutorial/screenshot scripts
CONTEXT.md      Domain glossary
```

Main edit points for a new edition: teams (`web/src/domain/teams.ts`), judges (`web/src/judges.ts`, plus operator "Edit judge" in production), rubric (`web/src/domain/rubric.ts` + `scoring.ts` + ADR), category KVs (`web/public/brand/`, credits in `KV-CREDITS.md`).

## This repository is PUBLIC. Never commit:
- Judge or operator PINs, `TokenSecret`, tokens, AWS keys or any credential.
- Participant name lists (personal data), e.g. door prize TSVs; `.gitignore` already excludes `tools/doorprize/*.tsv` and the generated wheel page.
- AWS account IDs, ARNs, bucket names, distribution IDs or other account-specific identifiers. Read them from stack outputs or parameters at deploy time.
- Event results (scores, locked result exports).

## Workflow
- Work on a branch and open a PR to `main`; no direct pushes to `main`.
- Run `npm test` (both packages) and `npm run lint` (web) before a PR; run `npm run sim` when touching sync, lock, reset or absence.
- Production deploys only with the owner's explicit OK naming the PR.
