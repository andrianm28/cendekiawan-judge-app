// Judge guides for the 8 finale criteria. Wording comes only from the finale rubric docs (finale/participant-rubric,
// finale-scoring-package.md, JUDGE-BRIEF-B4.md). No weights, no tie rules, no mention of any validator or AI check.
// Levels, ids and points are NOT here: they stay in finale/domain/rubric.ts.
import type { CriterionGuide } from '../types'

const RULE = 'Give the highest level where the whole description is true. If only part is true, give the level below.'

export const FINALE_GUIDES: Record<string, CriterionGuide> = {
  a1: {
    asks: 'Does the locked app run live on stage, on the main flow including the improved part?',
    look: '- The main flow from start to end, with the improvement inside it. Showing only the improvement is not enough for level 3.\n- A recorded clip is allowed only for a step over 5 seconds, and it must say "Recorded clip" on screen the whole time.\n- Only what is shown live is scored.',
    decide: `${RULE}\n- If the live demo fails and the team moves to the backup video, A1 is 2 at most. Only A1 is capped.\n- Level 4 needs a smooth run with no clip at all.`,
    tip: 'Score what runs on screen, not what the team says it can do.',
  },
  a2: {
    asks: 'Was the talk clear, and did it finish by 6:00 with every member playing a part?',
    look: '- A clear order, with smooth changes between speakers.\n- Every team member has a role.\n- The talk stops at 6:00. What was not shown by then is not scored.',
    decide: `${RULE}\n- The 6:00 limit counts only here.\n- Judge clarity, not accent or how fancy the slides look.`,
    tip: 'Can you repeat their message in one sentence? That is the step from 3 to 4.',
  },
  b1: {
    asks: 'Compared with the Round 1 card, how big is the refinement or improvement, and was it shown live?',
    look: '- Compare what runs on stage with the Round 1 card.\n- One real change in the main flow, shown live.\n- The Before part stops at 0:45. There is no extension.',
    decide: `${RULE}\n- A change that is only told scores 2 at most. So does a change in look or text only.\n- Refinement and improvement count the same. Only the size of the change and the proof matter.\n- Level 4 needs a clear gain on a Round 1 weakness, shown live.\n- A backup video recorded from the locked app counts as shown.`,
    tip: 'Score what you see. Do not use your memory of a team\'s Round 1 rank or score.',
  },
  b2: {
    asks: 'Did the team say what they learned in Round 1, why they chose this improvement, and give one measure?',
    look: '- The lesson from Round 1.\n- Why they chose this one.\n- One measure before and after, or one concrete before and after example.',
    decide: `${RULE}\n- One improvement only. A list of many adds nothing.\n- A weak Round 1 position does not lower the level.\n- B1 scores what you see. B2 scores what the team says about why.`,
    tip: 'Level 4 needs one piece of evidence and one measure.',
  },
  b3: {
    asks: 'Is the app easy to use and are the answers good, as it is today?',
    look: '- Is the app clear to use on the demo input?\n- Are the answers good?\n- Does the demo show a named user type finishing a real task from start to end?',
    decide: `${RULE}\n- This is about the app today, not about the change.\n- Usable only with help is 2.`,
    tip: 'A named user finishing a real task from start to end is what makes a 4.',
  },
  b4: {
    asks: 'Is Amazon Bedrock (the AWS service that runs the AI model) at the core, and did the demo show one safe behavior?',
    look: '- Is a Bedrock model answering?\n- Was one unsafe or off-topic input blocked or refused on stage?\n- Is there one more way users are protected? For example: a note that AI can be wrong, a human check for health, legal or money advice, or a limit on what the app can do.',
    decide: `${RULE}\n- Told but not shown is 2. "The model would refuse that" with no refusal on screen is 2.\n- A slide of a guardrail, with no unsafe input tried, does not count.\n- A safe input that works is not safety. The unsafe input must be stopped.\n- Words like "secure" or "responsible" with no named risk and no named rule do not count.\n- If the demo failed and the backup video from the locked app was used, score B4 on what the video shows. Do not lower B4 for the failure.`,
    tip: 'Safety needs an unsafe or off-topic input that is stopped.',
  },
  c1: {
    asks: 'Why does this team matter?',
    look: '- A clear problem.\n- The impact.\n- What is unique about the app.\n- For a 4: concrete proof about their users (a number or a user story).',
    decide: `${RULE}\n- General claims are 2.\n- Level 4 also needs one sentence the judges can repeat.`,
    tip: 'Can you repeat why they matter in one sentence?',
  },
  c2: {
    asks: 'Did the team show how this can grow?',
    look: '- Who is next.\n- How many users.\n- The cost.',
    decide: `${RULE}\n- Only "it can scale" is 2.\n- One clear plan is 3.\n- Two or more plans, with numbers, is 4.`,
    tip: 'Count the plans, then check each one has numbers.',
  },
}
