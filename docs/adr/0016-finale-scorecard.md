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

- **General judge** (`judge`): scores the criteria in `config.groups.general` (default: 8 criteria: 4 from Round 1, Real problem and clear impact, Fresh idea, Easy to use and usable in real life, Can grow; and 4 new, Pitch and delivery, Live demo, Progress since Round 1, Responsible AI and safety). Progress and Responsible AI are scored from the stage only, with a stage-only level text.
- **Technical judge** (`technical`): Ariel Yip and Andrian. Scores `config.groups.technical` (default: Built on AWS, Live Demo, Progress, Responsible AI, Technical Depth) and fills a Progress Evidence record per team, each their own. Live demo, Progress and Responsible AI are shared with the general judges: pooled, one average per criterion over all judges, one vote each.
- **Operator** (`admin`): own PIN. Everything else is read-only for judges.

A finale token is not valid on `/r1` or the Grand Final routes, and the other way round (tested).

## Configuration (all data, in `FIN#META/config`)

Criteria (key, name, question, segment, level text, weight), finalists in presentation order, `groups`, `combine`, `progress`, `tieBreak`, `deadline`, `liveDemoKey`, `progressKey`, `backupVideoCap`, limits. Defaults: criteria text and weights from `finale/finale-scoring-package.md` (Part 1.2 to 1.4).

- `combine.mode`: `pooled` (default; every score counts equally per criterion) or `panel` (each group's average per criterion gets its share: `combine.perCriterion[key]` else `combine.defaultShare`).
- `progress.mode`: `evidence` (default; the technical judges' rating is shown to the operator only) or `weighted` (`progress.evidenceShare` of the Progress criterion comes from the mean evidence rating, the rest from the sheets).
- `tieBreak`: criterion keys, highest average first, then `manual` (operator order). Default `live_demo, progress, d1 (Real problem and clear impact), manual`.
- Weights, the combination rule and the Progress mode never reach a judge (the judge view of the config strips them; tested).
- Default criteria (10): Round 1 keys `d1`, `d3`, `v2`, `v4`, `d2` (Clear pitch `d5` is merged away) and new `pitch_delivery` (Clear pitch + Stage delivery, 6:00 counted once), `live_demo`, `progress`, `responsible_ai`, `tech_depth`. `progress` and `responsible_ai` carry the general judges' stage-only level text; the technical judges use the evidence text in the guide.
- `finalists[].round1Card`: optional `{ image, line }`, the committee's Round 1 card shown on the team page labelled "Round 1", hidden when empty. Validation keeps only an https `image` and a one-line `line` (max 200 characters) and drops any other field, so no score, rank or note can reach a judge (tested). Cards do not change scoring, so the operator can edit them in the config without force. Loader: `npm run seed:finale-cards` (rehearsal by default; `APPLY=1` writes a backup first). Format: `api/scripts/finale-round1-cards.example.json`.

## Rules the server enforces

Only criteria of the judge's group are accepted. Submit needs every criterion of the group. A sheet needs a higher version than the stored one (409 with the stored copy). Locked, past the deadline, or absent judge: 423 and nothing is stored; the device keeps the sheet and shows "Not submitted". The backup-video tick is stored as given; the operator applies the Live Demo cap by hand (a correction with a reason, audited). General judges see neutral evidence facts only (no rating, comment or coached flag); a technical judge sees only their own record.

## Not built (decisions for the owner)

The calibration step between the two technical judges, and the score collector's Evidence Summary page (package Part 3.6 to 3.8) are not in the app. The coached-closely flag and both records are shown to the operator for that.

## Update 2026-12-16: severity centering, AI technical judge, tablet layout

- `severity.centering` (`off` default, `judge`): each group's judges are shifted by their distance from the group mean total before pooling. Only judges who submitted every team count, and a group needs two. The board shows the raw total and raw rank next to the total used. Decided and frozen on Thursday night.
- `aiJudge.mode` (`equal` default, `advisory`). The AI technical judge (Kiro) is a technical-group judge with `ai: true` and its own PIN. It sends a written `reasons` entry per criterion (required to submit, at most 600 characters; refused from any other judge). `advisory` leaves its sheets out of every average, total, rank and tie-break; the 2+ level disagreement flag between any two technical judges still uses them. Human judges only ever read their own sheets, so Kiro cannot change a human's score.
- Default tie-break is Live Demo, then Progress, then the operator's manual order (the judges' paper top-3 tally). Real problem is no longer a tie-break step.
- Judge screens are tablet-first (>= 700 px): level buttons carry their descriptor, targets are at least 44 px, and in landscape the Round 1 card stays in a sticky left column.

## Update 2026-12-16 (final rubric v3): 4 general judges, validators, 8 criteria

Supersedes the technical-judge, evidence, AI judge, severity and group/combine parts above.

- Only the 4 general judges score. Group `technical` is now `validator` (role `validator`). Validators never score. Each writes a validator note per team: a label (`verified`, `partly`, `not_verified`) and two lines (200 characters each), no number. Route `PUT /fin/validator-notes/{teamId}`; stored under `FIN#NOTE`. General judges see the label and lines of the latest complete note per team; the operator sees all notes.
- 8 criteria, scale 1-4: A1 Live demo 15, A2 Presentation and time 10, B1 Size and proof 15, B2 Why this improvement 10, B3 Users and answer quality 10, B4 AWS technical and safe AI 10, C1 Why It Matters 20 (group C is "Case for choosing us"), C2 Can grow 10. The weights must sum to 100 (validated). Expected sheets = general judges x teams (4 x 10 = 40).
- `validation.caps`: Partly verified caps B1 and B2 at 3, Not verified at 2. Applied to each score when results are computed (a score above the cap counts as the cap); the results show the total without the cap and a cap note. The judge screen shows the cap as text next to B1 and B2. Verified, or no note yet, caps nothing.
- Lock needs all sheets and one complete validator note per team, or `force`.
- Tie-break: A1, then B1, then the operator's order (the judges' top-3 tally), then the operator decides. Removed: groups, combine, severity centering, the AI judge, progress blending, the Progress Evidence record.


