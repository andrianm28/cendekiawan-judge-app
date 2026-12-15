// The 13 finale criteria text and the recommended weights, taken from finale/finale-scoring-package.md (Part 1.2, 1.3 and 1.4).
// Seed data only: the operator edits the stored configuration. Weights are internal and never reach a judge.
export interface RubricSeed { levels: Record<'1' | '2' | '3' | '4', string>; evidence: Record<'1' | '2' | '3' | '4', string>; weight: number }
export const RUBRIC_SEED: Record<string, RubricSeed> = {
 "d1": {
  "levels": {
   "1": "No problem stated, only the app",
   "2": "A problem, but vague: unclear what it is or who has it",
   "3": "Clear problem and clear users",
   "4": "Clear problem and users, backed by evidence: a number, a real story, or what users said"
  },
  "evidence": {
   "1": "The talk starts with the app, no user or problem",
   "2": "Problem named, but \"who\" is generic (\"people\", \"students\")",
   "3": "One named user group and one concrete problem in the first minute",
   "4": "A number, a real story or a user quote, shown on a slide or card"
  },
  "weight": 7
 },
 "d3": {
  "levels": {
   "1": "A generic chatbot or sample app; nothing specific to their user",
   "2": "A common idea, done fine, but unclear why it needs AI",
   "3": "Clear why AI is needed for this user's problem",
   "4": "Clearly needs AI, and they say what people use today and what their app does that it cannot"
  },
  "evidence": {
   "1": "Demo is a generic chat box",
   "2": "A form or search would do the same job",
   "3": "Team says what the model does that rules cannot",
   "4": "Names the current way and shows the difference in the demo"
  },
  "weight": 5
 },
 "d2": {
  "levels": {
   "1": "Amazon Bedrock not shown or explained",
   "2": "Names AWS services, but unclear what each does",
   "3": "Clear what Amazon Bedrock does in the app and how any other AWS services connect to it",
   "4": "Clear how Amazon Bedrock and AWS fit, and they explain why this Bedrock model or how they keep its answers safe and correct"
  },
  "evidence": {
   "1": "No mention of Bedrock on stage",
   "2": "A logo list or a diagram with no roles",
   "3": "One simple diagram, each service has a job",
   "4": "Model choice reason (from Day 1 Lab 2 record) or safety method is stated"
  },
  "weight": 5
 },
 "v2": {
  "levels": {
   "1": "Could not tell how to use it",
   "2": "Hard to follow; without the team talking I could not tell what to do on screen",
   "3": "Easy to follow; each step is clear on screen",
   "4": "Clear at a glance: few steps, nothing confusing"
  },
  "evidence": {
   "1": "Presenter must explain every click",
   "2": "Screen is cluttered or steps unclear",
   "3": "Each step has a visible label or result",
   "4": "The core flow is 3 steps or fewer, no dead ends"
  },
  "weight": 7
 },
 "v1": {
  "levels": {
   "1": "Only features, no real situation",
   "2": "Mentioned a use, but vague",
   "3": "Described a specific user's situation (a persona is fine) and how the app helps them",
   "4": "A specific user's situation, plus how much it helps as a number (an estimate is fine)"
  },
  "evidence": {
   "1": "A feature list",
   "2": "\"It helps students\" with no case",
   "3": "One persona and one before-and-after situation",
   "4": "A number: people helped, minutes or money saved"
  },
  "weight": 8
 },
 "d4": {
  "levels": {
   "1": "Only a classroom demo; no real setting in mind",
   "2": "Useful, but key parts are missing or only planned",
   "3": "The main task works end to end, and they say who would use it first",
   "4": "Works end to end, and they name a real organisation that could pilot it and why it fits them"
  },
  "evidence": {
   "1": "Demo uses fake data and no real setting",
   "2": "Main step is mocked or \"coming soon\"",
   "3": "Full flow works live, a first user group named",
   "4": "A named organisation and a reason"
  },
  "weight": 7
 },
 "v4": {
  "levels": {
   "1": "Not mentioned",
   "2": "Said it can grow, with no reason (e.g. only \"AWS scales\")",
   "3": "Named one of: who or where else could use it, how many users, or a rough cost",
   "4": "A clear plan to grow, covering at least two of: who or where else, how many users, rough cost per user"
  },
  "evidence": {
   "1": "Not said",
   "2": "A claim only",
   "3": "One of the three",
   "4": "Two or more, stated on stage"
  },
  "weight": 4
 },
 "d5": {
  "levels": {
   "1": "Hard to follow",
   "2": "Could follow, but jumped around or was cut off",
   "3": "Easy to follow from start to end, within the time",
   "4": "Easy to follow, within the time, and memorable: I could repeat their main point"
  },
  "evidence": {
   "1": "Judge cannot state the main point",
   "2": "Order jumps, or the talk was cut at 6:00 before the close",
   "3": "Clear order, ends before 6:00",
   "4": "Judge can repeat the one-line message"
  },
  "weight": 6
 },
 "live_demo": {
  "levels": {
   "1": "The demo does not run, or it is only slides or a recording",
   "2": "The demo runs only in part, or it needs recovery, or a pre-recorded clip replaces the core step",
   "3": "The core flow runs live from start to end with the locked app. Small slips are recovered fast",
   "4": "Level 3, and the flow is smooth and shows the model answering a fresh input from the audience-facing screen, with at least one safety behaviour visible (for example a Guardrails block or a refusal)"
  },
  "evidence": {
   "1": "App fails and no flow is shown, or the whole demo is a video",
   "2": "Error on the main flow, a restart, or the backup video is used; a hidden clip covers the core flow",
   "3": "One real input, one real model answer, live. Clips are used only for steps slower than 5 seconds and are marked on screen",
   "4": "Judge could not tell where a recorded clip would have been needed. A visible guardrail moment"
  },
  "weight": 17
 },
 "progress": {
  "levels": {
   "1": "No visible change",
   "2": "Cosmetic only",
   "3": "Real refinement of the core flow, with a clear Before/After",
   "4": "One major improvement that answers a Round 1 weakness, visible in the demo and matching the Kiro spec"
  },
  "evidence": {
   "1": "Same screens and same behaviour as the baseline",
   "2": "Colours, text, layout changed; no new behaviour, git diff touches only UI/styles",
   "3": "Better prompts, flow or results on the same main flow; the Before and After card shows it; the 3 typical uses or 5 test prompts improve",
   "4": "The spec's chosen improvement is done and shown live; the Round 1 weakness is named on the card; the Evidence Summary confirms it"
  },
  "weight": 12
 },
 "responsible_ai": {
  "levels": {
   "1": "No safety measure is shown or explained",
   "2": "A safety idea is mentioned but not shown, or only a disclaimer",
   "3": "Amazon Bedrock Guardrails is on and the team says what it blocks for this app. No personal data is used in the demo",
   "4": "Level 3, and the risk is shown working: a blocked or refused unsafe input in the demo, plus one more measure (for example a human check, a source citation, or a clear \"not advice\" limit)"
  },
  "evidence": {
   "1": "No mention; the app takes any input",
   "2": "\"We have a warning text\"; Guardrails said to be on, with no proof",
   "3": "The lock record shows Guardrails on; the team states the risk for their users and the rule they set",
   "4": "A live or card-shown block, and a second measure named"
  },
  "weight": 8
 },
 "tech_depth": {
  "levels": {
   "1": "Bedrock is called in a basic way only, with no design choice",
   "2": "Works, but choices are not explained or tested",
   "3": "A sound design: the model choice is backed by a Day 1 test (Lab 2 record), prompts are tested on real examples (Lab 1), and the other AWS services have clear jobs",
   "4": "Level 3, and one more good practice from the Well-Architected checklist is shown with evidence (for example cost control, error handling, logging, least privilege, or a managed retrieval or agent design)"
  },
  "evidence": {
   "1": "One model, one prompt, nothing else",
   "2": "Model picked without a reason; no test inputs",
   "3": "Lab records, the lock record, a simple diagram that matches the deployed app",
   "4": "The checklist evidence link opens and shows it; the mentor's form confirms"
  },
  "weight": 8
 },
 "stage_delivery": {
  "levels": {
   "1": "Cut off at 6:00 before the demo or the message was complete, or the team is not ready when called",
   "2": "Finished near the limit with a rushed or unbalanced talk (for example 4 minutes of slides, 1 minute of demo)",
   "3": "Finished on time. Time split close to the plan. Clear speaking, the whole team has a role",
   "4": "Level 3, confident and well rehearsed, a smooth handover between speakers, ends with a clear close before 6:00"
  },
  "evidence": {
   "1": "Hard stop used; the key part was not shown",
   "2": "Time split far from the plan in Part 2",
   "3": "Timer log shows end at 5:30-6:00 with each part within 30 s of plan",
   "4": "Timer log, smooth handover, the close line is spoken"
  },
  "weight": 6
 }
}
