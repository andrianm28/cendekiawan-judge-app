// Default steps of the judge's guided tour. Seed data: the operator edits them in Settings -> Guided tour.
// A body is plain text in the same format as the home guide (one paragraph per line, "- " for a bullet).
// `target` names the screen part to highlight when it is on screen (a data-tour value); '' = no highlight.

export interface TourStep { title: string; body: string; target: string }
export interface TourConfig { enabled: boolean; steps: TourStep[] }

export const DEFAULT_TOUR: TourConfig = {
  enabled: true,
  steps: [
    {
      title: 'Welcome',
      target: '',
      body: [
        'This tour shows the whole judging job, from login to submit. It takes about two minutes.',
        'Use Next and Back, or the arrow keys. Press Esc to stop. You can replay it any time from the ? button.',
      ].join('\n'),
    },
    {
      title: 'Log in with your PIN',
      target: 'pin',
      body: [
        'The organiser sends you a link and your own PIN. Tap the number pad, then Log in.',
        'The app does not ask for your name: the PIN tells it who you are. Do not share your PIN.',
        'Your login stays on this phone until you tap Log out.',
      ].join('\n'),
    },
    {
      title: 'Your home screen',
      target: 'guide',
      body: [
        'The guide here is short. Open a section for how to score, how saving works, and what to do if something fails.',
        'You can hide it once you know it.',
      ].join('\n'),
    },
    {
      title: 'Your scoring status',
      target: 'status',
      body: [
        'This board counts your teams: Assigned, Submitted, Draft and Not started.',
        'Only Submitted scores count. A draft does not.',
      ].join('\n'),
    },
    {
      title: 'The countdown',
      target: 'countdown',
      body: [
        'The countdown shows how long is left to finish scoring. The deadline time is in Malaysia time (MYT).',
        'When it reaches zero it says Judging closed. The organiser may lock scoring then, so finish early.',
      ].join('\n'),
    },
    {
      title: 'Your team list',
      target: 'queue',
      body: [
        'Each row is one team: app name, team name, category and a status tag (To do, Draft, Submitted).',
        'Use the category buttons to filter. Tap a row to open that team.',
      ].join('\n'),
    },
    {
      title: 'Open a team',
      target: 'team',
      body: [
        'The team page has the deck, the demo video, the app link and the criteria.',
        'Use ‹ Queue at the top left to go back to your list.',
      ].join('\n'),
    },
    {
      title: 'Read the deck and watch the video',
      target: 'viewer',
      body: [
        '- Tap View deck here to read the PDF inside the app. Use the page buttons to move.',
        '- Tap Watch video here to play the demo video (5 minutes at most).',
        '- If a file stays blank, tap Open in new tab.',
      ].join('\n'),
    },
    {
      title: 'Try the participant App',
      target: 'app',
      body: [
        'Tap App to open the team\'s real app in a new tab. It is public and needs no login.',
        'Try the main task without help, then come back to this tab. If there is no App button, the team gave no link.',
      ].join('\n'),
    },
    {
      title: 'Scoring guide for each criterion',
      target: 'criteria',
      body: [
        'Next to each criterion is an (i) button. It opens a guide: what the criterion asks, what levels 1 to 4 look like, how to find the evidence, and what a 4 needs.',
        'The guide has buttons that open the deck, video or app for that criterion.',
      ].join('\n'),
    },
    {
      title: 'Score the 8 criteria',
      target: 'criteria',
      body: [
        'Give each criterion a level from 1 Poor to 4 Excellent. Choose the highest level whose whole description is met.',
        'If only part of a level is met, give the level below. Give a 1 or a 4 only when you can point to what earns it.',
        'The score at the top right moves as you tap. You do no maths.',
      ].join('\n'),
    },
    {
      title: 'Save and submit',
      target: 'submit',
      body: [
        'Every tap is saved on your phone first. There is no Save button.',
        'When all 8 criteria have a level, the Submit score button turns on. Press it. Only submitted scores count.',
      ].join('\n'),
    },
    {
      title: 'Feedback for the team (optional)',
      target: 'feedback',
      body: [
        'Under the criteria there is an optional box for feedback about the team. Only the organisers read it. Other judges never see it.',
        'It does not change your score. It is saved and submitted with the sheet.',
      ].join('\n'),
    },
    {
      title: 'Tell us about the app',
      target: 'feedback-btn',
      body: [
        'Found a bug, a confusing screen or have an idea? Tap the feedback button at the top of any screen.',
        'Pick a category and write a few words. The screen you are on is filled in for you. It works offline too.',
      ].join('\n'),
    },
    {
      title: 'Offline and sync',
      target: 'sync',
      body: [
        'The small status shows Synced, Saving, or Offline.',
        '- Offline: keep scoring. The app sends your scores when the internet is back.',
        '- Before you close the app, wait until it says Synced.',
        '- Use one phone and one browser.',
      ].join('\n'),
    },
    {
      title: 'Change a score',
      target: '',
      body: [
        'Before the deadline and before the round is locked, open the team, tap a new level, then press Submit score again.',
        'If you forget to submit again, the sheet stays a draft and does not count. After the lock, ask the operator.',
      ].join('\n'),
    },
    {
      title: 'You are ready',
      target: 'help',
      body: [
        'Finish all your teams before the deadline. If a team is missing, a link fails, or you know a team, tell the operator.',
        'Tap the ? button on any screen to replay this tour.',
      ].join('\n'),
    },
  ],
}