## Update 2026-12-16 (review fixes): excluded judge, strictest label, reviewed level text

- Conflict of interest (owner ruling: Ahmad Gilang I.R. still scores). `config.excluded: {judgeId, teamId}[]`, set by the operator (chair) with `PUT /fin/admin/excluded/{judgeId}/{teamId}` `{ excluded, reason }`: audited (`exclude_judge` / `include_judge`), version + 1, refused (423) while locked, reason required. The pair is skipped in expected sheets, `provisional`, `submitted` and the lock check, so the lock needs no `force`. A sheet already submitted for an excluded pair is ignored. Judges see nothing: `judgeView` drops `excluded`, and `state` for a judge never carries it.
- Aggregation for a team with an excluded judge: each present judge's score is shifted by that judge's offset per criterion (the judge's mean over the teams they scored, minus the mean of those judge means), clamped to 1-4, then averaged, then the validator cap applies. With every judge present the offsets cancel, so other teams use the plain mean and are unaffected. The operator board shows the chip "3 judges" on the team. Shortcut: offsets come from submitted sheets only, so they are rough until most sheets are in; the numbers are provisional until then anyway.
- Two complete validator notes that differ: the strictest label (and its lines) is used for the caps and for what judges see; a later lenient note no longer replaces it. `labelsDiffer` lists the teams; the board shows "Labels differ" and the lock needs `force` until the validators agree.
- Level text from the independent review: A2 L3 "finishes by 6:00"; B1 L1 and L4 no longer cite the Day-1 note or a "big" gain; B3 is about the app as it is today; C1 L4 asks for proof about users. A1 `how`: a failed demo caps only A1 (2); a backup video recorded from the locked app counts as shown for B1, B3 and B4. Percent range is 25-100.
