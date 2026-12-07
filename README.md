# CendekiAwan Judge App

Tablet judging app for the Grand Finale of AWS CendekiAwan Bedrock AI Solution (UM, 20 Oct 2026).

```
cd web
npm install
npm run dev      # http://localhost:5173
npm test         # scoring, ranking and storage tests
npm run build
```

## Two modes

- **Local (no `VITE_API_URL`)**: one device, pick a judge, scores stay in the browser (IndexedDB). This is also the fallback if the venue network fails.
- **Connected (`VITE_API_URL` set)**: each judge logs in with a PIN on their own tablet. Every tap is saved on the tablet first and synced every few seconds, so a Wi-Fi drop loses nothing. Every judge scores all 20 teams. The operator PIN opens a board that runs the stage (running order, team on stage, pitch timer, which every tablet follows), shows each judge's sheets, closes categories, corrects scores with a logged reason, renames judges, shows the live leaderboard and runs deliberation. After a rehearsal (UAT), the operator's **Reset event data** (type RESET) wipes scores, ties, closed categories, running order, deliberation and the change log on the server and on every tablet; judges, names and PINs stay. If a category's top finals end equal, the judge who owns that category picks the winner on their tablet.

The connected build also installs a small service worker (`web/public/sw.js`), so a tablet that reloads while the Wi-Fi is down still opens the app and its saved scores.

## Worst-case simulation

`cd web && npm run sim` runs the real API and tablet sync code through bad-day scenarios (throttling when five judges tap at once, a 15-minute outage, hung requests, a revived dead tablet, an absent judge, a mid-event reset, the operator moving on too early) and writes `sim/results.json`.

## Try it locally with the API

```
cd api && npm install && npm run dev                     # API on :8787, in-memory
cd web && VITE_API_URL=http://localhost:8787 npm run dev
```

Demo PINs: judges 1–5 `111111` … `555555`, operator `99999999`.

## Deploy to AWS (SAM)

```
cd api
npm install && npm test && npm run build
sam deploy --guided --template-file template.yaml        # asks for TokenSecret (32+ random chars)
TABLE_NAME=<TableName output> npm run seed               # prints the 5 judge PINs and the operator PIN once

cd ../web
VITE_API_URL=<ApiUrl output> npm run build
aws s3 sync dist s3://<WebBucketName output> --delete
aws s3 cp dist/sw.js s3://<WebBucketName output>/sw.js --cache-control no-cache   # so tablets pick up a new service worker
```

Open the `WebUrl` output on each tablet. To lock CORS to the site, redeploy with `AllowedOrigin=<WebUrl>`.
Re-running the seed issues new PINs and keeps judge names the operator changed.

## Round 1 (async judging)

Round 1 shortlists team entries in stages (by default about 90 entries to a Top 30, then a Top 10). Judges score on their own phone or laptop, at their own time, from each team's deck (PDF), demo video and app link. There is no timer or running order. By default each entry gets 5 judges (k = 5), judge loads differ by at most 1, and an entry's score is the average of its submitted sheets (rounded half-up once). Exact ties across the cut line are flagged for the operator, never broken automatically. The rules are in [ADR 0012](docs/adr/0012-round1-async-judging.md) and [ADR 0013](docs/adr/0013-round1-config-and-stages.md). The Grand Final app is unchanged.

### Modes

- **Round 1 UI**: build with `VITE_MODE=round1`, or open any build with `?mode=round1`. Without either, the Grand Final app runs as before.
- **Mock (no `VITE_API_URL`)**: an in-memory demo backend in the browser with 12 entries and 7 judges. Judge PINs `111111` … `777777`, operator `99999999`. Nothing is saved.
- **Connected (`VITE_API_URL` set)**: the real API under `/r1` on the same Lambda and DynamoDB table (items under pk prefix `R1#`). Each tap is saved on the device first and synced every few seconds, so a dropped connection loses nothing.

### Environment variables

