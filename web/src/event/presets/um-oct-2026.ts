// Preset "UM Oct 2026": the Grand Final of 20 October 2026 at Universiti Malaya (20 teams, 5 judges,
// 5 categories x 4 teams, 5-minute pitch). Kept only as a selectable seed and as test fixture data;
// no runtime code reads these values except through the stored configuration.

import { DEFAULT_LIMITS, DEFAULT_TIMING, DEFAULT_CSV, DEFAULT_TEXT_VALUES } from './common'
import type { EventConfig } from '../types'

const categories: EventConfig['categories'] = [
  {
    "id": "education",
    "name": "Smart Education",
    "image": "/brand/kv-education.jpg"
  },
  {
    "id": "health",
    "name": "Digital Health",
    "image": "/brand/kv-health.jpg"
  },
  {
    "id": "environment",
    "name": "Sustainable Environment & Climate",
    "image": "/brand/kv-environment.jpg"
  },
  {
    "id": "finance",
    "name": "Financial Inclusion & SME Empowerment",
    "image": "/brand/kv-finance.jpg"
  },
  {
    "id": "govtech",
    "name": "GovTech & Social Impact",
    "image": "/brand/kv-govtech.jpg"
  }
]

const teams: EventConfig['teams'] = [
  {
    "id": "t01",
    "order": 1,
    "category": "education",
    "university": "MMU",
    "universityFull": "Multimedia University",
    "teamName": "Virtual Science Lab Assistant",
    "appName": "Virtual Science Lab Assistant",
    "appUrl": "https://d2g644ovl6nvjj.cloudfront.net/welcome.html",
    "deckUrl": "",
    "videoUrl": ""
  },
  {
    "id": "t02",
    "order": 2,
    "category": "education",
    "university": "Nilai",
    "universityFull": "Nilai University",
    "teamName": "Learning Steps for Autistic Kids",
    "appName": "Learning Steps for Autistic Kids",
    "appUrl": "https://d36fqgpgmtueiw.cloudfront.net/",
    "deckUrl": "",
    "videoUrl": ""
  },
  {
    "id": "t03",
    "order": 3,
    "category": "education",
    "university": "APU",
    "universityFull": "Asia Pacific University",
    "teamName": "EC 1+1",
    "appName": "LangHub",
    "appUrl": "https://main.d26f4vdein3639.amplifyapp.com/",
    "deckUrl": "",
    "videoUrl": ""
  },
  {
    "id": "t04",
    "order": 4,
    "category": "education",
    "university": "UM",
    "universityFull": "Universiti Malaya",
    "teamName": "ByteCloud",
    "appName": "StudySnap",
    "appUrl": "https://myrayunus.github.io/StudySnap/",
    "deckUrl": "",
    "videoUrl": ""
  },
  {
    "id": "t05",
    "order": 5,
    "category": "health",
    "university": "APU",
    "universityFull": "Asia Pacific University",
    "teamName": "Mediguard",
    "appName": "MediGuard",
    "appUrl": "https://d1bgbvuupgcwqf.cloudfront.net/",
    "deckUrl": "",
    "videoUrl": ""
  },
  {
    "id": "t06",
    "order": 6,
    "category": "health",
    "university": "MMU",
    "universityFull": "Multimedia University",
    "teamName": "Diabetes Control AI Expert",
    "appName": "Diabetes Control AI Expert",
    "appUrl": "https://d3g8knvf98dqba.cloudfront.net/index.html",
    "deckUrl": "",
    "videoUrl": ""
  },
  {
    "id": "t07",
    "order": 7,
    "category": "health",
    "university": "UM",
    "universityFull": "Universiti Malaya",
    "teamName": "UM IS ONE",
    "appName": "SmartMed Cycle",
    "appUrl": "https://d250i0gcy6fvmo.cloudfront.net/",
    "deckUrl": "",
    "videoUrl": ""
  },
  {
    "id": "t08",
    "order": 8,
    "category": "health",
    "university": "Nilai",
    "universityFull": "Nilai University",
    "teamName": "MindSparks",
    "appName": "UbatJelas",
    "appUrl": "https://d1utnzv9i3qham.cloudfront.net/",
    "deckUrl": "",
    "videoUrl": ""
  },
  {
    "id": "t09",
    "order": 9,
    "category": "environment",
    "university": "UM",
    "universityFull": "Universiti Malaya",
    "teamName": "Wo Dou Bu Zhi Dao",
    "appName": "EcoLens",
    "appUrl": "https://d2u4k6rtsz1kn9.cloudfront.net/",
    "deckUrl": "",
    "videoUrl": ""
  },
  {
    "id": "t10",
    "order": 10,
    "category": "environment",
    "university": "Nilai",
    "universityFull": "Nilai University",
    "teamName": "Agroshield AI Diagnostic Tool",
    "appName": "AgroShield AI",
    "appUrl": "https://d1br6fvdh14z6c.cloudfront.net/",
    "deckUrl": "",
    "videoUrl": ""
  },
  {
    "id": "t11",
    "order": 11,
    "category": "environment",
    "university": "MMU",
    "universityFull": "Multimedia University",
    "teamName": "Smart Waste",
    "appName": "Smart Waste",
    "appUrl": "https://d3f173je1qvblr.cloudfront.net/",
    "deckUrl": "",
    "videoUrl": ""
  },
  {
    "id": "t12",
    "order": 12,
    "category": "environment",
    "university": "APU",
    "universityFull": "Asia Pacific University",
    "teamName": "Whoopie",
    "appName": "See You CO2",
    "appUrl": "https://d3q99mmcfta2ll.cloudfront.net/",
    "deckUrl": "",
    "videoUrl": ""
  },
  {
    "id": "t13",
    "order": 13,
    "category": "finance",
    "university": "Nilai",
    "universityFull": "Nilai University",
    "teamName": "FinBot",
    "appName": "AI Personal Finance Advisor",
    "appUrl": "https://d2pokujznmgw1q.cloudfront.net/",
    "deckUrl": "",
    "videoUrl": ""
  },
  {
    "id": "t14",
    "order": 14,
    "category": "finance",
    "university": "UM",
    "universityFull": "Universiti Malaya",
    "teamName": "BuNengShuDeLiYou",
    "appName": "SME DEALGUARD MY",
    "appUrl": "https://deal-guard-ochre.vercel.app/",
    "deckUrl": "",
    "videoUrl": ""
  },
  {
    "id": "t15",
    "order": 15,
    "category": "finance",
    "university": "APU",
    "universityFull": "Asia Pacific University",
    "teamName": "Internelligence",
    "appName": "SMEwise",
    "appUrl": "https://df9kx3mn95m8a.cloudfront.net/",
    "deckUrl": "",
    "videoUrl": ""
  },
  {
    "id": "t16",
    "order": 16,
    "category": "finance",
    "university": "MMU",
    "universityFull": "Multimedia University",
    "teamName": "Malaysia Business Launchpad",
    "appName": "Malaysia Business Launchpad",
    "appUrl": "https://futuresight.my",
    "deckUrl": "",
    "videoUrl": ""
  },
  {
    "id": "t17",
    "order": 17,
    "category": "govtech",
    "university": "Nilai",
    "universityFull": "Nilai University",
    "teamName": "Food And Stay Hub",
    "appName": "Food And Stay Hub",
    "appUrl": "",
    "deckUrl": "",
    "videoUrl": ""
  },
  {
    "id": "t18",
    "order": 18,
    "category": "govtech",
    "university": "APU",
    "universityFull": "Asia Pacific University",
    "teamName": "Viltrum",
    "appName": "City Mind MY",
    "appUrl": "https://jpj-traffic-advisor.vercel.app",
    "deckUrl": "",
    "videoUrl": ""
  },
  {
    "id": "t19",
    "order": 19,
    "category": "govtech",
    "university": "UM",
    "universityFull": "Universiti Malaya",
    "teamName": "Teh Tarik Overflow",
    "appName": "OpsJejak",
    "appUrl": "https://opsjejak.dx7fxqronvpae.amplifyapp.com/",
    "deckUrl": "",
    "videoUrl": ""
  },
  {
    "id": "t20",
    "order": 20,
    "category": "govtech",
    "university": "MMU",
    "universityFull": "Multimedia University",
    "teamName": "Dewan AI",
    "appName": "Dewan AI",
    "appUrl": "https://app.dewanai.my",
    "deckUrl": "",
    "videoUrl": ""
  }
]

