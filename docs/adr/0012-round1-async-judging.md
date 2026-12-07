# 0012 Round 1 is judged asynchronously, 3 judges per entry

Date: 7 December 2026. Status: accepted.

## Context

Round 1 has about 90 team entries (deadline 8 Dec 2026 12:00 MYT, Top 10 announced 11 Dec). Judges review each team's deck, demo video and app link on their own device, at their own time. There is no stage, timer or running order. ADR 0003 (every judge scores every team) does not scale to 90 entries.

## Decisions

- **k = 3 judges per entry**, configurable per assignment run. Three gives a median-like check against one outlier and keeps each judge's load near 90 x 3 / judges (34 sheets for 8 judges). Judge loads differ by at most 1.
- **Conflict rule**: a judge is never assigned an entry whose university equals the judge's affiliation (case-insensitive). If the rule leaves an entry with fewer than k judges, or loads cannot be balanced, the plan reports a problem. It never silently breaks the rule. A manual override that creates a conflict is refused.
- **Averaging**: an entry's score is the average of its submitted sheets' unrounded finals (`finalScaled`), rounded half-up once, as in ADR 0001 and `averagedFinal`. All comparisons are exact integers: averages are compared as `sum_a x n_b` against `sum_b x n_a`. An entry is ranked only when every assigned judge has submitted; the rest are listed separately as incomplete.
- **Top-10 cut**: the cut is on the exact average. Equal averages share a rank (1, 1, 3).
- **Ties are flagged, not auto-broken** (consistent with ADR 0005 and 0010). If entries tied on the exact average straddle the cut line, the result lists them in `cutLine.tiedAcrossCut` and the operator decides.
- **Absent judge** (consistent with ADR 0011, with a different effect): the judge's unsubmitted entries move to other judges, balanced and conflict-free. Their submitted sheets stay and count, because each entry still has its full set of judges.
- **Lock and corrections**: after the operator locks Round 1, judges can no longer save. The operator can still correct a sheet, with a mandatory reason; every correction is audited with the sheet before and after. Reset after a lock needs a stronger phrase and archives a copy first.
- **Storage**: a separate store seam (`R1Store`) with an in-memory and a DynamoDB implementation under pk prefix `R1#`, in the same table. Routes live under `/r1`, and the Grand Final routes are untouched.

## Consequences

Each judge sees only their assigned entries, so no judge sees another's scores. Averages over three judges are less sensitive to one harsh or generous judge than a single score, but not immune. Exact ties at the cut need a human decision, which costs minutes, not a wrong cut.
