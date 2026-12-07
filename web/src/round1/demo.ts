// Demo data for local development and tests ONLY: api/scripts/dev.ts and web/src/round1/mockApi.ts.
// Nothing in the real app imports this module. Categories are the default configuration's.

import { DEFAULT_CONFIG } from './domain/defaults'
import type { Entry, Judge } from './domain/types'

const CATS = DEFAULT_CONFIG.categories.map((c) => c.id)
const UNIS = ['Universiti Malaya', 'Universiti Putra Malaysia', 'Universitas Indonesia', 'Sunway University']
const APPS = [
  'EduBuddy', 'MediScan', 'GreenLoop', 'PayWise', 'CivicDesk', 'LearnLens', 'ClinicQ', 'EcoTrace', 'BudgetBee', 'PermitPal',
  'TutorMate', 'CareLink', 'FarmSense', 'AidRoute', 'LegalLite', 'WasteWise', 'SkillBridge', 'HealthHub', 'CashCoach', 'TownTalk',
  'ReadRight', 'VitalWatch', 'SolarSage', 'LoanLens', 'FormFlow', 'MathMentor', 'DoseDesk', 'RiverWatch', 'FairFund', 'QueueQuick',
] // 30 teams: the committee's pick that Round 1 scores

export const DEMO_ENTRIES: Entry[] = APPS.map((appName, i) => ({
  id: `e${String(i + 1).padStart(2, '0')}`,
  teamName: `Team ${appName}`,
  appName,
  university: UNIS[i % UNIS.length],
  category: CATS[i % CATS.length],
  appUrl: `https://example.com/apps/${appName.toLowerCase()}`,
  deckUrl: `https://example.com/decks/${appName.toLowerCase()}.pdf`,
  videoUrl: `https://example.com/videos/${appName.toLowerCase()}`,
}))

export const DEMO_JUDGES: Judge[] = [
  { id: 'j1', name: 'Dr. Aisha Rahman', title: 'Head of AI', affiliation: 'AWS' },
  { id: 'j2', name: 'Budi Santoso', title: 'CTO', affiliation: 'Elitery' },
  { id: 'j3', name: 'Chen Wei Ling', title: 'Solutions Architect', affiliation: 'AWS' },
  { id: 'j4', name: 'Daniel Lim', title: 'Principal Engineer', affiliation: 'Elitery' },
  { id: 'j5', name: 'Eka Putri', title: 'Founder', affiliation: 'Elitery' },
  { id: 'j6', name: 'Farah Zain', title: 'Specialist SA', affiliation: 'AWS' },
  { id: 'j7', name: 'Gita Wirawan', title: 'Mentor', affiliation: 'Elitery' },
]

/** Demo PIN of judge j<n> is the digit n repeated: 111111 ... 777777. */
export const demoPin = (index: number): string => String(index + 1).repeat(6)
export const DEMO_ADMIN_PIN = '99999999'
