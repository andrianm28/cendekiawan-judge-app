import type { ReactNode } from 'react'
import { categoryOf, text } from '../event/config'
import { useEvent } from '../event/context'
import { finalScore, isComplete } from '../event/rubric'
import { fmt } from '../event/texts'
import type { Team } from '../event/types'
import type { Judge } from '../judges'
import type { ScoreRecord } from '../storage/scoreStore'
import { Header } from './Header'
import { JudgeBadge } from './JudgeBadge'
import { getStore } from './useScores'

interface Props {
  judge: Judge
  /** Every team, in the running order. */
  teams: Team[]
  records: ScoreRecord[]
  onOpen: (team: Team) => void
  onLogout: () => void
  /** Team on stage now, set by the operator. */
  current?: string | null
  /** Sync chip shown next to the judge's name when the app talks to the server. */
  status?: ReactNode
  /** Shown above the list, e.g. waiting for the next team or a tie to break. */
  notice?: ReactNode
}

export function TeamList({ judge, teams, records, onOpen, onLogout, current, status, notice }: Props) {
  const ev = useEvent()
  const t = (k: string, v?: Record<string, string | number>) => fmt(text(ev, k), v)
  const own = categoryOf(ev, judge.category ?? '')
  const done = teams.filter((t) => records.some((r) => r.teamId === t.id && r.judgeId === judge.id && r.status === 'submitted')).length
  return (
    <div className="screen">
      <Header
        hero={
          <div className="kv" style={own?.image ? { backgroundImage: `url(${own.image})` } : undefined}>
            {own && <span className="kv-group">{t('yourCategory', { category: own.name })}</span>}
            <span className="kv-title">{t('allTeams', { n: teams.length })}</span>
          </div>
        }
      >
        <div className="bar-title">
          <strong>{judge.name}</strong>
          <span className="sub">{t('teamsSubmitted', { done, total: teams.length, minutes: Math.round(ev.pitch.seconds / 6) / 10 })}</span>
        </div>
        {status}
        <button className="link" onClick={async () => {
          // Read the tablet's store, not the screen's copy: a sync marks records sent without re-rendering.
          const unsent = (await (await getStore()).listForJudge(judge.id)).filter((r) => !r.synced).length
          if (!unsent || window.confirm(`${unsent} ${unsent === 1 ? 'score has' : 'scores have'} not reached the server yet. If you log out now ${unsent === 1 ? 'it stays' : 'they stay'} on this tablet until you log in here again. Log out anyway?`)) onLogout()
        }}>{t('logout')}</button>
      </Header>
      <JudgeBadge judge={judge} />
      {notice}
      <ul className="teams">
        {teams.map((team, i) => {
          const r = records.find((x) => x.teamId === team.id && x.judgeId === judge.id)
          const state = !r ? 'not-started' : r.status === 'submitted' ? 'submitted' : 'draft'
          const status = t(state === 'not-started' ? 'notStarted' : state)
          const live = team.id === current
          return (
            <li key={team.id}>
              <button className={live ? 'team live' : 'team'} onClick={() => onOpen(team)}>
                {/* Position in the running order, the same number the operator sees. */}
                <span className="order">{i + 1}</span>
                <span className="team-name">
                  <strong>{team.appName}</strong>
                  <span className="muted">
                    {live && <span className="on-stage">● {t('onStage')}</span>}
                    {categoryOf(ev, team.category)?.name ?? team.category} · {team.university}
                  </span>
                </span>
                <span className={`pill ${state}`}>{status}</span>
                <span className="score">{r && isComplete(ev, r.sheet) ? finalScore(ev, r.sheet) : ''}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

