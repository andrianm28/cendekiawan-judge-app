import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { categoryOf, groupOf, text } from './event/config'
import { EventCtx, useEvent } from './event/context'
import { defaultConfig } from './event/presets'
import type { EventConfig, StoredConfig, Team } from './event/types'
import type { Judge } from './judges'
import { Api, API_URL, type Session } from './sync/api'
import { ConfirmJudge } from './ui/ConfirmJudge'
import { JudgeApp } from './ui/JudgeApp'
import { Leaderboard } from './ui/Leaderboard'
import { Login } from './ui/Login'
import { OperatorBoard } from './ui/OperatorBoard'
import { PrintSheets } from './ui/PrintSheets'
import { loadSession, saveSession } from './ui/session'
import { Results } from './ui/Results'
import { ScoreForm } from './ui/ScoreForm'
import { StageScreen } from './ui/StageScreen'
import { TeamList } from './ui/TeamList'
import { EventHero, Header } from './ui/Header'
import { useScores } from './ui/useScores'
import { CommitteeBoard } from './ui/CommitteeBoard'
import { PresenterPage } from './ui/PresenterPage'
import { TeamPage } from './vote/TeamPage'
import { VoteBoard } from './vote/VoteBoard'
import { VotePage } from './vote/VotePage'
import { VoteScreen } from './vote/VoteScreen'

type View = { kind: 'home' } | { kind: 'teams'; judge: Judge } | { kind: 'score'; judge: Judge; team: Team } | { kind: 'results' } | { kind: 'print' } | { kind: 'leaderboard' }

const Round1App = lazy(() => import('./round1/Round1App'))
const FinaleApp = lazy(() => import('./finale/FinaleApp'))
const finale = () => import.meta.env.VITE_MODE === 'finale' || new URLSearchParams(window.location.search).get('mode') === 'finale'
const round1 = () => import.meta.env.VITE_MODE === 'round1' || new URLSearchParams(window.location.search).get('mode') === 'round1'

export default function App() {
  if (finale()) return <Suspense fallback={null}><FinaleApp /></Suspense>
  if (round1()) return <Suspense fallback={null}><Round1App /></Suspense>
  return API_URL ? <OnlineEvent base={API_URL} /> : <LocalEvent />
}

const CACHE_KEY = 'event-config'

function LocalEvent() {
  const [value] = useState(() => ({ ev: localConfig(), version: 0, reload: () => undefined }))
  return <EventCtx.Provider value={value}><LocalApp /></EventCtx.Provider>
}

/** Local single-tablet mode: the configuration last loaded from a server on this device, else the seed preset. */
function localConfig(): EventConfig {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as StoredConfig | null
    if (c?.config) return { ...defaultConfig(), ...c.config, judges: defaultConfig().judges }
  } catch { /* fall back to the preset */ }
  return defaultConfig()
}

/**
 * Connected mode: the event configuration comes from GET /config, cached on the device so a tablet that
 * reloads offline keeps the same teams and rubric. Screens call reload() when /state reports a new version.
 */
function OnlineEvent({ base }: { base: string }) {
  const [stored, setStored] = useState<StoredConfig | null>(() => {
    try { return JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as StoredConfig | null } catch { return null }
  })
  const [tried, setTried] = useState(!!stored)
  const reload = useCallback(() => {
    new Api(base).config().then((c) => {
      setStored(c)
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(c)) } catch { /* storage full or blocked: keep it in memory */ }
    }).catch(() => undefined).finally(() => setTried(true))
  }, [base])
  useEffect(reload, [reload])
  const value = useMemo(() => ({ ev: { ...(stored?.config ?? defaultConfig()), judges: [] } as EventConfig, version: stored?.version ?? 0, reload }), [stored, reload])
  if (!tried) return null
  return <EventCtx.Provider value={value}><OnlineApp base={base} /></EventCtx.Provider>
}


