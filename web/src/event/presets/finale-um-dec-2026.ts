// Preset "Finale UM Dec 2026": the Grand Finale (Fri 18 Dec 2026) run on the UM version of the app. Same as the UM
// event except: the Round 1 Top 10 as the teams (one category), 4 judges, and the 8 finale criteria A1-C2
// (points = finale weights, v3 level texts). Everything else (awards, texts, timing) comes from the Grand Finale
// Dec 2026 preset (overall Top 3 + People's Choice); the pitch is 6 minutes. No PINs here: they live on the server.

import { FINALE_CRITERIA } from '../../finale/domain/rubric'
import { FINALE_GUIDES } from './finale-guides'
import { GRAND_FINALE_DEC_2026 } from './grand-finale-dec-2026'
import type { ConfigJudge, EventConfig, Team } from '../types'

const TEAMS: Team[] = [
  {
    "id": "f1",
    "order": 1,
    "category": "finale",
    "university": "UTS",
    "universityFull": "",
    "teamName": "UTS-UwU-Cialloo",
    "appName": "Civic Zero",
    "appUrl": "https://d1ppxnnb9htzf9.cloudfront.net/",
    "deckUrl": "https://drive.google.com/open?id=1HJBKMo3-9DHwYFZg9zE5otxyrqnAvHyy",
    "videoUrl": "https://drive.google.com/open?id=1K7gtNW7_3XuzXu3oJ5pZ-hO7yXJUh2fs"
  },
  {
    "id": "f2",
    "order": 2,
    "category": "finale",
    "university": "Sunway University",
    "universityFull": "",
    "teamName": "Sunway-University-Team-6",
    "appName": "HUSH",
    "appUrl": "https://d4d35pj1d2252.cloudfront.net/v2-map.html",
    "deckUrl": "https://drive.google.com/open?id=1e0D3dckLM3fZ4Wi-hA993_UNGhPdPJkV",
    "videoUrl": "https://drive.google.com/open?id=1zjP7HJLFTAG4yW1YaNEMuUZUhJCt8um8"
  },
  {
    "id": "f3",
    "order": 3,
    "category": "finale",
    "university": "UTAR",
    "universityFull": "",
    "teamName": "UTAR-777",
    "appName": "PraKlinik",
    "appUrl": "https://praklinik.tim1152.site/",
    "deckUrl": "https://drive.google.com/open?id=1FQeauII9QB3OWrsZ9h2gTQ8UswkuTlwG",
    "videoUrl": "https://drive.google.com/open?id=1gp8TQwdDqIrG-2jkOu_mQerFW_1EShg2"
  },
  {
    "id": "f4",
    "order": 4,
    "category": "finale",
    "university": "UTS",
    "universityFull": "",
    "teamName": "UTS-Innovibe",
    "appName": "Jam Ubat",
    "appUrl": "https://d1zyqmmsa9kfhx.cloudfront.net",
    "deckUrl": "https://drive.google.com/open?id=1m3ASAx_ERUNigSDx0TZSUNcyjdp3Og8o",
    "videoUrl": "https://drive.google.com/open?id=10y3eshhGEHkFhYyRopyCi7pFuBxyyKDX"
  },
  {
    "id": "f5",
    "order": 5,
    "category": "finale",
    "university": "UTAR",
    "universityFull": "",
    "teamName": "UTAR-MAVBESA",
    "appName": "LogiWise",
    "appUrl": "https://dwq7sfd64fy2i.cloudfront.net/",
    "deckUrl": "https://drive.google.com/open?id=13_FbewGGqVQTMjMzf8KmT7CPrnfUM9YC",
    "videoUrl": "https://drive.google.com/open?id=1iw948BP01sSZS5HX9sF0Tj_4S62RAbby"
  },
  {
    "id": "f6",
    "order": 6,
    "category": "finale",
    "university": "IIUM",
    "universityFull": "",
    "teamName": "IIUM-Z",
    "appName": "Cleanup Crew Matcher",
    "appUrl": "https://d11c2ml553pu64.cloudfront.net",
    "deckUrl": "https://drive.google.com/open?id=1N9y8HOtUJYNNYRhYXE6O-95PJUv1118f",
    "videoUrl": "https://drive.google.com/open?id=1gqgnGOybGIU-KlAFqexfYUYni9cCf-jl"
  },
  {
    "id": "f7",
    "order": 7,
    "category": "finale",
    "university": "UNIMAS",
    "universityFull": "",
    "teamName": "UNIMAS-She",
    "appName": "ThinkFirst",
    "appUrl": "https://d1dpg39tlb7ks8.cloudfront.net/",
    "deckUrl": "https://drive.google.com/open?id=1bvCcBi3A0ID3o5OaU17-SeccsxmYO7VU",
    "videoUrl": "https://drive.google.com/open?id=16H19LGncKCHuFTpR0dfOmia8bhLTC5Ow"
  },
  {
    "id": "f8",
    "order": 8,
    "category": "finale",
    "university": "UTHM",
    "universityFull": "",
    "teamName": "UTHM-Spark-Surge",
    "appName": "HAK AKU",
    "appUrl": "https://d19uik703m3ers.cloudfront.net/",
    "deckUrl": "https://drive.google.com/open?id=1e31d4RLEHzZ2xD64j9OW5iOQHw3FEEbx",
    "videoUrl": "https://drive.google.com/open?id=1hOuG_819v3Hng_4NJrZrhZPWqRqmSCUz"
  },
  {
    "id": "f9",
    "order": 9,
    "category": "finale",
    "university": "Sunway University",
    "universityFull": "",
    "teamName": "Sunway-University-Jackson-5",
    "appName": "Govvy",
    "appUrl": "https://d3b0vix8fuzkad.cloudfront.net",
    "deckUrl": "https://drive.google.com/open?id=1wfFCfRgaQeDhSs8S7PBSYRxHOlozMCkQ",
    "videoUrl": "https://drive.google.com/open?id=1jBE3yJpkmM1kpSejEOZYseKSA5HqneRp"
  },
  {
    "id": "f10",
    "order": 10,
    "category": "finale",
    "university": "Swinburne Sarawak",
    "universityFull": "",
    "teamName": "Swinburne-Sarawak-AI-RIZZ",
    "appName": "SolarFix",
    "appUrl": "https://d2goi3b8ejbbxq.cloudfront.net/#report",
    "deckUrl": "https://drive.google.com/open?id=1keUThdD_wNRHoJwrTnA-0CxqbHDvfAJd",
    "videoUrl": "https://drive.google.com/open?id=1MLyRu64LYy0BR_jVGrcgkt-MRWKDOPeY"
  }
]

