# Audience vote (People's Choice)

UM-version app only. Not in Round 1 (`/r1`) or the old finale scorecard (`/fin`).

## Links
- Voters: `<WebUrl>/?vote=1` (public, no login). The QR on the projector opens this.
- Projector: `<WebUrl>/?screen=vote` (QR, open/closed, total count only). Operator board has the same screen under "Audience vote > Projector screen".
- Operator: login as operator, board, "Audience vote".

## Rules (operator can set all of them)
| Rule | How |
|---|---|
| Open / close | Operator buttons. Draft, open, closed. A closed vote cannot reopen; "Reset" starts again. |
| One vote per person | A signed random voter token (cookie + localStorage). The server stores one vote per token with an atomic conditional write (double taps and retries count once). |
| Vote cannot be changed | A second request for another team gets 409 `already_voted`. |
| Results hidden | Public and operator see only the total while open. Per-team numbers appear for the operator after the close. The public page shows them only if "show result" is on. |
| No personal data | A vote is: random id, team, declared affiliation, time (and a one-time code if used). No name, email or IP. IP is only a counter per window. |
| Own team blocked | The voter picks "I am on a finalist team: X" or "not on a finalist team". The server rejects a vote for the team they declared. |
| Per-address limit | Attempts per network address per window (default 300 per 10 min, generous for shared venue Wi-Fi). Refused attempts count too. |

Optional, default off, locked once voting is open:
- **Team join codes**: each finalist team gets a 6-character code. A voter who declares a finalist team must type that team's code.
- **One-time vote codes**: operator makes N codes; every vote needs one; a code works once (vote and code are written in one DynamoDB transaction).

## What this does not stop (honest limits)
- **Own-team block is honor-based.** A team member can pick "not on a finalist team" and vote for their own team. Join codes only verify the claim in the other direction (a declared member proves the team code); they do not catch someone who lies about being an outsider. Real enforcement needs one-time vote codes handed only to non-team people, or the organisers watching.
- **Two devices = two votes** without vote codes. A new browser profile, private mode or another phone gets a new voter token. The per-address limit only bounds a script, not a person with a few phones.
- Cookie and localStorage are on the web origin, so clearing both on the same phone also gives a new token.
- A vote that arrives in the same second as the Close click may land on either side.

## Operator flow
1. Before the show: set rules (codes on/off), check the 10 teams. If vote codes are on, make codes and hand them out.
2. Open voting when team 1 presents. Show the projector screen.
3. Close voting when planned. The per-team result and any tie appear.
4. Tie: the panel shows the tied teams; confirm one. Otherwise confirm the leader.
5. "Confirm as winner" writes the team into the existing People's Choice award (MC sheet). You can still edit it in Deliberation.
6. Export CSV for the record.
7. "Reset" (type `RESET VOTES`) deletes votes and codes after archiving a copy. It does not clear a People's Choice award already written.

## API
See `api/src/vote/routes.ts`. Data: DynamoDB single table, partitions `VOTECFG`, `VOTE`, `VCODE`, `VIP`, `VOTEARCHIVE`. IAM already allows it (CRUD policy on the table). No new resources, one new throttle for `GET /vote/public` (100/s).
