# 0015 Round 1 scores 30 chosen teams and cuts to a Top 10, in one stage

Date: 7 December 2026. Status: accepted. Amends ADR 0012 and ADR 0013.

## Context

We first assumed the app would score all ~90 submissions, cut to 30, then run a second stage to reach 10. The owner corrected this: the committee picks 30 teams from all submissions outside the app. Round 1 judging in the app scores only those 30 (5 judges each, from AWS and Elitery) and cuts to the Top 10.

## Decisions

- **Default configuration is one stage**: `stage1`, cut 10, k = 5, source `all`. The operator imports the 30 chosen teams. Team count, judges per team and cut size stay configurable in Settings.
- **Multi-stage support is kept.** Removing it would touch the store, routes, stage-keyed sheets, locks and audit, with more risk than leaving it. It is off by default; the stage switcher (judge and operator) shows only when more than one stage is configured.
- **Tie at the cut is unchanged** (ADR 0005/0010/0012): equal averages across the cut line are never broken automatically. The operator picks exactly the free places, and the pick is audited.
- **Demo data** is 30 teams and 7 judges (k = 5 needs at least 5; 7 allows an absent judge).

## Consequences

Existing stored configs with two stages keep working. A deploy that already stored a config keeps it; use Settings, Reset to defaults, to switch to the new default.
