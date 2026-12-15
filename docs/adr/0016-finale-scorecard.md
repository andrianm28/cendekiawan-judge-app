# 0016. Grand Finale scorecard ("finale" stage)

Status: proposed (PR only; not deployed, not seeded).

## Decision

The Grand Finale (Fri 18 Dec 2026, 10 finalists, 6-minute talk with a live demo, no Q&A) is a separate module next to Round 1. Round 1 code, routes, data and tests are not changed.

| Part | Where |
|---|---|
| API routes `/fin/*` | `api/src/finale/` (`routes.ts`, `service.ts`, `store.ts`, `dynamoStore.ts`, `seed.ts`) |
| Shared rules (config, scoring, ranking, CSV) | `web/src/finale/domain/` |
| Screens | `web/src/finale/` (open with `?mode=finale` or build with `VITE_MODE=finale`) |
| Storage | the same DynamoDB table, every partition key starts with `FIN#` (`FIN#META`, `FIN#SHEET`, `FIN#EVID`, `FIN#AUDIT`) |
| Seed and undo | `api/scripts/seed-finale.ts`, example input `api/scripts/finale-seed.example.json` |

## Roles (separate PINs, session sub is `fin:<id>`)

- **General judge** (`judge`): scores the criteria in `config.groups.general` (default: 7 criteria: Real problem and clear impact, Fresh idea, Easy to use and usable in real life, Can grow, Clear pitch, Stage delivery and timing, Live demo).
- **Technical judge** (`technical`): Ariel Yip and Andrian. Scores `config.groups.technical` (default: Built on AWS, Live Demo, Progress, Responsible AI, Technical Depth) and fills a Progress Evidence record per team, each their own.
- **Operator** (`admin`): own PIN. Everything else is read-only for judges.

A finale token is not valid on `/r1` or the Grand Final routes, and the other way round (tested).

## Configuration (all data, in `FIN#META/config`)

Criteria (key, name, question, segment, level text, weight), finalists in presentation order, `groups`, `combine`, `progress`, `tieBreak`, `deadline`, `liveDemoKey`, `progressKey`, `backupVideoCap`, limits. Defaults: criteria text and weights from `finale/finale-scoring-package.md` (Part 1.2 to 1.4).

- `combine.mode`: `pooled` (default; every score counts equally per criterion) or `panel` (each group's average per criterion gets its share: `combine.perCriterion[key]` else `combine.defaultShare`).
- `progress.mode`: `evidence` (default; the technical judges' rating is shown to the operator only) or `weighted` (`progress.evidenceShare` of the Progress criterion comes from the mean evidence rating, the rest from the sheets).
- `tieBreak`: criterion keys, highest average first, then `manual` (operator order). Default `live_demo, progress, d1 (Real problem and clear impact), manual`.
- Weights, the combination rule and the Progress mode never reach a judge (the judge view of the config strips them; tested).

## Rules the server enforces

Only criteria of the judge's group are accepted. Submit needs every criterion of the group. A sheet needs a higher version than the stored one (409 with the stored copy). Locked, past the deadline, or absent judge: 423 and nothing is stored; the device keeps the sheet and shows "Not submitted". The backup-video tick is stored as given; the operator applies the Live Demo cap by hand (a correction with a reason, audited). General judges see neutral evidence facts only (no rating, comment or coached flag); a technical judge sees only their own record.

## Not built (decisions for the owner)

The calibration step between the two technical judges, and the score collector's Evidence Summary page (package Part 3.6 to 3.8) are not in the app. The coached-closely flag and both records are shown to the operator for that.