| Variable | Where | Meaning |
| --- | --- | --- |
| `VITE_API_URL` | web build | API base URL **without** `/r1` (the client adds it), e.g. the `ApiUrl` output. |
| `VITE_MODE` | web build | `round1` makes the build open the Round 1 UI. |
| `TABLE_NAME` | API, seed | DynamoDB table (the SAM `TableName` output). |
| `TOKEN_SECRET` | API | Set by the SAM stack; signs Round 1 tokens too. |
| `ADMIN_PIN`, `ROSTER` | `seed:round1` | Operator PIN to set (else one is generated); optional roster JSON to import. |
| `PORT`, `HOST` | `api/scripts/dev.ts` | Local API port (default 8787) and bind address (default 127.0.0.1). |

### Try it locally

```
cd api && npm install && npm run dev                      # API on 127.0.0.1:8787, in memory
cd web && VITE_API_URL=http://127.0.0.1:8787 VITE_MODE=round1 npm run dev
```

The dev API loads 12 demo entries and 7 judges assigned with the first stage's k. Judge PINs `111111` … `777777`, operator `99999999`.

### Deploy

Round 1 reuses the same SAM stack: no new resources. Deploy the API as in [Deploy to AWS (SAM)](#deploy-to-aws-sam), then set the Round 1 operator PIN and, optionally, load the roster:

```
cd api
TABLE_NAME=<TableName output> npm run seed:round1                         # prints the Round 1 operator PIN once
TABLE_NAME=<TableName output> ROSTER=roster.json npm run seed:round1      # also imports { entries, judges } and prints judge PINs once
```

For the web app, either send judges to `<WebUrl>/?mode=round1` on the existing build, or build a Round 1 bundle with `VITE_API_URL=<ApiUrl output> VITE_MODE=round1 npm run build`. A `VITE_MODE=round1` bundle replaces the Grand Final UI in that bucket, so only upload it there when the Grand Final is not running from it.

### Configuration

Nothing about the event is hard-coded in the Round 1 app. The operator edits everything in **Settings** (typed forms, a rubric editor with a live weight preview, JSON export and import with inline errors, **Reset to defaults**). The configuration is stored on the server (DynamoDB `R1#META` / `config`, versioned, every change audited). `web/src/round1/domain/defaults.ts` holds the seed values used only while nothing is stored. Demo data lives only in `web/src/round1/demo.ts` (used by `api/scripts/dev.ts` and the in-browser mock). Design: [ADR 0013](docs/adr/0013-round1-config-and-stages.md).

| Field | Meaning | Default |
| --- | --- | --- |
| `eventName`, `roundTitle`, `subtitle` | Titles on the login, judge and operator screens | AWS CendekiAwan Bedrock AI Solution / Round 1 judging / Score your assigned entries at your own pace |
| `deadlineAt`, `announceAt` | ISO date-times shown in the UI (empty = not set) | 2026-12-08T04:00Z / 2026-12-11T04:00Z |
| `categories[{id,name}]` | Entry categories (import is validated against them) | education, health, environment, finance, govtech |
| `conflictRule{enabled,entryField,judgeField}` | Never assign a judge to an entry where the two fields match (case-insensitive) | on, `university` = `affiliation` |
| `stages[{id,name,cutN,kPerEntry,source}]` | Stages in order. `source` is `all` for the first, `shortlist-of-previous` after | `stage1` "Round 1": cut 30, k 5, all entries; `stage2` "Top 10 selection": cut 10, k 5, stage 1's shortlist |
| `rubric.levelNames` | Four level names | Poor, Fair, Good, Excellent |
| `rubric.criteria[{key,name,segment,question,points,levels{1..4}}]` | Criteria in order; same consecutive `segment` share a heading. Final = round-half-up(100 x sum(points x level) / (4 x sum(points))) | the 8 Grand Final criteria (20, 20, 25, ... points, total 185); same finals as `web/src/domain/scoring.ts` |
| `rubric.noteMaxLen`, `rubric.showWeights` | Note length (0 = no note); show each weight in % to judges | 200, true |
| `texts.*` | Every judge, login and operator string, lock messages, link labels, tab names, reset phrases (`{placeholders}` allowed) | see `DEFAULT_TEXTS` |
| `limits.maxEntries`, `maxJudges`, `maxText`, `maxUrl` | Import limits | 500, 100, 200, 500 |
| `limits.pinLength`, `sessionDays` | Judge PIN digits (4-8); login validity | 6, 365 |
| `limits.loginMaxFailures`, `loginWindowMinutes` | Wrong-PIN lockout | 20, 15 |
| `timing.syncMs`, `pollMs`, `requestTimeoutMs`, `tokenCheckMs` | Judge sync, operator refresh, request timeout, session/config check (ms) | 4000, 8000, 8000, 30000 |
| `csv.filename`, `csv.headers.*` | CSV file name and header labels (`{name}`, `{key}` placeholders) | round1-results.csv, Rank, Entry, ... |

Technical constants that are not settings: id length 40, judge name 80, title/affiliation 120, k at most 20, the 4-8 digit PIN shape, the operator PIN length of 8 in `seed:round1`, device storage keys (`r1-session`, `r1-sheets:`, `r1-entries:`) and the 4-level scale.

Rules for changing it: wording, labels, dates, categories, limits and timing can always change. Changing the rubric's criteria (keys, order, points) or the stages (ids, cut, k, source) after submitted sheets exist is refused with 409 `has_scores` unless forced (audited). Removing a category still used by entries is refused (`category_in_use`); changing stages after a later stage is open is refused (`stage_open`).

### Day-of runbook

1. **Configure.** Settings: check names, dates, rubric, stages (cut and k), limits. Save. Judges' devices pick it up within the session-check interval.
2. **Import the roster.** Operator board → Import. Paste or upload `{ "entries": [...], "judges": [...] }`. Entry links must be https; `appUrl` may be empty. An entry is never given to a judge when the conflict rule matches. The new judge PINs are shown **once**: copy them now. Importing again after sheets are submitted is refused (`has_scores`); tick **Force** only if you mean to discard those sheets.
3. **Assign.** Pick the stage, then Assign → judges per entry (the stage's k) → Preview, then Assign. Fix any reported problem. Manual changes are per entry; dropping a judge who already submitted is refused (`has_sheet`), and a conflict of interest is refused (`conflict`).
4. **Hand out PINs.** Send each judge their PIN and the site URL privately. Judges see only their own entries.
5. **Monitor.** Progress shows sheets per judge and per entry; the Top N tab shows the live ranking, the cut line, any exact tie across it, and the incomplete entries. If a judge cannot finish, tick **Absent**: their unsubmitted entries move to other judges in every open stage; their submitted sheets still count. Fix a wrong score in Scores → Correct, with a reason (audited).
6. **Lock stage 1.** After the deadline press **Lock Round 1** (the stage name). Judge writes are then refused with HTTP 423 `locked`. Corrections still work, with a reason. Reset after a lock needs the locked reset phrase.
7. **Settle ties.** In the stage's Top N tab, a tie across the cut line is shown with the tied entries. Pick exactly the shown number of places (`slots`) and press **Confirm pick** (audited). There is no automatic tie-break.

### Stage 2 runbook (shortlist, then Top 10)

1. Stage 1 must be locked and its cut-line tie (if any) resolved. Open the stage-2 chip, press **Open <stage name>**. If an unresolved tie exists the server answers 409 `tie_unresolved`; if stage 1 has incomplete entries it answers 409 `incomplete_entries` (tick **Force** to leave them out). The shortlist is frozen at that moment and stage 1 can no longer be unlocked.
2. In the stage-2 view: Assign (k from the stage), then judges see a stage switcher (only while more than one stage is open) and score the shortlisted entries. Each judge keeps one sheet per stage. Entries that did not make the shortlist stay as read-only history in stage 1.
3. Monitor, lock, correct, resolve a tie at the stage-2 cut and export CSV exactly as in stage 1. The stage-2 result is the final Top 10 list (`results.shortlist`; CSV via the CSV button on the stage-2 view).
4. Keep the Audit tab (filter by stage) as the record.

### API changes in this version

Stage-bound routes carry the stage id: `GET /r1/state/{stage}`, `PUT /r1/scores/{stage}/{entryId}`, and under `/r1/admin/stages/{stage}/`: `results`, `assign`, `assignments/{entryId}`, `scores/{judgeId}/{entryId}`, `lock`, `resolve`, `open`, `export.csv`. New: `GET /r1/public-config` (no PIN), `GET /r1/config`, `GET /r1/stages`, `PUT /r1/admin/config`. Unchanged: `login`, `admin/import`, `admin/judges/{id}/absent`, `admin/audit`, `admin/reset`.
