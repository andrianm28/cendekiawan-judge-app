# CendekiAwan Judge App

Tablet judging app for CendekiAwan live finals: the stage, the judges' tablets and the operator board. Every event-specific value (teams, judges, categories, rubric, awards, texts, timing) is configured by the operator in **Settings** and stored on the server; see [Live app configuration](#live-app-configuration). Presets: the Grand Final of 20 Oct 2026 at UM (the default seed) and the CendekiAwan National Bedrock Hackathon Grand Finale, 16–18 Dec 2026.

Handoff (architecture, deploy, event-day runbook, decisions, open work): [`docs/HANDOFF.md`](docs/HANDOFF.md). Supporting scripts: [`tools/`](tools/README.md).

```
cd web
npm install
npm run dev      # http://localhost:5173
npm test         # scoring, ranking and storage tests
npm run build
```

## Two modes

- **Local (no `VITE_API_URL`)**: one device, pick a judge, scores stay in the browser (IndexedDB). This is also the fallback if the venue network fails.
- **Connected (`VITE_API_URL` set)**: each judge logs in with a PIN on their own tablet. Every tap is saved on the tablet first and synced every few seconds, so a Wi-Fi drop loses nothing. Every judge scores every team. The operator PIN opens a board that runs the stage (running order, team on stage, pitch timer, which every tablet follows), shows each judge's sheets, closes categories, corrects scores with a logged reason, renames judges, shows the live leaderboard and runs deliberation. After a rehearsal (UAT), the operator's **Reset event data** (type the configured reset phrase, default RESET) wipes scores, ties, closed categories, running order, deliberation and the change log on the server and on every tablet; judges, names and PINs stay. If a category's top finals end equal, the judge who owns that category picks the winner on their tablet.

The connected build also installs a small service worker (`web/public/sw.js`), so a tablet that reloads while the Wi-Fi is down still opens the app and its saved scores.

## Worst-case simulation

`cd web && npm run sim` runs the real API and tablet sync code through bad-day scenarios (throttling when five judges tap at once, a 15-minute outage, hung requests, a revived dead tablet, an absent judge, a mid-event reset, the operator moving on too early) and writes `sim/results.json`.

## Try it locally with the API

```
cd api && npm install && npm run dev                     # API on :8787, in-memory
cd web && VITE_API_URL=http://localhost:8787 npm run dev
```

Demo PINs: judges `111111`, `222222`, … in roster order (UM preset: 5 judges), operator `99999999`. `EVENT_PRESET=grand-finale-dec-2026 npm run dev` starts the API on the Grand Finale preset (no judges: add them in Settings).

## Deploy to AWS (SAM)

```
cd api
npm install && npm test && npm run build
sam deploy --guided --template-file template.yaml        # asks for TokenSecret (32+ random chars)
TABLE_NAME=<TableName output> npm run seed               # prints the judge PINs and the operator PIN once
# PRESET=grand-finale-dec-2026 also stores that preset as the configuration (only if none is stored) and seeds no judges

cd ../web
VITE_API_URL=<ApiUrl output> npm run build
aws s3 sync dist s3://<WebBucketName output> --delete
aws s3 cp dist/sw.js s3://<WebBucketName output>/sw.js --cache-control no-cache   # so tablets pick up a new service worker
```

Open the `WebUrl` output on each tablet. To lock CORS to the site, redeploy with `AllowedOrigin=<WebUrl>`.
Re-running the seed issues new PINs and keeps judge names the operator changed.

## Live app configuration

Nothing about one event is hard-coded in the live app. The operator edits everything in **Settings** on the operator board (typed forms, inline errors, a rubric editor with a live weight preview, **Load preset**, a finalists import, JSON export and import). The configuration is stored on the server (DynamoDB `META`/`config`, versioned, every change audited as `config_update` / `load_preset`); judge accounts and PIN hashes stay in `META`/`judges`. Until something is stored, the *UM Oct 2026* preset is the seed, so an existing deployment behaves as before. Presets live only in `web/src/event/presets/`; design in [ADR 0014](docs/adr/0014-grand-finale-event-config.md).

