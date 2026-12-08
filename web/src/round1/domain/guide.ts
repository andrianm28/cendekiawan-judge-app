// Default text of the judge's in-app usage guide (a short version of guides/judge-guide-en.md).
// It is seed data: the operator edits it in Settings -> Judge home, and "Reset to defaults" returns here.
// A body is plain text: one paragraph per line; a line starting with "- " is a bullet.

export interface GuideSection { title: string; body: string }
// English only. The Record shape is kept so a stored configuration with a legacy `id` list still loads (the list is ignored).
export type GuideLang = 'en'
export const GUIDE_LANGS: readonly GuideLang[] = ['en']

export const DEFAULT_GUIDE: Record<GuideLang, GuideSection[]> = {
  en: [
    {
      title: 'What you do',
      body: [
        '- Open a team from My queue.',
        '- Read the deck and watch the demo video here in the app. Try the app link too.',
        '- Give each criterion a level from 1 to 4. Tap the (i) button next to a criterion for a scoring guide.',
        '- Press Submit score. Repeat for every team.',
        'Only submitted scores count. A draft does not count.',
      ].join('\n'),
    },
    {
      title: 'How to score',
      body: [
        'Give the highest level whose whole description is met. If only part of a level is met, give the level below.',
        'Give a 1 or a 4 only when you can point to what earns it. A 4 needs evidence: a number, a real story, or what users said.',
        'Score each criterion on its own. Judge the idea and the proof, not the accent or the video quality.',
      ].join('\n'),
    },
    {
      title: 'Saving and offline',
      body: [
        'Every tap is saved on your phone first, then sent to the server. There is no Save button.',
        '- Offline: keep scoring. The app sends your scores when the internet is back.',
        '- Before you close the app, wait until it says Synced.',
        '- Use one phone and one browser. Do not clear browser data while changes are waiting.',
      ].join('\n'),
    },
    {
      title: 'Feedback',
      body: [
        '- Under the criteria: an optional box for feedback about the team. It does not change your score. Only the organisers read it.',
        '- Bug, confusing screen or idea about this app? Tap the feedback button at the top of any screen. It also works offline.',
      ].join('\n'),
    },
    {
      title: 'Change a score',
      body: [
        'Before the round is locked: open the team, tap a new level, then press Submit score again.',
        'If you forget to submit again, the sheet stays a draft and does not count.',
        'After the lock, ask the operator.',
      ].join('\n'),
    },
    {
      title: 'If something fails',
      body: [
        '- A deck or video does not show here: use the Open in new tab button. If that fails too, write it in the Note and tell the operator.',
        '- Cannot reach the server: check your internet, or try mobile data.',
        '- A team is missing from your list: reload, then tell the operator.',
        '- Absent, or you know a team (family, friend, coach, rival): tell the operator before you score it.',
      ].join('\n'),
    },
    {
      title: 'Fairness rules',
      body: [
        '- Do not talk to teams about their entry.',
        '- Score alone. Do not share or ask for scores.',
        '- Do not share your PIN.',
        '- Keep decks, videos, scores and results private until they are announced.',
        '- Use only the deck, the video and the app. Do not search for the team.',
      ].join('\n'),
    },
  ],
}
