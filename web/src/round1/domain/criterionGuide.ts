// Default per-criterion scoring guide (from guides/judge-guide-en.md, section 5). Seed data: the operator edits it
// in Settings -> Rubric. Never holds weights.
// The "What 1 to 4 look like" part of the popup comes from the criterion's own `levels`.

export interface CriterionGuide {
  /** What the criterion asks, in plain words. */
  asks: string
  /** How to decide between levels. */
  tip: string
  /** What a judge must see to give a 4. */
  evidence4: string
  /** How to find the evidence: short steps, one per line, "- " for a bullet (same plain-text format as the home guide). */
  how: string
  /** Which sources to open for this criterion. */
  sources: GuideSource[]
}

export type GuideSource = 'deck' | 'video' | 'app'
export const GUIDE_SOURCES: readonly GuideSource[] = ['deck', 'video', 'app']

export const DEFAULT_CRITERION_GUIDES: Record<string, CriterionGuide> = {
  d1: {
    asks: 'Is this a real problem for real people? Can you say who has it and what it is?',
    tip: 'Who has the problem and what is it? That is a 3. A problem that sounds nice but has no named people is a 2.',
    evidence4: 'Proof: a number, a real story, or what users told the team.',
    how: '- Open the Demo video at the problem statement. Who has the problem?\n- Open the Deck (PDF) and find the problem slide. Look for a number, a real story, or what users said.\n- Named people and a proof for the problem is a 4. No proof is a 3 at most.',
    sources: ['deck', 'video'],
  },
  d3: {
    asks: 'Does the idea really need AI, and is it different from what people use today?',
    tip: "Could this be done with a simple form or search? If yes, it is a 2. A generic chatbot is a 1. A 3 means AI is clearly needed for this user's problem.",
    evidence4: 'The team says what people use today and what their app does that the old way cannot.',
    how: '- Open the Demo video. What does the AI do for the user?\n- Try the App. Could a simple form or search do the same?\n- Check the Deck (PDF) for what people use today and what this app does that the old way cannot.',
    sources: ['video', 'deck', 'app'],
  },
  d2: {
    asks: 'How well does the app use AWS, with Amazon Bedrock at its core?',
    tip: 'Look for Amazon Bedrock. Not shown or explained is a 1. Only a list of AWS service names is a 2. A 3 says what Bedrock does in the app and how other AWS services connect to it.',
    evidence4: 'The team also explains why they chose this model, or how they keep its answers safe and correct.',
    how: '- Open the Deck (PDF) and find the architecture slide. Look for Amazon Bedrock.\n- Open the Demo video. Does it say what Bedrock does in the app?\n- Look for why they chose this model, or how they keep answers safe and correct.',
    sources: ['deck', 'video'],
  },
  v2: {
    asks: 'Could the intended user use the app without help?',
    tip: 'Watch the demo video with the sound off for a minute. Can you still tell what to do on screen? If you need the team to talk, it is a 2.',
    evidence4: 'Clear at a glance in the video: few steps, nothing confusing.',
    how: '- Open the Demo video and watch one minute with the sound off. Can you tell what to do on screen?\n- Try the App without help. How many steps does the main task take?\n- Anything confusing means a lower level.',
    sources: ['video', 'app'],
  },
  v1: {
    asks: 'Did the team explain how the app helps real people?',
    tip: "Only a list of features is a 1. A 3 describes one real user's situation (a persona is fine) and how the app helps.",
    evidence4: 'How much it helps, as a number. An estimate is fine: people helped, or time or money saved.',
    how: '- Open the Demo video. Is there one real user\'s situation, and how the app helps them?\n- Check the Deck (PDF) impact slide for a number: people helped, or time or money saved.\n- Only a list of features is a 1.',
    sources: ['video', 'deck'],
  },
  d4: {
    asks: 'Could a real organisation or community start using it?',
    tip: 'Does the main task work from start to end in the video, and do they say who would use it first? Both yes is a 3. Only a classroom demo is a 1.',
    evidence4: 'The team names a real organisation that could pilot it (no agreement needed) and says why it fits.',
    how: '- Open the Demo video. Does the main task work from start to end?\n- Try the App on that same task.\n- Check the Deck (PDF) for who would use it first. A named organisation that could pilot it and why it fits is a 4.',
    sources: ['video', 'app', 'deck'],
  },
  v4: {
    asks: 'Could the app serve many more people?',
    tip: '"AWS scales" alone is a 2. A 3 names one of: who or where else could use it, how many users, or a rough cost.',
    evidence4: 'A clear plan that covers at least two of: who or where else, how many users, rough cost per user.',
    how: '- Open the Deck (PDF) and find the growth or next-steps slide.\n- Look for at least two of: who or where else, how many users, rough cost per user.\n- \'AWS scales\' alone is a 2.',
    sources: ['deck', 'video'],
  },
  d5: {
    asks: 'Was the pitch clear and easy to follow?',
    tip: 'Could you repeat their main point to a friend? Easy to follow and within 5 minutes is a 3. Past 5:00 or jumping around is a 2. Judge clarity, not accent or video quality.',
    evidence4: 'Easy to follow, within 5 minutes, and memorable: you can repeat the main point.',
    how: '- Open the Demo video from the start. Time it: is it within 5:00?\n- After it ends, say their main point in one sentence. Can you?\n- Check the Deck (PDF) flows the same way. Judge clarity, not accent or video quality.',
    sources: ['video', 'deck'],
  },
}

/** The guide for a criterion: its own, else the seed for its key, else one built from its question. */
export function criterionGuide(c: { key: string; question: string; guide?: CriterionGuide }): CriterionGuide {
  return c.guide ?? DEFAULT_CRITERION_GUIDES[c.key] ?? { asks: c.question, tip: '', evidence4: '', how: '', sources: [] }
}
