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
  /** 'round1' = one of the 8 Round 1 criteria re-scored; 'new' = added for the finale. */
  origin: 'round1' | 'new'
  /** What each level looks like. A text starting with "TODO" is a placeholder (see finale-scoring-package.md). */
  levels: Record<'1' | '2' | '3' | '4', string>
  /** Optional longer help for the (i) popup. */
  how?: string
  /** INTERNAL weight. Never sent to judges or assessors. */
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

export type JudgeGroup = 'general' | 'technical'
export const GROUPS: JudgeGroup[] = ['general', 'technical']
/** A general judge, or one of the technical judges (separate role, own PIN, scores a subset and fills Progress Evidence). */
export interface FinaleJudge { id: string; name: string; title: string; affiliation: string; group: JudgeGroup; /** An AI judge (technical group, own login). Marked in the operator views only. */ ai?: boolean }
export type GroupShare = Record<JudgeGroup, number>
/** 'pooled': every score counts equally. 'panel': each group's average gets its share (per criterion, else the default). */
export interface CombineConfig { mode: 'pooled' | 'panel'; defaultShare: GroupShare; perCriterion: Record<string, GroupShare> }

/** How the technical judges' Progress Evidence rating feeds the score. */
export type ProgressMode = 'evidence' | 'weighted'
/** Criterion key whose average breaks a tie, or 'manual' (the operator's own order). */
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
  /** Key of the Progress Since Round 1 criterion (the one an assessor rating can blend into). */
  progressKey: string
  /** Score the operator caps Live Demo at when a team used the backup video (info for the operator; never applied automatically). */
  backupVideoCap: Level
  /** Criterion keys each group scores. A judge sees and must complete only these. */
  groups: Record<JudgeGroup, string[]>
  combine: CombineConfig
  /** Judge severity: 'judge' subtracts each judge's own level offset (within their group) from their scores before pooling. Decide and freeze on Thursday night. */
  severity: { centering: 'off' | 'judge' }
  /** The AI technical judge: 'equal' counts like a human technical judge; 'advisory' keeps its sheets out of every total, rank and tie-break (the operator still sees them). */
  aiJudge: { mode: 'equal' | 'advisory' }
  progress: { mode: ProgressMode; /** 0..1 share of the Progress criterion taken from the technical judges' evidence ratings in 'weighted' mode. */ evidenceShare: number }
  /** Tie-break order: criterion keys (highest average first) and 'manual' last. */
  tieBreak: TieStep[]
  noteMaxLen: number
  commentMaxLen: number
  sessionDays: number
  /** Wrong PINs allowed per source in the window before login pauses. */
  loginMaxFailures: number
  loginWindowMinutes: number
}

export interface StoredFinaleConfig { version: number; updatedAt: string; config: FinaleConfig }

/** What judges get: the configuration without weights. */
export type JudgeFinaleConfig = Omit<FinaleConfig, 'criteria' | 'progress' | 'tieBreak' | 'backupVideoCap' | 'groups' | 'combine' | 'severity' | 'aiJudge'> & {
  criteria: Omit<FinaleCriterion, 'weight'>[]
}

export type PartialSheet = Partial<Record<string, Level>>

export interface SheetBody {
  sheet: PartialSheet
  note: string
  /** The judge saw the backup video instead of a live demo. Stored as given; the operator applies the Live Demo cap. */
  backupVideo: boolean
  status: 'draft' | 'submitted'
  /** Written reason per criterion key. Only an AI judge may send it; never shown to other judges. */
  reasons?: Record<string, string>
  /** The client's own counter; the server keeps only a higher one (409 otherwise, with the stored copy). */
  version: number
}
export interface SheetRecord extends SheetBody { judgeId: string; teamId: string; updatedAt: string }

/** A technical judge's Progress Evidence record for one team (one per technical judge and team). */
export interface ProgressEvidence {
  teamId: string
  judgeId: string
  baseline: EvidenceSide
  final: EvidenceSide
  /** 1-4 rating for Progress Since Round 1; null while not rated. Never shown to judges. */
  rating: Level | null
  comment: string
  /** Operator-only flag: the team was coached closely. */
  coachedClosely: boolean
  version: number
  updatedAt: string
}
export interface EvidenceSide {
  specDone: number | null
  specTotal: number | null
  mustDone: number | null
  mustTotal: number | null
  /** Quality of the 5 test prompts, each 1-4 or null. */
  promptRatings: (Level | null)[]
  guardrails: boolean | null
  /** Three typical uses of the app. */
  uses: string[]
}
export type EvidenceBody = Pick<ProgressEvidence, 'baseline' | 'final' | 'rating' | 'comment' | 'coachedClosely' | 'version'>

/** The neutral facts judges may see (no rating, no comment, no coached flag). */
export interface EvidenceFacts { teamId: string; baseline: EvidenceSide; final: EvidenceSide }

export const PROMPT_COUNT = 5
export const USE_COUNT = 3
export const emptySide = (): EvidenceSide => ({ specDone: null, specTotal: null, mustDone: null, mustTotal: null, promptRatings: Array(PROMPT_COUNT).fill(null), guardrails: null, uses: Array(USE_COUNT).fill('') })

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
  role: 'judge' | 'technical' | 'admin'
  judge?: FinaleJudge
}
