import { useState } from 'react'
import { categoryOf, teamOf, text } from '../event/config'
import { useEvent } from '../event/context'
import { fmt } from '../event/texts'
import type { TieSummary } from '../domain/ties'
import { Header } from './Header'

/** The judge who owns a category picks the winner when the top finals are equal. */
export function TiePick({ tie, onPick, onBack }: {
  tie: TieSummary
  onPick: (teamId: string) => Promise<void>
  onBack: () => void
}) {
  const [choice, setChoice] = useState<string | null>(tie.pick)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const ev = useEvent()
  const t = (k: string, v?: Record<string, string | number>) => fmt(text(ev, k), v)
  const cat = categoryOf(ev, tie.category)
  const help = ev.rubric.tieHelpKeys.map((k) => ev.rubric.criteria.find((c) => c.key === k)!).filter(Boolean)
  return (
    <div className="screen">
      <Header>
        <button className="link" onClick={onBack}>{t('backToTeams')}</button>
        <div className="bar-title"><strong>{t('tieTitle', { category: cat?.name ?? tie.category })}</strong><span className="sub">{t('tieSub')}</span></div>
      </Header>
      <p className="banner">{t('tieExplain', { help: help.map((c) => c.name).join(' and ') || 'No criteria' })}</p>
      {error && <p className="banner">{error}</p>}
      <ul className="teams">
        {tie.tied.map((x) => {
          const team = teamOf(ev, x.teamId)
          if (!team) return null
          return (
            <li key={x.teamId}>
              <button className={choice === x.teamId ? 'team picked' : 'team'} onClick={() => setChoice(x.teamId)} aria-pressed={choice === x.teamId}>
                <span className="order">{team.order}</span>
                <span className="team-name">
                  <strong>{team.appName}</strong>
                  <span className="muted small">{[team.university, ...help.map((c) => `${c.name} ${x.help[c.key]}`)].join(' · ')}</span>
                </span>
                <span className="score">{x.final}</span>
              </button>
            </li>
          )
        })}
      </ul>
      <footer className="actions">
        <button className="primary" disabled={!choice || busy || choice === tie.pick} onClick={() => {
          setBusy(true)
          setError('')
          onPick(choice!).then(onBack, (e) => setError(e instanceof Error ? e.message : String(e))).finally(() => setBusy(false))
        }}>
          {tie.pick && choice === tie.pick ? t('tieWinnerChosen') : choice ? t('tieChooseTeam', { team: teamOf(ev, choice)?.appName ?? choice }) : t('tieTapWinner')}
        </button>
      </footer>
    </div>
  )
}
