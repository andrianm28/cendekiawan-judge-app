// Event configuration for the Grand Final / Grand Finale judging app. Shared by the API and the web app.
// Nothing about one event is hard-coded in runtime code: the operator edits this in Settings, the server
// stores it (versioned), and the presets module only seeds it. See docs/adr/0014-grand-finale-event-config.md.

export type Level = 1 | 2 | 3 | 4

/** A category is also a showcase block: its teams present together. Group number = position + 1. */
export interface Category {
  id: string
  name: string
  /** Optional key-visual image path or URL ('' = none). */
  image: string
}
export type CategoryId = string

export interface Team {
  id: string
  /** Showcase order (default running order inside a category). */
  order: number
  category: CategoryId
  /** University or organisation, short form (shown everywhere). */
  university: string
  /** Long form for the stage screen; '' = use `university`. */
  universityFull: string
  teamName: string
  appName: string
  /** Live app link (QR on the stage screen). Empty or https only. */
  appUrl: string
  deckUrl: string
  videoUrl: string
  /** Finale UM only: the committee's Round 1 card (https image + one neutral line). Absent or empty = no card. */
  /** Optional extra link shown only on the presenter screen (button "Demo input text"). https only; absent or empty = no button. */
  inputTextUrl?: string
  round1Card?: { image: string; line: string }
}

/** A judge as the operator manages it. PINs are never part of the configuration. */
export interface ConfigJudge {
  id: string
  name: string
  /** Role and organisation, shown on the judge's tablet. */
  title: string
  /** Category the judge owns for tie-breaks ('' = none). */
  category: CategoryId | ''
  absent: boolean
}

export interface EventDay { id: string; label: string; date: string; note: string }

/** Optional judge guide for one criterion (finale preset only). Plain text; lines starting "- " are bullets. Never holds weights. */
export interface CriterionGuide {
  /** What the criterion asks. */
  asks: string
  /** What to look for on stage. */
  look: string
  /** How to decide between levels. */
  decide: string
  /** One-line tip. */
  tip: string
}

export interface CriterionConfig {
  /** Stable key stored in sheets (e.g. d1). */
  key: string
  name: string
  /** Segment heading; consecutive criteria with the same segment share it. */
  segment: string
  /** When in the slot this segment runs, e.g. 0:00–0:45 ('' = not shown). */
  segmentTime: string
  question: string
  /** Operator-only subtotal this criterion counts toward (UM preset: C1 for D criteria, C2 for V), '' = none. */
  subtotal: string
  points: number
  levels: Record<'1' | '2' | '3' | '4', string>
  /** Absent = no guide button on the score sheet. */
  stageGuide?: CriterionGuide
}

export interface AwardRank { id: string; name: string }
export interface ManualAward { id: string; name: string }

export type AwardMode = 'category-winners' | 'overall-top-n'

export interface EventConfig {
  event: {
    name: string
    /** Big title on the login and home screens, e.g. "Judging". */
    title: string
    subtitle: string
    dateRange: string
    venue: string
    timezone: string
    days: EventDay[]
  }
  brand: {
    logo: string
    partnerLogos: { src: string; alt: string }[]
    logoAlt: string
    /** Logo for printed sheets (dark on white). */
    printLogo: string
    /** Judge brief PDF and video for the judges' tablets ('' = not shown). */
    judgeBriefPdf: string
    judgeBriefVideo: string
  }
  categories: Category[]
  teams: Team[]
  judges: ConfigJudge[]
  pitch: {
    seconds: number
    /** The timer turns amber at this many seconds left. */
    warnSeconds: number
    /** The operator may pause the timer (e.g. between deck and video). */
    pausable: boolean
  }
  rubric: {
    levelNames: [string, string, string, string]
    criteria: CriterionConfig[]
    noteMaxLen: number
    showWeights: boolean
    /** Criteria keys shown to the tie-deciding judge to help (not applied). */
    tieHelpKeys: string[]
  }
  awards: {
    mode: AwardMode
    /** Rank awards, rank 1 first. In overall-top-n mode the list length is N. */
    ranks: AwardRank[]
    /** 'last-first' = the MC reads the lowest rank first. */
    announce: 'last-first' | 'first-first'
    /** Awards the operator fills by hand (e.g. People's Choice). */
    manual: ManualAward[]
  }
  deliberation: {
    /** Shown to judges and on the MC sheet, free text (e.g. 12.05–12.35). */
    windowText: string
    startTime: string
    endTime: string
    /** Tie-break rules: when off, exact ties are never put to a judge or the operator. */
    tieBreaks: boolean
  }
  texts: Record<string, string>
  limits: {
    maxTeams: number
    maxJudges: number
    maxText: number
    maxUrl: number
    pinLength: number
    sessionDays: number
    loginMaxFailures: number
    loginWindowMinutes: number
    /** At least this many judges stay on the panel when one is marked absent. */
    minPanel: number
  }
  timing: { syncMs: number; pollMs: number; stageMs: number; requestTimeoutMs: number; liveMs: number }
  csv: { scoresFilename: string; resultsFilename: string; backupFilename: string }
}

/** A stored configuration: versioned, bumped by every successful update. Judges live in their own accounts. */
export interface StoredConfig { version: number; updatedAt: string; config: Omit<EventConfig, 'judges'> }

export interface ConfigError { path: string; message: string }

/** One stored manual award value (People's Choice): a team id, or free text. */
export interface ManualAwardValue { teamId: string; text: string }
