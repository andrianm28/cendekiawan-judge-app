// Seed values for the Round 1 configuration, in one place. They are used only when the operator has
// not stored a configuration (GET /r1/config falls back to DEFAULT_CONFIG; the operator's Settings
// tab edits it, and "Reset to defaults" returns here). Shared by the API and the web app.
// Nothing outside this module (and ./demo.ts for demo data) may hold an event value.

import { DEFAULT_CRITERION_GUIDES, type CriterionGuide } from './criterionGuide'
import { DEFAULT_TOUR, type TourConfig } from './tour'
import { DEFAULT_GUIDE, type GuideLang, type GuideSection } from './guide'

export type LevelText = Record<'1' | '2' | '3' | '4', string>

export interface CriterionConfig {
  /** Stable id of the criterion in stored sheets: a-z, 0-9, _ (starts with a letter). */
  key: string
  name: string
  /** Criteria with the same consecutive segment are shown under one heading. */
  segment: string
  question: string
  /** Weight of this criterion; the final score is 100 x sum(points x level) / (4 x sum(points)). */
  points: number
  levels: LevelText
  /** The scoring guide popup: what it asks, a tip and the evidence a 4 needs. Optional: older stored rubrics lack it (see criterionGuide). */
  guide?: CriterionGuide
}

export interface StageConfig {
  id: string
  name: string
  /** Size of the cut line: the shortlist that leaves this stage. */
  cutN: number
  /** Judges per entry (default for auto-assign). */
  kPerEntry: number
  /** 'all': every imported entry. 'shortlist-of-previous': the previous stage's shortlist. */
  source: 'all' | 'shortlist-of-previous'
}

export interface Round1Config {
  eventName: string
  roundTitle: string
  subtitle: string
  /** ISO date-time shown in the UI; '' = not set. */
  deadlineAt: string
  announceAt: string
  /** ISO date-time when judges must finish scoring; shown to judges. '' = not set. */
  judgeDeadlineAt: string
  /** true: scores are refused after judgeDeadlineAt. false (default): the operator locks by hand and may extend. */
  lockAtDeadline: boolean
  /** IANA time zone of the event; the deadline is always shown in it. */
  eventTimezone: string
  /** Per-judge overrides by judge id. timezone: IANA ('' = the event zone). deadlineAt: ISO ('' = the global judgeDeadlineAt). */
  judgeSettings: Record<string, { timezone: string; deadlineAt: string }>
  categories: { id: string; name: string }[]
  conflictRule: { enabled: boolean; entryField: 'university' | 'teamName' | 'appName' | 'category'; judgeField: 'affiliation' | 'title' | 'name' }
  stages: StageConfig[]
  rubric: { levelNames: [string, string, string, string]; criteria: CriterionConfig[]; noteMaxLen: number; showWeights: boolean }
  /** What the judge's home screen and team page show. */
  home: { showGuide: boolean; showStatus: boolean; guideVideoUrl: string; guideVideoTitle: string; judgeOrder: 'shuffle' | 'alpha' }
  /** The usage guide on the judge's home screen, one list of sections per language. */
  guide: Record<GuideLang, GuideSection[]>
  /** In-app viewer for each team's deck and video. Off: judges get only the open-in-new-tab links. */
  viewer: { enabled: boolean }
  /** The guided tour: on/off and the steps. */
  tour: TourConfig
  /** Optional free-text feedback about a team, below the criteria on each scoring sheet. Not part of the score. */
  teamFeedback: { enabled: boolean; label: string; placeholder: string; maxLen: number; required: boolean }
  /** The "Quick facts" card on a team page: neutral facts per entry (entry.facts). maxItems and maxLen bound what an import may carry. */
  quickFacts: { enabled: boolean; title: string; maxItems: number; maxLen: number }
  /** The "Send feedback" button: feedback from judges about this app (bugs, confusing screens, ideas). */
  appFeedback: { enabled: boolean; buttonLabel: string; title: string; placeholder: string; categories: { id: string; name: string }[]; maxLen: number; thanks: string }
  /** Google sign-in for the operator. clientId '' = off (the environment may still supply one). operatorPinEnabled false = the operator PIN no longer works; judge PINs are never affected. */
  sso: { clientId: string; allowedDomain: string; operatorPinEnabled: boolean }
  texts: Record<TextKey, string>
  limits: { maxEntries: number; maxJudges: number; maxText: number; maxUrl: number; pinLength: number; sessionDays: number; loginMaxFailures: number; loginGlobalMaxFailures: number; loginWindowMinutes: number }
  timing: { syncMs: number; pollMs: number; requestTimeoutMs: number; tokenCheckMs: number }
  csv: { filename: string; headers: Record<CsvHeaderKey, string> }
}

