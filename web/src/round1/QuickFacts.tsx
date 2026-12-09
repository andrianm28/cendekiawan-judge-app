// "Quick facts" card on a judge's team page: neutral, checkable facts the organisers entered (entry.facts).
import { useCfg } from './config'
import type { Entry } from './types'

export function QuickFacts({ entry }: { entry: Entry }) {
  const { c } = useCfg()
  if (!c.quickFacts.enabled || !entry.facts?.length) return null
  return (
    <details className="card r1-facts" open data-testid="quick-facts">
      <summary>{c.quickFacts.title}</summary>
      <dl>
        {entry.facts.map((f, i) => (<div key={i}><dt>{f.label}</dt><dd>{f.value}</dd></div>))}
      </dl>
    </details>
  )
}
