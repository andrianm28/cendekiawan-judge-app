# 0013 Round 1 is configured by the operator and has two stages

Date: 7 December 2026. Status: accepted. Extends ADR 0012.

## Context

The first Round 1 build held event facts in code: names, categories, the rubric and its weights, k, the Top 30 cut, limits, timings, texts. Changing any of them needed a deploy, and the event needs a second stage (Top 30 shortlisted to a Top 10).

## Decisions

- **One stored configuration** (`Round1Config`), versioned, kept in the `R1Store` (memory and DynamoDB `R1#META` / `config`). `domain/defaults.ts` is the seed, used only while nothing is stored. The operator edits it in Settings; each save is validated by one shared function (`validateConfig`) on both client and server, and audited with before/after of the changed sections.
- **Read endpoints**: `GET /r1/config` for any logged-in role; `GET /r1/public-config` without a PIN returns only the event name, round title, subtitle, PIN length and the login-screen texts. Devices re-read the config on the session-check interval and when the server's `configVersion` changes.
- **Rubric math comes from the config** and not from `web/src/domain/scoring.ts` (the Grand Final keeps that): final = round-half-up(100 x sum(points x level) / (4 x sum(points))), averages over judges use the unrounded sums and round once. With the default criteria (points 20, 20, 25, ...) the result equals the Grand Final's for every sheet; a test checks 5000 random sheets and 2000 random averages.
- **Guard**: changing the rubric criteria (keys, order, points) or the stages after submitted sheets exist returns 409 `has_scores` unless `force: true`, which is audited. Wording, labels, dates, categories, limits and timing are always allowed. Categories still in use cannot be removed. Stages cannot change once a later stage is open.
- **Stages**: sheets, assignments, lock, tie resolution and the audit detail are keyed by stage. A later stage takes the previous stage's shortlist, frozen when the operator opens it. It opens only when the previous stage is locked and any tie across its cut line is resolved; incomplete entries need `force`. The tie rule follows ADR 0005/0010: no automatic tie-break; the operator picks exactly the number of free places from the tied entries, and the pick is audited. The last stage's shortlist is the final list.
- **Judges** see a stage switcher only while more than one stage is open and keep one sheet per stage. Entries outside the shortlist stay read-only in the earlier stage.
- **Technical constants stay in code**: id and name lengths, the 4 levels, the 4-8 digit PIN shape, `k <= 20`, device storage keys.

## Consequences

An operator mistake in Settings now reaches every device, so the guard and the audit entry matter. The in-browser mock mirrors the rules but is not the server. The shared defaults make the first deploy work with no configuration step. Old Round 1 data written under the 8-criterion layout (before stages) is not migrated: Round 1 had not run on this schema.

## Amendment (ADR 0015)

The default is now one stage (cut 10). Multi-stage stays supported but is not the default.
