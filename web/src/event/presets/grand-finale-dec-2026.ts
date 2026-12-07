// Preset "Grand Finale Dec 2026": CendekiAwan National Bedrock Hackathon Grand Finale, 16-18 December 2026,
// The Gardens Ballroom, Mid Valley, Kuala Lumpur. 10 finalists as placeholders (overwritten by the import of the
// Round 1 Top 10), no judges, overall Top N awards plus a People's Choice the operator fills in by hand.

import { UM_OCT_2026 } from './um-oct-2026'
import { DEFAULT_CSV, DEFAULT_LIMITS, DEFAULT_TEXT_VALUES, DEFAULT_TIMING } from './common'
import type { EventConfig, Team } from '../types'

const placeholder = (n: number): Team => ({
  id: `t${String(n).padStart(2, '0')}`, order: n, category: UM_OCT_2026.categories[Math.floor((n - 1) / 2)].id,
  university: 'University', universityFull: '', teamName: `Finalist ${n}`, appName: `Finalist ${n}`, appUrl: '', deckUrl: '', videoUrl: '',
})

export const GRAND_FINALE_DEC_2026: EventConfig = {
  event: {
    name: 'CendekiAwan National Bedrock Hackathon',
    title: 'Grand Finale',
    subtitle: 'Top 10 finalists',
    dateRange: '16–18 December 2026',
    venue: 'The Gardens Ballroom, Mid Valley, Kuala Lumpur',
    timezone: 'MYT (UTC+8)',
    days: [
      { id: 'day1', label: 'Day 1', date: '2026-12-16', note: '' },
      { id: 'day2', label: 'Day 2', date: '2026-12-17', note: '' },
      { id: 'day3', label: 'Day 3', date: '2026-12-18', note: '' },
    ],
  },
  // The UM judge brief (PDF and video) was made for that event; the finale adds its own.
  brand: { ...structuredClone(UM_OCT_2026.brand), judgeBriefPdf: '', judgeBriefVideo: '' },
  categories: structuredClone(UM_OCT_2026.categories),
  teams: Array.from({ length: 10 }, (_, i) => placeholder(i + 1)),
  judges: [],
  pitch: { ...UM_OCT_2026.pitch },
  rubric: structuredClone(UM_OCT_2026.rubric),
  awards: {
    mode: 'overall-top-n',
    ranks: [
      { id: 'winner', name: 'Winner' },
      { id: 'runner-up-1', name: '1st runner-up' },
      { id: 'runner-up-2', name: '2nd runner-up' },
    ],
    announce: 'last-first',
    manual: [{ id: 'peoples-choice', name: "People's Choice" }],
  },
  deliberation: { windowText: '', startTime: '', endTime: '', tieBreaks: true },
  texts: { ...DEFAULT_TEXT_VALUES },
  limits: { ...DEFAULT_LIMITS },
  timing: { ...DEFAULT_TIMING },
  csv: { ...DEFAULT_CSV },
}
