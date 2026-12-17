import { useCallback, useEffect, useState } from 'react'
import { normalizeRunOrder, showFinished, timerClock } from '../domain/runOrder'
import { categoryOf, teamOf, text } from '../event/config'
import { useEvent } from '../event/context'
import { fmt } from '../event/texts'
import type { Team } from '../event/types'
import type { Api, ServerState } from '../sync/api'
import { publicTeamPage } from '../vote/teamPage'
import { VoteApi, type PublicVote } from '../vote/voteApi'
import { QrCode } from './QrCode'
import { StageSound } from './StageSound'
import { Timer } from './Timer'

/** The university's long name on the LED, when configured. */
const longName = (t: Team) => t.universityFull || t.university

const VOTE_CTA = { draft: 'Voting opens soon', open: 'Vote for this team', closed: 'Voting is closed' } as const

/** QR to the team's public page (Deck, Video, App, Vote) and the voting state. Public data only: no scores. */
export function StageTeamQr({ teamId, status }: { teamId: string; status: PublicVote['status'] }) {
  const url = publicTeamPage(teamId)
  return (
    <aside className="stage-try">
      <span className="stage-try-label">Scan: Deck · Video · App</span>
      <QrCode value={url} className="stage-qr" />
      <span className="stage-vote-cta" data-status={status}>{VOTE_CTA[status]}</span>
      <span className="stage-try-url">{status === 'open' ? 'Scan, then tap Vote' : 'Scan to see this team'}</span>
    </aside>
  )
}

/**
 * Audience screen for the venue LED, public at /?screen=stage (no login), also opened
 * from the operator board in its own window:
 * the team on stage, its category, the pitch timer and who is up next. It follows the
 * operator's controls and never shows scores or the leaderboard. When the team on stage has
 * a QR code to its public team page (Deck, Video, App, Vote) sits beside the timer, with the voting state.
 */
export function StageScreen({ api }: { api: Api }) {
  const ev = useEvent()
  const t = (k: string, v?: Record<string, string | number>) => fmt(text(ev, k), v)
  const [state, setState] = useState<Pick<ServerState, 'runOrder' | 'serverTime'> | null>(null)
  const [offline, setOffline] = useState(false)
  const [voteStatus, setVoteStatus] = useState<PublicVote['status']>('draft')
  const [asked, setAsked] = useState(Date.now())

  const refresh = useCallback(async () => {
    const sent = Date.now()
    try {
      const s = await api.stage()
      setState(s)
      setAsked(Math.round((sent + Date.now()) / 2))
      setOffline(false)
    } catch {
      setOffline(true)
    }
  }, [api])

  useEffect(() => {
    void refresh()
    const timer = setInterval(() => void refresh(), ev.timing.stageMs)
    return () => clearInterval(timer)
  }, [refresh, ev.timing.stageMs])

  useEffect(() => {
    const api = new VoteApi()
    const load = () => api.public().then((d) => setVoteStatus(d.status)).catch(() => { /* keep the last state */ })
    void load()
    const timer = setInterval(() => void load(), 5000)
    return () => clearInterval(timer)
  }, [])

  const run = normalizeRunOrder(ev.teams, state?.runOrder, ev.categories.map((c) => c.id))
  const finished = showFinished(ev.teams, run)
  const order = run.order
  const team = teamOf(ev, run.current)
  const position = team ? order.indexOf(team.id) : -1
  const next = finished ? undefined : teamOf(ev, order[team ? position + 1 : 0])
  const offset = state ? Date.parse(state.serverTime) - asked : 0
  const cat = team ? categoryOf(ev, team.category) : undefined
  const sub = [ev.event.venue, ev.event.dateRange].filter(Boolean).join(' · ')

  const fullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void document.documentElement.requestFullscreen?.()
  }

  return (
    <div className="stage-screen" onDoubleClick={fullscreen}>
      {cat?.image && <div className="stage-bg" style={{ backgroundImage: `url(${cat.image})` }} />}
      <header className="stage-top">
        {ev.brand.logo && <img src={ev.brand.logo} alt={ev.brand.logoAlt} className="stage-logo" />}
        <span className="stage-event">{ev.event.name}</span>
        <span className="stage-partners">
          {ev.brand.partnerLogos.map((l, i) => <img key={l.src + i} src={l.src} alt={l.alt} />)}
        </span>
      </header>

      {team && cat ? (
        <main className={'stage-main has-qr'}>
          <span className="stage-eyebrow">{t('nowPresenting', { n: position + 1, total: order.length })}</span>
          <span className="stage-category">{cat.name}</span>
          <h1 className="stage-app">{team.appName}</h1>
          <p className="stage-team-line">
            {team.teamName !== team.appName && <><strong>{team.teamName}</strong> · </>}
            {longName(team)}
          </p>
          <div className="stage-clock">
            <Timer clock={timerClock(run, offset)} />
            <span className="stage-clock-label">{!run.startedAt ? t('pitchStartsSoon') : run.pausedAt ? t('paused') : t('pitchLabel', { minutes: Math.round(ev.pitch.seconds / 6) / 10 })}</span>
          </div>
          <StageTeamQr teamId={team.id} status={voteStatus} />
        </main>
      ) : (
        <main className="stage-main idle">
          {sub && <span className="stage-eyebrow">{sub}</span>}
          <h1 className="stage-app">{t('stageIdleTitle')}</h1>
          <p className="stage-team-line">{finished ? t('stageFinished') : t('stageIdleLine', { teams: order.length, categories: new Set(ev.teams.map((x) => x.category)).size })}</p>
        </main>
      )}

      <StageSound clock={timerClock(run, offset)} runKey={team ? `${team.id}@${run.startedAt ?? ''}` : null} limit={ev.pitch.seconds} />

      <footer className="stage-bottom">
        {next ? (
          <span><span className="stage-next-label">{t('upNext')}</span> {next.appName} · {longName(next)} · {categoryOf(ev, next.category)?.name ?? next.category}</span>
        ) : <span>{team ? t('lastPresentation') : ''}</span>}
        {offline && <span className="stage-offline">{t('reconnecting')}</span>}
      </footer>
    </div>
  )
}
