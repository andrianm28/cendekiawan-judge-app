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

Round 1 shortlists about 90 team entries to a Top 30. Judges from AWS and Elitery score on their own phone or laptop, at their own time, from each team's deck (PDF), demo video and app link. There is no stage, timer or running order. Each entry gets 5 judges (k = 5), judge loads differ by at most 1, and an entry's score is the average of its submitted sheets (rounded half-up once). Exact ties across the cut line are flagged for the operator, never broken automatically. The rules are in [ADR 0012](docs/adr/0012-round1-async-judging.md). The Grand Final app is unchanged.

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

The dev API loads 12 demo entries and 7 judges (AWS and Elitery) assigned k=5. Judge PINs `111111` … `777777`, operator `99999999`.

### Deploy

Round 1 reuses the same SAM stack: no new resources. Deploy the API as in [Deploy to AWS (SAM)](#deploy-to-aws-sam), then set the Round 1 operator PIN and, optionally, load the roster:

```
cd api
TABLE_NAME=<TableName output> npm run seed:round1                         # prints the Round 1 operator PIN once
TABLE_NAME=<TableName output> ROSTER=roster.json npm run seed:round1      # also imports { entries, judges } and prints judge PINs once
```

For the web app, either send judges to `<WebUrl>/?mode=round1` on the existing build, or build a Round 1 bundle with `VITE_API_URL=<ApiUrl output> VITE_MODE=round1 npm run build`. A `VITE_MODE=round1` bundle replaces the Grand Final UI in that bucket, so only upload it there when the Grand Final is not running from it.

### Day-of runbook

1. **Import the roster.** Operator board → Import. Paste or upload `{ "entries": [...], "judges": [...] }`. Entry links must be https; `appUrl` may be empty. Judge `affiliation` is `AWS` or `Elitery` (an entry is never given to a judge whose affiliation equals its university). The new judge PINs are shown **once**: copy them now. Importing again after sheets are submitted is refused (`has_scores`); tick **Force** only if you mean to discard those sheets.
2. **Assign.** Assign → judges per entry `5` → Preview, then Assign. Fix any reported problem (not enough judges, unbalanced loads). Manual changes are per entry; dropping a judge who already submitted is refused (`has_sheet`, use a correction instead), and a conflict of interest is refused (`conflict`).
3. **Hand out PINs.** Send each judge their PIN and the site URL privately. Judges see only their own entries.
4. **Monitor.** Progress shows sheets per judge and per entry; Top 30 shows the live ranking, the cut line and any exact tie across it, and the incomplete entries. If a judge cannot finish, tick **Absent**: their unsubmitted entries move to other judges; their submitted sheets still count. Fix a wrong score in Scores → Correct, with a reason (audited).
5. **Lock.** After the deadline (8 Dec 2026 12:00 MYT), press **Lock round**. Judge writes are then refused with HTTP 423 `locked`, and devices show "Round 1 is locked". Corrections still work, with a reason. Reset after a lock needs `RESET LOCKED ROUND`.
6. **Export the Top 30.** Press **CSV**: one row per entry with rank, final, per-judge finals and per-criterion averages. Settle any flagged tie at the cut line, and keep the Audit tab as the record.
