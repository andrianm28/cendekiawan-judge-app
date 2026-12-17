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
      4: 'The main flow, including the improved part, runs live from start to end, smoothly, with no clip needed.',
    },
    how: 'If the live demo fails, only this criterion is capped (at 2). A backup video recorded from the locked app counts as shown for B1, B3 and B4.' },
  { key: 'a2', name: 'A2 Presentation and time', segment: A, weight: 10,
    question: 'Was the talk clear, and did it finish by 6:00?',
    levels: {
      1: 'Hard to follow, or cut off at 6:00 before the key part.',
      2: 'Can be followed, but it jumps around or is rushed.',
      3: 'Clear, and finishes by 6:00.',
      4: 'Clear, finishes by 6:00, and the judge can repeat your message in one sentence.',
    } },
  { key: 'b1', name: 'B1 Size and proof of the improvement', segment: B, weight: 15,
    question: 'What is better now than in Round 1, and was it shown live?',
    levels: {
      1: 'Nothing visibly changed compared with Round 1.',
      2: 'Only the look or text changed, or a change was told but not shown (2 at most).',
      3: 'One real improvement in the main flow, shown live.',
      4: 'One real improvement in the main flow, shown live, with a clear gain on a Round 1 weakness.',
    },
    how: 'B1 is the only criterion about change. The type of change (a fix or something new) adds no points. A change that is only told scores 2 at most. You see the Round 1 section and the validator note, not the Day-1 note. A validator label of Partly caps this at 3. Not verified caps it at 2.' },
  { key: 'b2', name: 'B2 Why this improvement', segment: B, weight: 10,
    question: 'Why did the team pick this improvement?',
    levels: {
      1: 'No reason given.',
      2: 'A general reason.',
      3: 'Names one Round 1 weakness and why they chose this one.',
      4: 'Names one Round 1 weakness and why, plus one fact and one before-and-after measure (or one clear before-and-after example).',
    },
    how: 'One improvement only. More than one adds nothing. A weak Round 1 position does not lower the level. A validator label of Partly caps this at 3. Not verified caps it at 2.' },
  { key: 'b3', name: 'B3 Users and answer quality', segment: B, weight: 10,
    question: 'Is the app easy to use and are the answers good, as it is today?',
    levels: {
      1: 'Hard to use, or the answers are wrong.',
      2: 'Usable, but only with help.',
      3: 'Clear to use, and good answers on the demo input.',
      4: 'Clear to use, good answers, and the demo shows a named user type finishing a real task from start to end.',
    } },
  { key: 'b4', name: 'B4 AWS technical and safe AI', segment: B, weight: 10,
    question: 'Is Amazon Bedrock at the core, and can we see the app behave safely?',
    levels: {
      1: 'Bedrock is decoration. No safety.',
      2: 'Bedrock is used. Safety is only told.',
      3: 'Bedrock is at the core, and the demo shows one safe behavior: a bad request is stopped, or personal data is not asked for.',
      4: 'Bedrock is at the core, the demo shows one safe behavior, and the team explains why it chose these AWS services and one more way users are protected (examples in the guide).',
    } },
  { key: 'c1', name: 'C1 Why It Matters', segment: C, weight: 20,
    question: 'Why does this team matter?',
    levels: {
      1: 'No reason it matters is given.',
      2: 'General claims.',
      3: 'A clear problem, the impact, and what is unique.',
      4: 'A clear problem, the impact, what is unique about the app, concrete proof about the users (a number or a user story), and one sentence the judges can repeat.',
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
