// Grand Finale (stage "finale") data types, shared by the API and the web app. Separate from Round 1.

export type Level = 1 | 2 | 3 | 4
export const LEVELS: Level[] = [1, 2, 3, 4]

export interface FinaleCriterion {
  /** Stable key in stored sheets: a-z, 0-9, _ (starts with a letter). */
  key: string
  name: string
  question: string
  /** Criteria with the same consecutive segment share a heading. */
  segment: string
  /** What each level looks like. */
  levels: Record<'1' | '2' | '3' | '4', string>
  /** Optional longer help for the (i) popup. */
  how?: string
  /** INTERNAL weight. Never sent to judges. */
  weight: number
}

export interface Finalist {
  id: string
  teamName: string
  appName: string
  university: string
  category?: string
  /** Presentation order, 1-based. Judges see the list in this order. */
  order: number
  appUrl?: string
  deckUrl?: string
  videoUrl?: string
  /** Committee-made "Round 1" card: one screenshot of the Round 1 app and one neutral line on the main Round 1 weakness.
   *  Only these two fields are stored (no score, rank or judge name). Absent when both are empty. */
  round1Card?: Round1Card
}
export interface Round1Card { image: string; line: string }

/** 'general' judges score. 'validator' judges (Ariel Yip, Andrian) never score: they write one validator note per team. */
export type JudgeGroup = 'general' | 'validator'
export const GROUPS: JudgeGroup[] = ['general', 'validator']
export interface FinaleJudge { id: string; name: string; title: string; affiliation: string; group: JudgeGroup }

/** Validator label. Verified: no cap. Partly / Not verified: cap on the criteria in FinaleConfig.validation.capCriteria. */
export type ValidatorLabel = 'verified' | 'partly' | 'not_verified'
export const LABELS: ValidatorLabel[] = ['verified', 'partly', 'not_verified']
export const LABEL_NAME: Record<ValidatorLabel, string> = { verified: 'Verified', partly: 'Partly verified', not_verified: 'Not verified' }
/** Tie-break step: a criterion key, or 'manual' (the operator's own order from the judges' top-3 tally). */
export type TieStep = string

export interface FinaleConfig {
  eventName: string
  title: string
  levelNames: [string, string, string, string]
  criteria: FinaleCriterion[]
  finalists: Finalist[]
  /** ISO time after which the server refuses new scores; null = no deadline. */
  deadline: string | null
  /** Key of the Live Demo criterion (operator caps it when the backup video was used). */
  liveDemoKey: string
  /** Score the operator caps Live Demo at when a team used the backup video (info for the operator; never applied automatically). */
  backupVideoCap: Level
  /** Validator caps. Applied automatically per score when results are computed: a score above the cap counts as the cap. */
  validation: { capCriteria: string[]; caps: { partly: Level; not_verified: Level } }
  /** Conflict of interest: this general judge does not score this team. The pair is skipped in the expected-sheet count, in
   *  `provisional` and in the lock check, and the team is averaged over the other judges (centered, see computeFinaleResults). Operator-set. */
  excluded: ExcludedPair[]
  /** Tie-break order: criterion keys (highest average first) and 'manual' last. */
  tieBreak: TieStep[]
  noteMaxLen: number
  commentMaxLen: number
  sessionDays: number
  /** Wrong PINs allowed per source in the window before login pauses. */
  loginMaxFailures: number
  loginWindowMinutes: number
}

export interface ExcludedPair { judgeId: string; teamId: string }

export interface StoredFinaleConfig { version: number; updatedAt: string; config: FinaleConfig }

/** What judges get: the configuration without weights, tie-break or the backup cap. */
export type JudgeFinaleConfig = Omit<FinaleConfig, 'criteria' | 'tieBreak' | 'backupVideoCap' | 'excluded'> & {
  criteria: Omit<FinaleCriterion, 'weight'>[]
}

export type PartialSheet = Partial<Record<string, Level>>

export interface SheetBody {
  sheet: PartialSheet
  note: string
  /** The judge saw the backup video instead of a live demo. Stored as given; the operator applies the Live Demo cap. */
  backupVideo: boolean
  status: 'draft' | 'submitted'
  /** The client's own counter; the server keeps only a higher one (409 otherwise, with the stored copy). */
  version: number
}
export interface SheetRecord extends SheetBody { judgeId: string; teamId: string; updatedAt: string }

/** A validator's note for one team: a label and two lines of evidence. No number. */
export interface ValidatorNote {
  teamId: string
  judgeId: string
  label: ValidatorLabel | null
  /** Exactly two short lines of evidence. */
  lines: [string, string]
  version: number
  updatedAt: string
}
export type ValidatorBody = Pick<ValidatorNote, 'label' | 'lines' | 'version'>
/** What general judges see: label and lines of the latest note that is complete. */
export interface ValidatorFacts { teamId: string; label: ValidatorLabel; lines: [string, string] }
export const LINE_MAX = 200
export const noteReady = (n: { label: ValidatorLabel | null; lines: string[] }): boolean => n.label !== null && n.lines.length === 2 && n.lines.every((l) => l.trim().length > 0)

export class FinaleApiError extends Error {
  readonly status: number
  readonly code: string
  readonly current?: unknown
  constructor(status: number, code: string, message: string, current?: unknown) {
    super(message)
    this.status = status
    this.code = code
    this.current = current
  }
}

export interface LoginResult {
  token: string
  role: 'judge' | 'validator' | 'admin'
  judge?: FinaleJudge
}
