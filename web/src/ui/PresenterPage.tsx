import { useCallback, useEffect, useRef, useState } from 'react'
import { httpsLink } from '../domain/links'
import { timerClock, type RunOrder } from '../domain/runOrder'
import { useConfigVersion, useEvent } from '../event/context'
import type { Api, PresenterState } from '../sync/api'
import { Header } from './Header'
import { TransitionQr } from './TransitionQr'
import { Timer } from './Timer'

/**
 * The one laptop on stage (?mode=present). It follows the operator's "on stage" team and shows only that team's
 * timer and its Deck, Video and App buttons, plus an optional per-team extra button (inputTextUrl). It never receives scores, judges, rankings or other teams' links.
 * When the server cannot be reached it keeps the last team and links and shows an offline badge.
 */
export function PresenterPage({ api, onLogout }: { api: Api; onLogout: () => void }) {
  const ev = useEvent()
  const [state, setState] = useState<PresenterState | null>(null)
  const [offline, setOffline] = useState(false)
  const [offset, setOffset] = useState(0)
  const busy = useRef(false)

  const refresh = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    try {
      const s = await api.presenterState()
      setState(s)
      setOffset(Date.parse(s.serverTime) - Date.now())
      setOffline(false)
    } catch (e) {
      if ((e as { status?: number }).status === 401) return onLogout()
      setOffline(true)
    } finally {
      busy.current = false
    }
  }, [api, onLogout])
  useConfigVersion(state?.configVersion)
  useEffect(() => {
    void refresh()
    const t = setInterval(() => void refresh(), ev.timing.stageMs)
    return () => clearInterval(t)
  }, [refresh, ev.timing.stageMs])

  const team = state?.team ?? null
  const run = state?.runOrder
  const clock = run ? timerClock({ ...run, order: [] } as RunOrder, offset) : null
  const button = (label: string, url: string) => {
    const href = httpsLink(url)
    return href
      ? <a className="present-btn" data-testid={`present-${label}`} href={href} target="_blank" rel="noopener noreferrer">{label}</a>
      : <span className="present-btn off" data-testid={`present-${label}`} aria-disabled="true">{label}<small>link missing</small></span>
  }
  return (
    <div className="screen wide presenter">
      {state?.qr && <TransitionQr teamId={state.qr.id} appName={state.qr.appName} teamName={state.qr.teamName} timer={run?.startedAt ? <Timer clock={clock} /> : undefined} />}
      <Header>
        <div className="bar-title"><strong>Stage</strong></div>
        {offline && <span className="pill draft" data-testid="present-offline" role="status">offline</span>}
        <button className="link" onClick={onLogout}>Log out</button>
      </Header>
      {!state ? <p className="muted">{offline ? 'Cannot reach the server.' : 'Loading…'}</p> : !team ? (
        <section className="card"><h1 data-testid="present-team">Waiting for the next team</h1></section>
      ) : (
        <section className="card present">
          <h1 data-testid="present-team">{team.appName}</h1>
          <p className="muted">{team.teamName}</p>
          {run?.startedAt && <div className="present-timer" data-testid="present-timer"><Timer clock={clock} /></div>}
          <div className="present-btns">
            {button('Deck', team.deckUrl)}
            {button('Video', team.videoUrl)}
            {button('App', team.appUrl)}
            {httpsLink(team.inputTextUrl) && button('Demo input text', team.inputTextUrl ?? '')}
          </div>
        </section>
      )}
    </div>
  )
}