/** Connected mode: PIN login, judges sync to the server, the operator gets the board. */
function OnlineApp({ base }: { base: string }) {
  const [session, setSession] = useState<Session | null>(loadSession)
  const timeout = useEvent().timing.requestTimeoutMs
  const api = useMemo(() => new Api(base, session?.token, timeout), [base, session?.token, timeout])
  const login = (s: Session | null) => {
    saveSession(s)
    setSession(s)
  }
  const logout = () => login(null)
  // The stage screen is public: the venue's LED operator opens the link, no PIN.
  if (new URLSearchParams(window.location.search).get('screen') === 'stage') return <StageScreen api={api} />
  // Audience voting is public: attendees scan the QR code on the projector.
  if (new URLSearchParams(window.location.search).get('screen') === 'vote') return <VoteScreen />
  if (new URLSearchParams(window.location.search).has('voteboard')) return <VoteBoard />
  const teamParam = new URLSearchParams(window.location.search).get('team')
  if (teamParam) return <TeamPage teamId={teamParam} />
  if (new URLSearchParams(window.location.search).has('vote')) return <VotePage />
  // The stage laptop: ?mode=present opens only the presenter page, whatever else was signed in on this device.
  if (new URLSearchParams(window.location.search).get('mode') === 'present') {
    return session?.role === 'presenter' ? <PresenterPage api={api} onLogout={logout} /> : <Login api={api} onLogin={login} />
  }
  if (!session) return <Login api={api} onLogin={login} />
  if (session.role === 'presenter') return <Login api={api} onLogin={login} />
  if (session.role === 'committee') return <CommitteeBoard api={api} onLogout={logout} />
  if (session.role === 'admin') return <OperatorBoard api={api} onLogout={logout} />
  if (!session.confirmed) return <ConfirmJudge judge={session.judge!} onConfirm={() => login({ ...session, confirmed: true })} onLogout={logout} />
  return <JudgeApp api={api} session={session} onLogout={logout} />
}

/** Single-tablet mode (no server): pick a judge, everything stays on this device. */
function LocalApp() {
  const [view, setView] = useState<View>({ kind: 'home' })
  const { records, save } = useScores()
  const ev = useEvent()
  const judges: Judge[] = ev.judges.map((j) => ({ id: j.id, name: j.name, title: j.title, category: j.category, group: groupOf(ev, j.category) }))

  if (view.kind === 'teams') {
    return (
      <TeamList
        judge={view.judge}
        teams={ev.teams}
        records={records}
        onOpen={(team) => setView({ kind: 'score', judge: view.judge, team })}
        onLogout={() => setView({ kind: 'home' })}
      />
    )
  }
  if (view.kind === 'score') {
    return (
      <ScoreForm
        key={view.team.id}
        team={view.team}
        record={records.find((r) => r.teamId === view.team.id && r.judgeId === view.judge.id)}
        locked={false}
        judge={view.judge}
        onChange={(change) => void save(view.judge.id, view.team.id, change)}
        onBack={() => setView({ kind: 'teams', judge: view.judge })}
      />
    )
  }
  if (view.kind === 'results') return <Results records={records} judges={judges} onBack={() => setView({ kind: 'home' })} />
  if (view.kind === 'leaderboard') return <Leaderboard records={records} judges={judges.length} onBack={() => setView({ kind: 'home' })} />
  if (view.kind === 'print') return <PrintSheets judges={judges} onBack={() => setView({ kind: 'home' })} />

  return (
    <div className="screen">
      <Header hero={<EventHero />} />
      <h2 className="section-title">{text(ev, 'whoIsScoring')}</h2>
      {judges.length === 0 && <p className="banner">{text(ev, 'noJudges')}</p>}
      <ul className="groups">
        {judges.map((j, i) => {
          const cat = categoryOf(ev, j.category ?? '')
          return (
            <li key={j.id}>
              <button className="group-card" onClick={() => setView({ kind: 'teams', judge: j })}>
                <span className="group-kv" style={cat?.image ? { backgroundImage: `url(${cat.image})` } : undefined} />
                <span className="group-text">
                  <span className="eyebrow">{cat ? `${text(ev, 'groupLabel')} ${j.group}` : `${text(ev, 'judgeLabel')} ${i + 1}`}</span>
                  <strong>{cat?.name ?? j.name}</strong>
                  {cat && <span className="muted">{j.name}</span>}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      <button className="primary" onClick={() => setView({ kind: 'results' })}>{text(ev, 'deliberationButton')}</button>
      <button className="link print-link" onClick={() => setView({ kind: 'leaderboard' })}>{text(ev, 'leaderboardLink')}</button>
      <button className="link print-link" onClick={() => setView({ kind: 'print' })}>{text(ev, 'printLink')}</button>
    </div>
  )
}