/** Text templates may use {name} placeholders; see ./text.ts. */
export const DEFAULT_TEXTS = {
  loginTitle: 'Enter your PIN',
  loginHint: 'Use the PIN the organiser gave you.',
  loginButton: 'Log in',
  loginGoogleOr: 'Operator or committee: sign in with Google',
  loginGoogleFailed: 'Google sign-in failed. Use an eliteacademy.id account.',
  loginChecking: 'Checking…',
  wrongPin: 'Wrong PIN. Try again.',
  unreachable: 'Cannot reach the server. Check your connection and try again.',
  logout: 'Log out',
  pinDelete: 'Delete',
  queueTitle: 'My queue',
  backToQueue: '‹ Queue',
  stageLabel: 'Stage',
  synced: 'Synced',
  saving: 'Saving…',
  offlineWaiting: 'Offline · {n} waiting',
  offline: 'Offline',
  scoreSuffix: '/100',
  deadlineLine: 'Scoring closes {myt} MYT · {local} on your device · {left} left',
  countdownTitle: 'Judging closes in',
  countdownClosed: 'Judging closed',
  countdownAt: '{myt} MYT',
  countdownAtLocal: '{myt} MYT ({local})',
  countdownUnitD: 'd',
  countdownUnitH: 'h',
  countdownUnitM: 'm',
  countdownUnitS: 's',
  criterionGuideOpen: 'Scoring guide for {name}',
  criterionGuideClose: 'Close',
  criterionGuideAsks: 'What it asks',
  criterionGuideLevels: 'What each level looks like',
  criterionGuideEvidence: 'Evidence needed for a 4',
  criterionGuideTip: 'How to decide',
  criterionGuideHow: 'How to find the evidence',
  criterionGuideSources: 'Open it now',
  criterionGuideBack: 'Back to {name}',
  tourTitle: 'Guided tour',
  tourTake: 'Take the tour',
  tourReplay: 'Replay the tour',
  tourFinished: '✓ You finished the tour.',
  tourHelp: 'Help',
  tourStep: 'Step {n} of {total}',
  tourNext: 'Next',
  tourBack: 'Back',
  tourSkip: 'Skip tour',
  tourFinish: 'Finish',
  tourIntro: 'New here? A two-minute tour shows the whole judging job.',
  deadlinePast: 'The scoring deadline has passed ({myt} MYT). Ask the organiser if you still need to score.',
  lockedBanner: '{stage} is locked. Scores can no longer be changed.',
  absentBanner: 'You are marked absent, so your scores are not saved. Ask the operator.',
  linkDeck: 'Deck (PDF)',
  linkVideo: 'Demo video',
  linkApp: 'App',
  viewDeck: 'View deck here',
  viewVideo: 'Watch video here',
  hideViewer: 'Hide',
  openNewTab: 'Open in new tab',
  viewerLoading: 'Loading…',
  viewerFallback: 'This file may not show here. If it stays blank, use Open in new tab.',
  pdfPage: 'Page {n} of {total}',
  pdfPrev: 'Previous page',
  pdfNext: 'Next page',
  pdfFailed: 'The deck could not be shown here.',
  videoTitle: 'Demo video',
  deckTitle: 'Deck (PDF)',
  guideTitle: 'How to use this app',
  guideShow: 'Show guide',
  guideHide: 'Hide guide',
  guideVideoButton: 'Watch the 4-minute guide',
  guideVideoHide: 'Hide the guide video',
  statusTitle: 'My scoring status',
  statusAssigned: 'Assigned',
  statusSubmittedCount: 'Submitted',
  statusDraftCount: 'Draft',
  statusTodoCount: 'Not started',
  statusAllDone: 'All your teams are submitted. Thank you.',
  statusNoDeadline: 'No scoring deadline is set.',
  statusTeams: 'My teams',
  rubricHint: "Score from the team's deck, demo video and app. Give the highest level whose whole description is met; if only part of a level is met, give the level below. Give 1 or 4 only when you can point to what earns it.",
  tabFeedback: 'App feedback',
  teamFeedbackRequired: 'Feedback for this team is required before you can submit.',
  teamFeedbackCount: '{n} / {max}',
  teamFeedbackResults: 'Judge feedback',
  teamFeedbackNone: 'No feedback yet.',
  appFeedbackCategory: 'Category',
  appFeedbackScreen: 'Which screen (optional)',
  appFeedbackText: 'Your feedback',
  appFeedbackSend: 'Send',
  appFeedbackCancel: 'Close',
  appFeedbackSending: 'Sending…',
  appFeedbackQueued: 'No connection. Your feedback is saved on this device and will be sent automatically.',
  appFeedbackMine: 'Your earlier feedback',
  appFeedbackNone: 'You have not sent any feedback yet.',
  appFeedbackWaiting: 'Waiting to send',
  appFeedbackDevice: 'Device details are attached automatically.',
  appFeedbackAnother: 'Send more feedback',
  appFeedbackOperatorTitle: 'App feedback from judges',
  appFeedbackAll: 'All categories',
  appFeedbackDownload: 'Download CSV',
  noteLabel: 'Note (optional): their main point in one sentence',
  submit: 'Submit score',
  scoreAll: 'Score all {total} criteria ({done}/{total})',
  submittedNote: '✓ Submitted. To change it, tap a new level, then press Submit again.',
  submittedLockedNote: '✓ Submitted.',
  refusedNote: 'Not submitted: the deadline has passed and the server did not accept this score.',
  refusedPill: 'Not submitted',
  refusedSync: '{n} not submitted (deadline passed)',
  progress: '{done} of {total} submitted',
  filterLabel: 'Filter by category',
  filterAll: 'All',
  noEntries: 'No entries assigned to you yet.',
  noneInCategory: 'Nothing in this category.',
  statusTodo: 'To do',
  statusDraft: 'Draft',
  statusSubmitted: 'Submitted',
  operatorTitle: 'Operator board',
  tabProgress: 'Progress',
  tabResults: 'Top {n}',
  tabAssign: 'Assign',
  tabScores: 'Scores',
  tabImport: 'Import',
  tabAudit: 'Audit',
  tabStatus: 'Status',
  dashRefresh: 'Refresh',
  dashUpdated: 'Updated {time}',
  dashExport: 'Export status CSV',
  dashOverall: 'Overall',
  dashSheets: 'Sheets submitted',
  dashDone: 'Done',
  dashTeamsFull: 'Teams fully scored',
  dashTeamsZero: 'Teams with no score',
  dashDeadlines: 'Deadlines',
  dashDeadlineJudge: 'Judges: {deadline} ({left})',
  dashAnnounce: 'Announcement',
  dashLockState: 'Scoring',
  dashLockedManual: 'Locked by the operator',
  dashLockedDeadline: 'Locked after each judge deadline',
  dashOpen: 'Open (no automatic lock)',
  dashJudges: 'Judges',
  dashTeams: 'Teams',
  dashSubmitted: 'Submitted',
  dashDraft: 'Draft',
  dashLastActivity: 'Last activity',
  dashDeadline: 'Deadline',
  dashNever: 'never',
  dashAbsent: 'Absent',
  dashStandingDone: 'Done',
  dashStandingOk: 'On track',
  dashStandingBehind: 'Behind',
  dashStandingOverdue: 'Overdue',
  dashJudgesDone: 'Judges done',
  dashAvg: 'Average',
  dashSpread: 'Spread',
  dashTie: 'Tie at cut',
  dashFeedback: 'Feedback',
  dashFeedbackApp: 'App feedback',
  dashFeedbackTeam: 'Team feedback',
  dashNew: '{n} new',
  dashHealth: 'Health',
  dashLastSheet: 'Last score saved',
  dashLockouts: 'Wrong PINs',
  dashLockoutsNone: 'No wrong PINs in the last {minutes} min.',
  dashLockoutRow: '{n} of {max}',
  dashLockedOut: 'locked out',
  dashRefused: 'Refused saves',
  dashRefusedNone: 'Not recorded by the server.',
  dashNoTeams: 'No teams are assigned yet.',
  tabSettings: 'Settings',
  lockButton: 'Lock {stage}',
  unlockButton: '🔒 Locked · unlock',
  confirmLock: 'Lock {stage}? Judges can no longer change sheets.',
  confirmUnlock: 'Unlock {stage}?',
  lockedOperator: '{stage} is locked. Unlock it first.',
  csvButton: 'CSV',
  resetPhrase: 'RESET',
  resetLockedPhrase: 'RESET LOCKED ROUND',
} as const
export type TextKey = keyof typeof DEFAULT_TEXTS

