// Every judge, login and operator string the operator may change in Settings. `{name}` style placeholders
// are filled by `fmt`. These are the seed values; the stored configuration holds the live ones.

export const DEFAULT_TEXTS = {
  loginTitle: 'Enter your PIN',
  loginHint: '',
  loginButton: 'Log in',
  loginChecking: 'Checking…',
  wrongPin: 'Wrong PIN. Try again.',
  unreachable: 'Cannot reach the server. Check the Wi-Fi and try again.',
  pinDelete: 'Delete',
  logout: 'Log out',
  whoIsScoring: 'Who is scoring?',
  deliberationButton: 'Deliberation',
  leaderboardLink: 'Live leaderboard',
  printLink: 'Print rubric card and backup sheets',
  groupLabel: 'Group',
  judgeLabel: 'Judge',
  ownsLabel: 'Owns {category} (decides its winner if tied)',
  teamsSubmitted: '{done} of {total} submitted · up to {minutes} minutes each',
  pitchLabel: '{minutes}-minute pitch',
  pitchStartsSoon: 'Pitch starts soon',
  paused: 'Paused',
  upNext: 'Up next',
  onStage: 'On stage',
  rubricHint: 'Score what you see and hear in the whole slot, pitch and video; only what is shown or said counts. Give the highest level whose whole description is met; if only part of a level is met, give the level below. Give 1 or 4 only when you can point to what earns it.',
  printRubricIntro: 'One rubric for the whole slot, in the order the teams present. Score each criterion 1 Poor · 2 Fair · 3 Good · 4 Excellent from what you see and hear in the pitch and the demo video; the weight is its share of the final. Only what is shown or said counts; normal video editing is fine. Give the highest level whose whole description is met; if only part of a level is met, give the level below. Give 1 or 4 only when you can point to what earns it. Any order of presenting is fine.',
  submitScore: 'Submit score',
  tieChoose: 'Tie in {category}: tap to choose the winner.',
  tieChosen: 'Tie in {category}: you chose {team}. Tap to change.',
  stageScreenButton: 'Stage screen ↗',
  settingsTab: 'Settings',
  resetPhrase: 'RESET',
  resetLockedPhrase: 'RESET LOCKED RESULT',
  lockedBanner: 'The result is locked. Scores can no longer change.',
  absentBanner: 'You are marked absent, so your scores do not count. Ask the operator.',
  mcSheetTitle: 'MC sheet',
  manualAwardsTitle: 'Awards decided by hand',
  manualAwardPlaceholder: 'Choose the winner',
} as const
export type TextKey = keyof typeof DEFAULT_TEXTS

/** `{name}` placeholders in config texts. */
export const fmt = (template: string, vars: Record<string, string | number> = {}): string =>
  template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m))