| Field | Meaning |
| --- | --- |
| `event.name`, `title`, `subtitle`, `dateRange`, `venue`, `timezone` | Shown on the login, home, stage screen, print sheets and deliberation |
| `event.days[{id,label,date,note}]` | Days and sessions, free-form (shown in Settings and kept with the record) |
| `brand.logo`, `logoAlt`, `printLogo`, `partnerLogos[{src,alt}]`, `judgeBriefPdf`, `judgeBriefVideo` | Image and file paths (`/…` or `https://…`); empty brief paths hide the brief |
| `categories[{id,name,image}]` | Categories in presenting order; each is a showcase block (group number = position). `image` is the key visual |
| `teams[{id,order,category,university,universityFull,teamName,appName,appUrl,deckUrl,videoUrl}]` | Finalists; `order` is the default running order inside a category; `appUrl` is the stage-screen QR |
| `judges[{id,name,title,category,absent}]` | Any number. `category` (optional) = the category whose top tie they break. New judges get a PIN on save, shown once; **New PIN** rotates it |
| `pitch.seconds`, `warnSeconds`, `pausable` | Pitch timer length, amber threshold, whether the operator can pause |
| `rubric.levelNames`, `criteria[{key,name,segment,segmentTime,question,subtotal,points,levels}]`, `noteMaxLen`, `showWeights`, `tieHelpKeys` | Final = round-half-up(100 × Σ(points × level) ÷ (4 × Σ points)); consecutive criteria with the same `segment` share a heading; `subtotal` labels (UM: C1, C2) are operator-only averages; `tieHelpKeys` are shown to whoever breaks a tie |
| `awards.mode` | `category-winners` (each category's winner, ordered by score; the UM format) or `overall-top-n` (the N best overall) |
| `awards.ranks[{id,name}]`, `announce`, `manual[{id,name}]` | Rank awards (rank 1 first; in overall mode the list length is N), MC order (`last-first` or `first-first`), awards decided by hand (People's Choice) |
| `deliberation.windowText`, `startTime`, `endTime`, `tieBreaks` | Shown on the deliberation screen; `tieBreaks: false` never puts an exact tie to anyone |
| `texts.*` | Every login, judge, stage and operator label in `web/src/event/texts.ts`, `{placeholders}` allowed, including the login hint and the reset phrases |
| `limits.*` | `maxTeams`, `maxJudges`, `maxText`, `maxUrl`, `pinLength`, `sessionDays`, `loginMaxFailures`, `loginGlobalMaxFailures`, `loginWindowMinutes`, `minPanel` (judges who must stay when one is marked absent) |
| `timing.*` | `syncMs` (tablet), `pollMs` (operator), `stageMs` (stage screen), `requestTimeoutMs`, `liveMs` (judge shown online) |
| `csv.*` | `scoresFilename`, `resultsFilename`, `backupFilename` |

Rules: wording, names, links, dates, texts, limits and timing can always change. Once sheets exist, changing the rubric's keys or points, the team ids or their categories, the category ids or order, or the award structure is refused with 409 `has_scores`; tick **Force** to do it anyway (audited; the event data is then reset because old sheets no longer fit). Removing a judge who has scored also needs Force. After the lock, structural changes are refused with 423.

API: `GET /config` (public: configuration without judges), `GET /admin/config` (with the judge roster, no PINs), `PUT /admin/config {config, force?}` (400 `bad_config` with every error and path; response holds `issuedPins` for new judges), `POST /admin/preset {id, force?}`, `PUT /admin/awards/{awardId} {teamId?, text?}` (manual awards, also after the lock), `PUT /ties/_overall {teamId}` (operator only: a tie across the cut line in overall mode). `/state` now carries `configVersion`; judge objects carry `category` beside `group`.

### Grand Finale runbook (16–18 Dec 2026)

1. **Deploy** as in [Deploy to AWS (SAM)](#deploy-to-aws-sam); `PRESET=grand-finale-dec-2026 TABLE_NAME=… npm run seed` sets the operator PIN (and the preset if nothing is stored yet).
2. **Load the preset.** Operator board → **Settings** → Load preset: *Grand Finale Dec 2026*. Check event name, dates, venue and days.
3. **Import the finalists.** In Round 1, open the Round 1 results tab (Top 10) and press **CSV**. In Settings → Teams → paste or upload that file, keep Top N = 10, press **Import finalists from Round 1 Top 10 export**, check the matched columns and the list, then **Use these 10 teams**. Fix categories, order, long university names and app links in the table if needed.
4. **Judges.** Add every judge (name, role; optionally the category they own). Save: the PINs are shown **once**. Hand them out in person.
5. **Awards and rubric.** Overall Top 3 (Winner, 1st runner-up, 2nd runner-up) and People's Choice are preset; rename or add awards, set the pitch length. Save.
6. **Rehearse**, then **Reset event data** with the reset phrase. Judges and PINs stay.
7. **On the day**: the operator runs the stage (Start with first team, Start timer, Next team), the stage screen follows at `/?screen=stage`. Judges' tablets open the team on stage.
8. **Deliberation**: open the judges' deliberation if scores may change; in Deliberation, settle a tie at the cut line if one is shown, pick the People's Choice, **Lock result**, print the MC sheet (lowest rank first).

### How Round 1 results feed the finale

The import (`web/src/event/finalists.ts`) reads the Round 1 stage CSV written by `web/src/round1/domain/exportCsv.ts` (`Rank, Entry, Team, App, University, Category, Final, Judges done, …`, any header labels from Round 1's `csv.headers` that match the usual names), undoes its formula quoting, sorts by Rank, keeps the Top N, and maps `Category` by id or name onto the configured categories (or creates them). JSON lists and other CSVs work too; columns are matched by name (`team`, `app`, `university`/`organisation`, `category`, `appUrl`, …). Round 1 entry ids become team ids. Nothing is saved until the operator presses Save.

## Round 1 (async judging)

Round 1 scores the ~30 teams the committee picked from all submissions (that pick happens outside the app) and cuts them to a Top 10, in one stage. More stages can be added in Settings but are off by default, and the stage switcher is hidden while there is only one. Judges score on their own phone or laptop, at their own time, from each team's deck (PDF), demo video and app link. There is no timer or running order. By default each entry gets 5 judges (k = 5), judge loads differ by at most 1, and an entry's score is the average of its submitted sheets (rounded half-up once). Exact ties across the cut line are flagged for the operator, never broken automatically. The rules are in [ADR 0012](docs/adr/0012-round1-async-judging.md) and [ADR 0013](docs/adr/0013-round1-config-and-stages.md). The live app has its own configuration (below); Round 1's Top 10 export is imported into it.

### Modes

- **Round 1 UI**: build with `VITE_MODE=round1`, or open any build with `?mode=round1`. Without either, the Grand Final app runs as before.
- **Mock (no `VITE_API_URL`)**: an in-memory demo backend in the browser with 30 entries and 7 judges. Judge PINs `111111` … `777777`, operator `99999999`. Nothing is saved.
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
| `stages[{id,name,cutN,kPerEntry,source}]` | Stages in order. `source` is `all` for the first, `shortlist-of-previous` after | one stage, `stage1` "Round 1": cut 10, k 5, all imported entries (import the ~30 chosen teams); add stages only if needed |
| `rubric.levelNames` | Four level names | Poor, Fair, Good, Excellent |
| `rubric.criteria[{key,name,segment,question,points,levels{1..4}}]` | Criteria in order; same consecutive `segment` share a heading. Final = round-half-up(100 x sum(points x level) / (4 x sum(points))) | the 8 Grand Final criteria (20, 20, 25, ... points, total 185); same finals as `web/src/domain/scoring.ts` |
| `rubric.noteMaxLen`, `rubric.showWeights` | Note length (0 = no note); show each weight in % to judges | 200, true |
| `texts.*` | Every judge, login and operator string, lock messages, link labels, tab names, reset phrases (`{placeholders}` allowed) | see `DEFAULT_TEXTS` |
| `limits.maxEntries`, `maxJudges`, `maxText`, `maxUrl` | Import limits | 500, 100, 200, 500 |
| `limits.pinLength`, `sessionDays` | Judge PIN digits (4-8); login validity | 6, 365 |
| `limits.loginMaxFailures`, `loginGlobalMaxFailures`, `loginWindowMinutes` | Wrong-PIN lockout: per client IP, a much higher count for everyone together, and the window | 20, 500, 15 |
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