const judges: EventConfig['judges'] = [
  {
    "id": "g1",
    "name": "Mr. Mohamad Afiif Mohd Kameel",
    "title": "AWS",
    "category": "education",
    "absent": false
  },
  {
    "id": "g2",
    "name": "Mr. Kresna Adiprawira",
    "title": "President Director, Elitery",
    "category": "health",
    "absent": false
  },
  {
    "id": "g3",
    "name": "Mr. Haikal Rashidi",
    "title": "AWS",
    "category": "environment",
    "absent": false
  },
  {
    "id": "g4",
    "name": "Mr. Aizek Zulkifli",
    "title": "AWS",
    "category": "finance",
    "absent": false
  },
  {
    "id": "g5",
    "name": "Mr. Mohd Ruslan Wagiman",
    "title": "IlokenElitery",
    "category": "govtech",
    "absent": false
  }
]

const criteria: EventConfig['rubric']['criteria'] = [
  {
    "key": "d1",
    "subtotal": "C1",
    "name": "Real problem",
    "segment": "Problem",
    "segmentTime": "0:00–0:45",
    "question": "Is it a real problem for real people?",
    "points": 20,
    "levels": {
      "1": "No problem stated, only the app",
      "2": "A problem, but vague: unclear what it is or who has it",
      "3": "Clear problem and clear users",
      "4": "Clear problem and users, backed by evidence: a number, a real story, or what users said"
    }
  },
  {
    "key": "d3",
    "subtotal": "C1",
    "name": "Fresh idea",
    "segment": "Solution",
    "segmentTime": "0:45–1:30",
    "question": "Does it really need AI, and is it different from what people use today?",
    "points": 20,
    "levels": {
      "1": "A generic chatbot or sample app; nothing specific to their user",
      "2": "A common idea, done fine, but unclear why it needs AI",
      "3": "Clear why AI is needed for this user's problem (not just a form or a search)",
      "4": "Clearly needs AI, and they say what people use today and what their app does that it cannot"
    }
  },
  {
    "key": "d2",
    "subtotal": "C1",
    "name": "Built on AWS",
    "segment": "Solution",
    "segmentTime": "0:45–1:30",
    "question": "How well does the app use AWS, with Amazon Bedrock at its core?",
    "points": 25,
    "levels": {
      "1": "Amazon Bedrock not shown or explained",
      "2": "Names AWS services, but unclear what each does",
      "3": "Clear what Amazon Bedrock does in the app and how any other AWS services connect to it",
      "4": "Clear how Amazon Bedrock and AWS fit, and they explain why this Bedrock model or how they keep its answers safe and correct"
    }
  },
  {
    "key": "v2",
    "subtotal": "C2",
    "name": "Easy to use",
    "segment": "Demo video",
    "segmentTime": "1:30–3:30",
    "question": "Could its intended user use it without help?",
    "points": 25,
    "levels": {
      "1": "Could not tell how to use it",
      "2": "Hard to follow; without the team talking I could not tell what to do on screen",
      "3": "Easy to follow; each step is clear on screen",
      "4": "Clear at a glance: few steps, nothing confusing"
    }
  },
  {
    "key": "v1",
    "subtotal": "C2",
    "name": "Clear impact",
    "segment": "Real-world impact",
    "segmentTime": "3:30–4:15",
    "question": "Did they explain how it helps real people?",
    "points": 35,
    "levels": {
      "1": "Only features, no real situation",
      "2": "Mentioned a use, but vague",
      "3": "Described a specific user's situation (a persona is fine) and how the app helps them",
      "4": "A specific user's situation, plus how much it helps as a number (an estimate is fine: people helped, time or money saved)"
    }
  },
  {
    "key": "d4",
    "subtotal": "C1",
    "name": "Usable in real life",
    "segment": "Real-world impact",
    "segmentTime": "3:30–4:15",
    "question": "Could a real organisation or community start using it?",
    "points": 20,
    "levels": {
      "1": "Only a classroom demo; no real setting in mind",
      "2": "Useful, but key parts are missing or only planned",
      "3": "The main task works end to end in the video, and they say who would use it first (an organisation or community)",
      "4": "Works end to end, and they name a real organisation that could pilot it (no agreement needed) and why it fits them"
    }
  },
  {
    "key": "v4",
    "subtotal": "C2",
    "name": "Can grow",
    "segment": "Real-world impact",
    "segmentTime": "3:30–4:15",
    "question": "Could it serve many more people?",
    "points": 20,
    "levels": {
      "1": "Not mentioned",
      "2": "Said it can grow, with no reason (e.g. only \"AWS scales\")",
      "3": "Named one of: who or where else could use it, how many users, or a rough cost",
      "4": "A clear plan to grow, covering at least two of: who or where else, how many users, rough cost per user"
    }
  },
  {
    "key": "d5",
    "subtotal": "C1",
    "name": "Clear pitch",
    "segment": "Closing",
    "segmentTime": "4:15–5:00",
    "question": "Was the pitch clear and easy to follow?",
    "points": 20,
    "levels": {
      "1": "Hard to follow",
      "2": "Could follow, but jumped around or was cut off at 5:00",
      "3": "Easy to follow from start to end, within 5 minutes (any order is fine)",
      "4": "Easy to follow, within 5 minutes, and memorable: I could repeat their main point"
    }
  }
]

