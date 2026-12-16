// The 8 finale criteria: text and weights, from finale/finale-scoring-package.md (final rubric, 16 Dec 2026).
// Seed data only: the operator edits the stored configuration. Weights are committee-only and never reach a judge. They sum to 100.
import type { FinaleCriterion } from './types'

const A = 'A. Presentation and live demo'
const B = 'B. Improvement since Round 1'
const C = 'C. Value and Future'

export const FINALE_CRITERIA: FinaleCriterion[] = [
  { key: 'a1', name: 'A1 Live demo', segment: A, weight: 15,
    question: 'Does the app run live on stage, on the main flow including the improved part?',
    levels: {
      1: 'Not running, or only slides or a video.',
      2: 'Partly runs, a restart was needed, or the backup video was used. Maximum 2 if the demo fails and moves to video.',
      3: 'The main flow, including the improved part, runs live from start to end. Any clip is only for a step over 5 seconds and is labelled.',
      4: 'Level 3, smooth, and no clip needed.',
    },
    how: 'If the live demo fails, only this criterion is capped (at 2). A backup video recorded from the locked app counts as shown for B1, B3 and B4.' },
  { key: 'a2', name: 'A2 Presentation and time', segment: A, weight: 10,
    question: 'Was the talk clear, and did it finish by 6:00 with every member playing a part?',
    levels: {
      1: 'Hard to follow, or cut off at 6:00 before the key part.',
      2: 'Can be followed, but it jumps around or is rushed.',
      3: 'Clear, finishes by 6:00, and every member has a role.',
      4: 'Level 3, smooth speaker changes, and you can repeat the message in one sentence.',
    } },
  { key: 'b1', name: 'B1 Size and proof of the improvement', segment: B, weight: 15,
    question: 'How big is the refinement or improvement compared with the Round 1 card, and was it shown live?',
    levels: {
      1: 'Nothing visibly changed compared with the Round 1 card.',
      2: 'Look or text only, or it was told but not shown. Told-only is maximum 2.',
      3: 'One real refinement or improvement in the main flow, shown live.',
      4: 'Level 3, and a clear gain on a Round 1 weakness, shown live.',
    },
    how: 'B1 is the only criterion about change. The type of change (refinement or improvement) adds no points. Told-only is maximum 2. You see the Round 1 card and the validator note, not the Day-1 note. A validator label of Partly caps this at 3. Not verified caps it at 2.' },
  { key: 'b2', name: 'B2 Why this improvement', segment: B, weight: 10,
    question: 'Did the team say what they learned in Round 1, why they chose this one, and give one measure?',
    levels: {
      1: 'No reason given.',
      2: 'A general reason.',
      3: 'Names one Round 1 weakness and why this one.',
      4: 'Level 3, plus one piece of evidence and one measure before and after (or one concrete before and after example).',
    },
    how: 'One improvement only. More than one adds nothing. A weak Round 1 position does not lower the level. A validator label of Partly caps this at 3. Not verified caps it at 2.' },
  { key: 'b3', name: 'B3 Users and answer quality', segment: B, weight: 10,
    question: 'Is the app easy to use and are the answers good, as it is today?',
    levels: {
      1: 'Hard to use, or the answers are wrong.',
      2: 'Usable, but only with help.',
      3: 'Clear to use, and good answers on the demo input.',
      4: "Level 3, and the demo shows a named user type finishing a real task from start to end.",
    } },
  { key: 'b4', name: 'B4 AWS technical and safe AI', segment: B, weight: 10,
    question: 'Is Amazon Bedrock at the core, and did the demo show one safe behavior?',
    levels: {
      1: 'Bedrock is decoration. No safety.',
      2: 'Bedrock is used. Safety is only told.',
      3: 'Bedrock is at the core. One safe behavior is shown in the demo: a guardrail block, a refusal, or the app asks for no personal data and masks it if a user types it.',
      4: 'Level 3, and the team explains why it chose these services and one more way users are protected.',
    } },
  { key: 'c1', name: 'C1 Why It Matters', segment: C, weight: 20,
    question: 'Why does this team matter?',
    levels: {
      1: 'No reason it matters is given.',
      2: 'General claims.',
      3: 'A clear problem, the impact, and what is unique.',
      4: 'Level 3, with concrete proof about your users (a number or a user story) and one sentence the judges can repeat.',
    } },
  { key: 'c2', name: 'C2 Can grow', segment: C, weight: 10,
    question: 'Did the team show how this can grow?',
    levels: {
      1: 'Not mentioned.',
      2: 'Only "it can scale".',
      3: 'One clear plan: who next, how many users, or the cost.',
      4: 'Two or more plans, with numbers.',
    } },
]
