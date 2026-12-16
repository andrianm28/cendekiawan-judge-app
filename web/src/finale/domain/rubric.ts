// The 10 finale criteria text and the recommended weights, taken from finale/finale-scoring-package.md (Part 1).
// Seed data only: the operator edits the stored configuration. Weights are internal and never reach a judge.
export interface RubricSeed { levels: Record<'1' | '2' | '3' | '4', string>; evidence: Record<'1' | '2' | '3' | '4', string>; weight: number }
export const RUBRIC_SEED: Record<string, RubricSeed> = {
 "d1": {
  "levels": {
    "1": "No problem stated, only features and no real situation",
    "2": "A problem, but vague (unclear what it is or who has it), or a use is mentioned but vague",
    "3": "Clear problem and clear users, and a specific user's situation (a persona is fine) with how the app helps them",
    "4": "Clear problem and users, backed by evidence (a number, a real story, or what users said), plus how much it helps as a number (an estimate is fine if it is marked as an estimate)"
  },
  "evidence": {
    "1": "The talk starts with the app or a feature list, no user or problem",
    "2": "Problem named but \"who\" is generic (\"people\", \"students\"), or \"It helps students\" with no case",
    "3": "One named user group, one concrete problem, one persona and one before-and-after situation",
    "4": "A number, a real story or a user quote on a slide, with where it comes from, and a number for people helped, minutes or money saved. A made-up number with no source stays at 3"
  },
  "weight": 15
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
   "4": "Clear how Amazon Bedrock and AWS fit, and they say on stage why they chose this Bedrock model or how they keep its answers safe and correct"
  },
  "evidence": {
   "1": "No mention of Bedrock on stage",
   "2": "A logo list or a diagram with no roles",
   "3": "One simple diagram, each service has a job",
   "4": "The model choice reason or the safety method is said on stage (judge hears it; the lock record is checked under Technical depth, not here)"
  },
  "weight": 5
 },
 "v2": {
  "levels": {
    "1": "Could not tell how to use it, or only a classroom demo with no real setting in mind",
    "2": "Hard to follow without the team talking, or useful but key parts are missing or only planned",
    "3": "Easy to follow, each step is clear on screen, and a first user group is named",
    "4": "Clear at a glance: few steps, nothing confusing, no dead end, and a new user could do the main task in 3 steps or fewer"
  },
  "evidence": {
    "1": "Presenter must explain every click; demo uses fake data and no real setting",
    "2": "Screen is cluttered or steps unclear; main step is mocked or \"coming soon\"",
    "3": "Each step has a visible label or result; a first user group is named. Whether the flow runs is scored under Live demo, not here",
    "4": "The core flow is 3 steps or fewer on screen, no dead ends"
  },
  "weight": 14
 },
 "v4": {
  "levels": {
   "1": "Not mentioned",
   "2": "Said it can grow, with no reason (e.g. only \"AWS scales\")",
   "3": "Named one of: who or where else could use it, how many users, or a rough cost",
   "4": "A clear plan to grow, covering at least two of: who or where else (a named organisation that could pilot it counts), how many users, rough cost per user"
  },
  "evidence": {
   "1": "Not said",
   "2": "A claim only",
   "3": "One of the three",
   "4": "Two or more, stated on stage"
  },
  "weight": 4
 },
 "pitch_delivery": {
  "levels": {
   "1": "Hard to follow, or cut off at 6:00 before the demo or the close, or the team is not ready when called",
   "2": "Could follow, but the order jumped around, or the end was rushed, or part of the plan was skipped",
   "3": "Clear message. Finished by 6:00 without being cut off. The demo and the close were both shown. You could follow the order",
   "4": "Level 3, and you could repeat their main point in one sentence. Smooth handover between speakers. A clear close before 6:00"
  },
  "evidence": {
   "1": "Judge cannot state the main point; hard stop used and the key part was not shown",
   "2": "Order jumps; the end is rushed or a planned part is missing",
   "3": "Ended by 6:00 with the demo and the close shown (finishing early is fine). Judges score what they saw; the timer log is only a check for the chair",
   "4": "Judge can repeat the one-line message; smooth handover; a close line is spoken before 6:00"
  },
  "weight": 12
 },
 "live_demo": {
  "levels": {
   "1": "The demo does not run, or it is only slides or a recording",
   "2": "The demo runs only in part, or it needs recovery, or a pre-recorded clip replaces the core step",
   "3": "The core flow runs live from start to end with the locked app, and it includes the improvement. Small slips are recovered fast",
   "4": "Level 3, and the flow is smooth: no restart, no error, no waiting without a word of explanation, and the model answers an input the team typed live on stage"
  },
  "evidence": {
   "1": "App fails and no flow is shown, or the whole demo is a video",
   "2": "Error on the main flow, a restart, or a marked clip or the backup video replaces the core step (the backup video caps this at 2)",
   "3": "One real input, one real model answer, live, on the main flow that contains the improvement. Any clip is marked on screen",
   "4": "No restart or error, and the input was typed on stage (not pasted from a slide). Safety moments are scored under Responsible AI, not here"
  },
  "weight": 17
 },
 "progress": {
  "levels": {
   "1": "Same screens and behaviour as the Round 1 card",
   "2": "Compared with the Round 1 card, only the looks or the text changed, or the team only told you about a change and did not show it",
   "3": "Compared with the Round 1 card, one clear weakness is named and the main flow clearly works better (fewer steps, a better answer or fewer errors), shown live, with a clear Before and After",
   "4": "Compared with the Round 1 card, one big improvement that fixes the Round 1 weakness, shown live. Level 3, plus the team says why it chose this improvement (one piece of evidence) and gives one measure before and after (a baseline number and a target, or one real before/after example), and the live demo shows the result"
  },
  "evidence": {
   "1": "Same screens and same behaviour as the Before. Before = the Day 1 09:00 record, but never worse than the Round 1 card or video (if worse, use Round 1)",
   "2": "Colours, text, layout changed; no new behaviour, git diff touches only UI/styles",
   "3": "A change on the main flow beyond the Lab 1 to 3 work (Labs are the expected floor); the Before and After card shows it; the 3 typical uses or 5 test prompts improve",
   "4": "The spec's chosen improvement is done and shown live; the Round 1 weakness is named on the card; the slide gives the reason and the measure (before, target, after) and the Evidence Summary or the 5-prompt notes confirm it"
  },
  "weight": 12
 },
 "responsible_ai": {
  "levels": {
   "1": "Nothing about safety was shown, or the app gave an unsafe answer on stage",
   "2": "The team only told you about safety, and did not show it",
   "3": "One safety behaviour was visible in the demo (a Guardrails block, a refusal, or a warning with a limit). No personal data was shown",
   "4": "Safety was shown live, and the team explains how it protects users. No unsafe output was seen"
  },
  "evidence": {
   "1": "No mention; the app takes any input",
   "2": "\"We have a warning text\"; Guardrails said to be on, with no proof",
   "3": "The lock record shows Guardrails on (all teams that passed the 12/12 review have this); the team states the risk for their users and the rule they set",
   "4": "A tested unsafe prompt on the lock version with the result (live block or on the card), and a second measure named"
  },
  "weight": 8
 },
 "tech_depth": {
  "levels": {
   "1": "Bedrock is called in a basic way only, with no design choice",
   "2": "Works, but choices are not explained or tested",
   "3": "A sound design that the lock record confirms: prompts are tested on real examples (Lab 1 record), the settings match what was shown, and the other AWS services have clear jobs",
   "4": "Level 3, and one more good practice from the Well-Architected checklist is shown with evidence (for example cost control, error handling, logging, least privilege, or a managed retrieval or agent design)"
  },
  "evidence": {
   "1": "One model, one prompt, nothing else",
   "2": "Model picked without a reason; no test inputs",
   "3": "Lab 1 record, the lock record (model, Guardrails, services), a simple diagram that matches the deployed app",
   "4": "The checklist evidence link opens and shows it; the mentor's form confirms"
  },
  "weight": 8
 }
}