export const UM_OCT_2026: EventConfig = {
  event: {
    name: 'Grand Finale of AWS CendekiAwan Bedrock AI Solution',
    title: 'Judging',
    subtitle: '',
    dateRange: 'Tuesday, 20 October 2026',
    venue: 'Universiti Malaya',
    timezone: 'MYT (UTC+8)',
    days: [{ id: 'day1', label: 'Grand Final', date: '2026-10-20', note: 'Showcase in five groups, then the judges\' deliberation 12.05–12.35' }],
  },
  brand: {
    logo: '/brand/cendekiawan-white.png',
    logoAlt: 'AWS CendekiAwan',
    printLogo: '/brand/cendekiawan.png',
    judgeBriefPdf: '/juri/judge-brief.pdf',
    judgeBriefVideo: '/juri/judge-video-brief.mp4',
    partnerLogos: [{ src: '/brand/aws-white.png', alt: 'AWS' }, { src: '/brand/elitery-white.png', alt: 'Elitery' }],
  },
  categories: structuredClone(categories),
  teams: structuredClone(teams),
  judges: structuredClone(judges),
  pitch: { seconds: 300, warnSeconds: 60, pausable: true },
  rubric: {
    levelNames: ['Poor', 'Fair', 'Good', 'Excellent'],
    criteria: structuredClone(criteria),
    noteMaxLen: 200,
    showWeights: true,
    tieHelpKeys: ['d1', 'd4'],
  },
  awards: {
    mode: 'category-winners',
    ranks: [
      { id: 'r1', name: 'Winner of AWS CendekiAwan' },
      { id: 'r2', name: 'Rank 2' },
      { id: 'r3', name: 'Rank 3' },
      { id: 'r4', name: 'Emerging Innovator' },
      { id: 'r5', name: 'Rising Innovator' },
    ],
    announce: 'last-first',
    manual: [],
  },
  deliberation: { windowText: '12.05–12.35', startTime: '12:05', endTime: '12:35', tieBreaks: true },
  texts: { ...DEFAULT_TEXT_VALUES },
  limits: { ...DEFAULT_LIMITS },
  timing: { ...DEFAULT_TIMING },
  csv: { ...DEFAULT_CSV },
}
