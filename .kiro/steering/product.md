---
inclusion: always
---

# Product: CendekiAwan Judge App

Tablet judging app for the *Grand Finale of AWS CendekiAwan Bedrock AI Solution* (Universiti Malaya, 20 Oct 2026). The event is over; the app is kept for reuse in later editions. Full handoff (in Bahasa Indonesia): `docs/HANDOFF.md`. Domain glossary: `CONTEXT.md`. Decisions: `docs/adr/0001`–`0011`.

## How judging works
- 20 finalist teams (APU, MMU, Nilai, UM), 5 categories × 4 teams.
- 5 judges on tablets. **Every judge scores all 20 teams**; a team's final = average of all judges' unrounded finals, rounded once (ADR 0003, 0005).
- Each judge owns one category. If that category's top unrounded averages are exactly equal once all judges have scored it, the owner judge picks the winner (tie pick).
- The operator (committee laptop) runs the stage: running order, team on stage, 5-minute pitch timer. Tablets and the stage screen (`/?screen=stage`) follow. Judges only score.
- Winners: top team per category, then the 5 winners ranked by final into Rank 1–5; Rank 4 = Emerging Innovator, Rank 5 = Rising Innovator (ADR 0002). MC order: Rising → Emerging → Rank 3 → 2 → 1.
- Deliberation may reorder only winners with exactly equal unrounded averages, with a logged reason (ADR 0010). Then the result is locked.
- An absent judge (marked by the operator) leaves every average, the lock check and the ties (ADR 0011).
- Reset (operator, type RESET) wipes event data but keeps judges, names and PINs; a new epoch makes tablets drop local copies.

## Rubric (source of truth: `web/src/domain/rubric.ts`, `scoring.ts`)
8 criteria, levels 1–4, stored under ToT keys. Judges see them numbered 1–8:
1 Real problem (d1), 2 Fresh idea (d3), 3 Built on AWS (d2), 4 Easy to use (v2), 5 Clear impact (v1), 6 Usable in real life (d4), 7 Can grow (v4), 8 Clear pitch (d5).
`37 × Final = 100(d1+d3+d4+d5) + 125 d2 + 175 v1 + 125 v2 + 100 v4` → integer 925–3700. Always integer maths; never switch to floats (ADR 0001, 0008, 0009).

## Rules when changing behaviour
- A change to scoring, ranking, ties, lock, reset or absence needs a new ADR in `docs/adr/` and tests.
- Keep the offline-first guarantee: every tap is saved on the tablet first, then synced.
- User-facing app text is English. The project owner writes Bahasa Indonesia; reply to them in Indonesian.
