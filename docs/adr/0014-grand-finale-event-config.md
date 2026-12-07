# 0014 Live judging app: stored event configuration, presets, Round 1 finalists import

Status: accepted (Dec 2026)

## Context

The live judging app (stage, tablets, operator board) was written for the Grand Final of 20 Oct 2026 at Universiti
Malaya: 20 teams, 5 judges, 5 categories of 4 teams, a 5-minute pitch and five awards for the five category winners,
all hard-coded in `web/src/domain/teams.ts`, `web/src/judges.ts`, `web/src/domain/rubric.ts`, the screens and the API
seed. The CendekiAwan National Bedrock Hackathon Grand Finale (16–18 Dec 2026, The Gardens Ballroom, Mid Valley,
Kuala Lumpur) has 10 finalists from Round 1, any number of judges, and an overall Top 3 plus a People's Choice.
Round 1 already moved to a stored configuration (ADR 0013); this ADR does the same for the live app.

## Decision

1. **One stored configuration** (`EventConfig`, `web/src/event/types.ts`): event texts and days, brand images,
   categories (= showcase blocks), teams, judges, pitch timer, rubric, awards, deliberation, every UI text,
   limits, timing and CSV names. The server stores it versioned in DynamoDB `META`/`config` (without judges: judge
   accounts with their PIN hashes stay in `META`/`judges`), audits every change and serves it at `GET /config` (no
   PIN, no judges). Screens read it through `useEvent()`; tablets cache it and reload when `/state.configVersion`
   changes. Validation is one pure function (`validateConfig`) shared by the Settings tab and the API.
2. **Presets are seeds only** (`web/src/event/presets/`): *UM Oct 2026* (the old hard-coded data, the seed while
   nothing is stored, so an existing deployment behaves exactly as before) and *Grand Finale Dec 2026* (10
   placeholder finalists, no judges, overall Top 3, People's Choice). The operator loads one from Settings.
   Runtime code never imports a preset except as that seed and as the local single-tablet fallback.
3. **Rubric math from the configuration**, reusing Round 1's integer formula (`web/src/round1/domain/rubric.ts`):
   Final = round-half-up(100 × Σ(points × level) ÷ (4 × Σ points)). The UM preset's points are the old weights ÷ 5,
   so every final, average and C1/C2 subtotal equals `web/src/domain/scoring.ts`, which stays unchanged;
   `web/src/event/event.test.ts` proves the parity over the level space. C1/C2 became configurable subtotal
   labels; the D1/D4 tie help became `rubric.tieHelpKeys`.
4. **Two award modes**: `category-winners` (the old rule: each category's winner, then ordered by score; a tie at a
   category's top goes to the judge who owns it) and `overall-top-n` (the N best teams whatever their category; an
   exact tie across the cut line goes to the operator, under the tie key `_overall`). `awards.ranks` names the
   ranks; `awards.manual` lists awards decided by hand (People's Choice), stored with the deliberation and
   editable after the lock. `deliberation.tieBreaks` switches tie handling off.
5. **Judges are a free list**: any count, optional owned category, PIN issued on save (shown once), rotated with
   the existing judge edit. Removing a judge who has scored needs `force`.
6. **has_scores guard**: once sheets exist, changing the rubric's keys or points, the team ids or categories, the
   category ids or order, or the award structure is refused with 409 `has_scores` unless `force` (audited); a
   forced structural change resets the event data (scores, picks, running order) with a new epoch, so tablets drop
   copies that no longer fit. Wording, names, links, texts, limits and timing can always change.
7. **Round 1 feeds the finale** through `importFinalists`: it reads the Round 1 stage CSV
   (`web/src/round1/domain/exportCsv.ts`: Rank, Entry, Team, App, University, Category, …, including its formula
   quoting), JSON, or any CSV with recognisable headers, sorts by Rank, keeps the Top N and maps categories by id
   or name (optionally creating missing ones). The operator reviews the result in Settings before saving.

## Consequences

- The UM numbers do not change: all earlier tests and the three simulation suites pass on the UM preset (bound in
  `web/sim/um.ts`), plus the parity test.
- Domain functions take the configuration as their first argument; the API rebuilds it per request from the store.
- `GET /config` is public (the login and stage screens need it before a PIN). It holds no judges and no PINs.
- Local single-tablet mode reads the last configuration cached on the device, else the seed preset; it lists the
  seed preset's judges because public configuration carries none.
- Technical constants stay in code: the 4-level scale, the 4–8 digit PIN shape, the version step of corrections,
  the archive size limit, device storage keys and CSS class names.