// Round 1 Top 10 (ranks 1-10). Civic Zero (f1): its app link is dead; replace it in Settings when the team sends a new one.
// Judges: ids as in finale/load/judges.json. John's surname is not known yet. PINs are never part of the configuration.
const JUDGES: ConfigJudge[] = [
  {
    "id": "josh-lee",
    "name": "Josh Lee",
    "title": "Account Director, AWS",
    "category": "",
    "absent": false
  },
  {
    "id": "john-gdex",
    "name": "John",
    "title": "GDEX",
    "category": "",
    "absent": false
  },
  {
    "id": "gilang",
    "name": "Ahmad Gilang I.R.",
    "title": "Elite Academy",
    "category": "",
    "absent": false
  },
  {
    "id": "ruslan-wagiman",
    "name": "Mohd Ruslan Wagiman",
    "title": "Managing Director, IlokenElitery",
    "category": "",
    "absent": false
  }
]

export const FINALE_UM_DEC_2026: EventConfig = {
  ...structuredClone(GRAND_FINALE_DEC_2026),
  categories: [{ id: 'finale', name: 'Grand Finale', image: '' }],
  teams: structuredClone(TEAMS),
  judges: structuredClone(JUDGES),
  pitch: { ...GRAND_FINALE_DEC_2026.pitch, seconds: 360 },
  rubric: {
    ...structuredClone(GRAND_FINALE_DEC_2026.rubric),
    criteria: FINALE_CRITERIA.map((c) => ({
      key: c.key, name: c.name, segment: c.segment, segmentTime: '', question: c.question, subtotal: '', points: c.weight,
      levels: { ...c.levels } as Record<'1' | '2' | '3' | '4', string>,
      ...(FINALE_GUIDES[c.key] ? { stageGuide: { ...FINALE_GUIDES[c.key] } } : {}),
    })),
    tieHelpKeys: ['a1', 'b1'],
    // Level 1 reads "Weak" (deck and participant docs); the shared Round 1 / UM preset keeps "Poor".
    levelNames: ['Weak', 'Fair', 'Good', 'Excellent'],
  },
  // The footer button reads as an action. Round 1 and UM October keep the default texts.
  texts: { ...GRAND_FINALE_DEC_2026.texts, submitScore: 'Submit scores', scoreAll: 'Score all {n} criteria to submit ({done}/{n})' },
}
