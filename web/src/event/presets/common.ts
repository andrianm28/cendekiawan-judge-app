// Seed values shared by every preset. The stored configuration holds the live values.

import { DEFAULT_TEXTS } from '../texts'

export const DEFAULT_TEXT_VALUES: Record<string, string> = { ...DEFAULT_TEXTS }

export const DEFAULT_LIMITS = {
  maxTeams: 60, maxJudges: 30, maxText: 120, maxUrl: 500, pinLength: 6,
  sessionDays: 365, loginMaxFailures: 20, loginWindowMinutes: 15, minPanel: 2,
}
export const DEFAULT_TIMING = { syncMs: 3000, pollMs: 3000, stageMs: 1000, requestTimeoutMs: 8000, liveMs: 30000 }
export const DEFAULT_CSV = { scoresFilename: 'scores.csv', resultsFilename: 'results.csv', backupFilename: 'scores-backup.csv' }
