// "Round 1 materials" on a finale team page: the team's Round 1 deck, video and app, each opened in a new tab.
// Only https links are shown; a button with no link is hidden; the block is hidden when none is left. No score, rank or feedback here.
import type { Finalist } from './domain/types'

const BUTTONS = [['deckUrl', 'Deck'], ['videoUrl', 'Video'], ['appUrl', 'App']] as const
const isHttps = (u?: string): u is string => !!u && /^https:\/\/\S+$/.test(u)

export function Round1LinksView({ team }: { team: Pick<Finalist, 'deckUrl' | 'videoUrl' | 'appUrl'> }) {
  const shown = BUTTONS.filter(([k]) => isHttps(team[k]))
  if (!shown.length) return null
  return (
    <section className="card fin-r1links" aria-label="Round 1 materials">
      <h2>Round 1 materials</h2>
      <div className="fin-r1links-row">
        {shown.map(([k, label]) => (
          <a key={k} className="button secondary fin-r1link" href={team[k]} target="_blank" rel="noopener noreferrer">{label}</a>
        ))}
      </div>
    </section>
  )
}
