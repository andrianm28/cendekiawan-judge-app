// Selectable seeds. The operator picks one in Settings ("Load preset"); the server stores the result as the
// event configuration. Runtime code never reads a preset directly except as the seed of an empty server and
// as the fallback of local single-tablet mode.

import type { EventConfig } from '../types'
import { GRAND_FINALE_DEC_2026 } from './grand-finale-dec-2026'
import { FINALE_UM_DEC_2026 } from './finale-um-dec-2026'
import { UM_OCT_2026 } from './um-oct-2026'

export interface Preset { id: string; label: string; config: EventConfig }

export const PRESETS: Preset[] = [
  { id: 'um-oct-2026', label: 'UM Oct 2026 (20 teams, 5 judges)', config: UM_OCT_2026 },
  { id: 'grand-finale-dec-2026', label: 'Grand Finale Dec 2026 (10 teams, empty judges)', config: GRAND_FINALE_DEC_2026 },
  { id: 'finale-um-dec-2026', label: 'Finale UM Dec 2026 (10 teams, 4 judges, 8 criteria)', config: FINALE_UM_DEC_2026 },
]

/** The seed used while nothing is stored (keeps the existing Grand Final behaviour). */
export const DEFAULT_PRESET_ID = 'um-oct-2026'

export const presetConfig = (id: string): EventConfig | undefined => {
  const p = PRESETS.find((x) => x.id === id)
  return p && structuredClone(p.config)
}

export const defaultConfig = (): EventConfig => presetConfig(DEFAULT_PRESET_ID)!
