// The committee's "Round 1" card on a finale team page: the Before state for judges who did not judge Round 1.
// Shows only an image and one line. Hidden when both are empty.
import type { Round1Card } from './domain/types'

export function Round1CardView({ card }: { card?: Round1Card }) {
  if (!card || (!card.image && !card.line)) return null
  return (
    <section className="card fin-r1card" aria-label="Round 1">
      <h2>Round 1</h2>
      {card.image && <img src={card.image} alt="The team's app in Round 1" loading="lazy" referrerPolicy="no-referrer" />}
      {card.line && <p>{card.line}</p>}
    </section>
  )
}