export const CSV_HEADER_KEYS = ['rank', 'entry', 'team', 'app', 'university', 'category', 'final', 'judgesDone', 'judgesTotal', 'judgeFinal', 'criterionAvg', 'teamFeedback'] as const
export type CsvHeaderKey = (typeof CSV_HEADER_KEYS)[number]

/** judgeFinal takes {name}; criterionAvg takes {key} and {name} of the criterion. */
export const DEFAULT_CSV_HEADERS: Record<CsvHeaderKey, string> = {
  rank: 'Rank', entry: 'Entry', team: 'Team', app: 'App', university: 'University', category: 'Category', final: 'Final',
  judgesDone: 'Judges done', judgesTotal: 'Judges total', judgeFinal: 'Final {name}', criterionAvg: 'Avg {key}', teamFeedback: 'Judge feedback',
}

export const DEFAULT_CONFIG: Round1Config = {
  eventName: 'AWS CendekiAwan Bedrock AI Solution',
  roundTitle: 'Round 1 judging',
  subtitle: 'Score your assigned entries at your own pace',
  deadlineAt: '2026-12-08T04:00:00Z',
  announceAt: '2026-12-11T04:00:00Z',
  judgeDeadlineAt: '2026-12-10T10:00:00Z',
  lockAtDeadline: false,
  eventTimezone: 'Asia/Kuala_Lumpur',
  judgeSettings: {},
  categories: [
    { id: 'education', name: 'Education' },
    { id: 'health', name: 'Health' },
    { id: 'environment', name: 'Environment' },
    { id: 'finance', name: 'Finance' },
    { id: 'govtech', name: 'GovTech' },
  ],
  conflictRule: { enabled: true, entryField: 'university', judgeField: 'affiliation' },
  stages: [
    // One stage: the committee picks the ~30 teams outside the app; the judges here score those and the cut is the Top 10.
    // Extra stages stay supported (Settings -> Add stage) but are not used by default.
    { id: 'stage1', name: 'Round 1', cutN: 10, kPerEntry: 5, source: 'all' },
  ],
  rubric: {
    levelNames: ['Poor', 'Fair', 'Good', 'Excellent'],
    criteria: ([
    {
      key: "d1", name: "Real problem", segment: "Problem",
      question: "Is it a real problem for real people?",
      points: 20,
      levels: {
        1: "No problem stated, only the app",
        2: "A problem, but vague: unclear what it is or who has it",
        3: "Clear problem and clear users",
        4: "Clear problem and users, backed by evidence: a number, a real story, or what users said",
      },
    },
    {
      key: "d3", name: "Fresh idea", segment: "Solution",
      question: "Does it really need AI, and is it different from what people use today?",
      points: 20,
      levels: {
        1: "A generic chatbot or sample app; nothing specific to their user",
        2: "A common idea, done fine, but unclear why it needs AI",
        3: "Clear why AI is needed for this user's problem (not just a form or a search)",
        4: "Clearly needs AI, and they say what people use today and what their app does that it cannot",
      },
    },
    {
      key: "d2", name: "Built on AWS", segment: "Solution",
      question: "How well does the app use AWS, with Amazon Bedrock at its core?",
      points: 25,
      levels: {
        1: "Amazon Bedrock not shown or explained",
        2: "Names AWS services, but unclear what each does",
        3: "Clear what Amazon Bedrock does in the app and how any other AWS services connect to it",
        4: "Clear how Amazon Bedrock and AWS fit, and they explain why this Bedrock model or how they keep its answers safe and correct",
      },
    },
    {
      key: "v2", name: "Easy to use", segment: "Demo video",
      question: "Could its intended user use it without help?",
      points: 25,
      levels: {
        1: "Could not tell how to use it",
        2: "Hard to follow; without the team talking I could not tell what to do on screen",
        3: "Easy to follow; each step is clear on screen",
        4: "Clear at a glance: few steps, nothing confusing",
      },
    },
    {
      key: "v1", name: "Clear impact", segment: "Real-world impact",
      question: "Did they explain how it helps real people?",
      points: 35,
      levels: {
        1: "Only features, no real situation",
        2: "Mentioned a use, but vague",
        3: "Described a specific user's situation (a persona is fine) and how the app helps them",
        4: "A specific user's situation, plus how much it helps as a number (an estimate is fine: people helped, time or money saved)",
      },
    },
    {
      key: "d4", name: "Usable in real life", segment: "Real-world impact",
      question: "Could a real organisation or community start using it?",
      points: 20,
      levels: {
        1: "Only a classroom demo; no real setting in mind",
        2: "Useful, but key parts are missing or only planned",
        3: "The main task works end to end in the video, and they say who would use it first (an organisation or community)",
        4: "Works end to end, and they name a real organisation that could pilot it (no agreement needed) and why it fits them",
      },
    },
    {
      key: "v4", name: "Can grow", segment: "Real-world impact",
      question: "Could it serve many more people?",
      points: 20,
      levels: {
        1: "Not mentioned",
        2: "Said it can grow, with no reason (e.g. only \"AWS scales\")",
        3: "Named one of: who or where else could use it, how many users, or a rough cost",
        4: "A clear plan to grow, covering at least two of: who or where else, how many users, rough cost per user",
      },
    },
    {
      key: "d5", name: "Clear pitch", segment: "Closing",
      question: "Was the pitch clear and easy to follow?",
      points: 20,
      levels: {
        1: "Hard to follow",
        2: "Could follow, but jumped around or was cut off at 5:00",
        3: "Easy to follow from start to end, within 5 minutes (any order is fine)",
        4: "Easy to follow, within 5 minutes, and memorable: I could repeat their main point",
      },
    },
    ] as CriterionConfig[]).map((c) => ({ ...c, guide: { ...DEFAULT_CRITERION_GUIDES[c.key] } })),
    noteMaxLen: 200,
    showWeights: true,
  },
  home: { showGuide: true, showStatus: true, guideVideoUrl: '', guideVideoTitle: '', judgeOrder: 'shuffle' },
  guide: structuredClone(DEFAULT_GUIDE),
  viewer: { enabled: true },
  tour: structuredClone(DEFAULT_TOUR),
  teamFeedback: { enabled: true, label: 'Feedback for this team', placeholder: 'Optional: what worked well and what could be better. Only the organisers read this. It does not change your score.', maxLen: 1000, required: false },
  quickFacts: { enabled: true, title: 'Quick facts', maxItems: 8, maxLen: 80 },
  sso: { clientId: '', allowedDomain: 'eliteacademy.id', operatorPinEnabled: true },
  appFeedback: {
    enabled: true, buttonLabel: 'Send feedback', title: 'Feedback about this app',
    placeholder: 'Tell us what went wrong, what confused you, or what would help.',
    categories: [{ id: 'bug', name: 'Bug' }, { id: 'confusing', name: 'Confusing' }, { id: 'suggestion', name: 'Suggestion' }, { id: 'other', name: 'Other' }],
    maxLen: 2000, thanks: 'Thank you. Your feedback was sent to the organisers.',
  },
  texts: { ...DEFAULT_TEXTS },
  limits: { maxEntries: 500, maxJudges: 100, maxText: 200, maxUrl: 500, pinLength: 6, sessionDays: 365, loginMaxFailures: 20, loginGlobalMaxFailures: 500, loginWindowMinutes: 15 },
  timing: { syncMs: 4000, pollMs: 8000, requestTimeoutMs: 8000, tokenCheckMs: 30000 },
  csv: { filename: 'round1-results.csv', headers: { ...DEFAULT_CSV_HEADERS } },
}

/** A fresh copy, so callers can edit it. */
export const defaultConfig = (): Round1Config => structuredClone(DEFAULT_CONFIG)
