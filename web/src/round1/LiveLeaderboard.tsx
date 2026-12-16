import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import type { Round1Api } from './api'
import { liveBoard } from './domain/liveBoard'
import type { Status } from './types'

// shortcut: fixed 20 s refresh; make it a setting if the committee wants another rhythm.
const POLL_MS = 20_000

/** Operator only. One request per refresh (the Status route), paused while the page is hidden. */
export function LiveLeaderboard({ api, stageId, topOnly = false }: { api: Round1Api; stageId: string; topOnly?: boolean }) {
  const [status, setStatus] = useState<Status | null>(null)
  const [error, setError] = useState('')
  const [at, setAt] = useState('')

  const load = useCallback(async () => {
    try { setStatus(await api.status(stageId)); setError(''); setAt(new Date().toISOString().slice(11, 19)) }
    catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }, [api, stageId])

  useEffect(() => {
    const first = setTimeout(() => void load(), 0)
    let timer: ReturnType<typeof setInterval> | undefined
    const start = () => { if (!timer) timer = setInterval(() => void load(), POLL_MS) }
    const stop = () => { if (timer) { clearInterval(timer); timer = undefined } }
    const onVis = () => { if (document.hidden) stop(); else { void load(); start() } }
    if (!document.hidden) start()
    document.addEventListener('visibilitychange', onVis)
    return () => { clearTimeout(first); stop(); document.removeEventListener('visibilitychange', onVis) }
  }, [load])

  const board = useMemo(() => (status ? liveBoard(status.teams, status.stage.cutN) : null), [status])
  const cutN = status?.stage.cutN ?? 0

  return (
    <section className="card r1-live" aria-label="Live leaderboard">
      <div className="r1-live-head">
        <h2>Live leaderboard <span className="pill draft">Provisional</span></h2>
        <div className="r1-st-actions">
          <button className="secondary" onClick={() => void load()}>Refresh</button>
          <span className="muted small" role="status">{at ? `Updated ${at} UTC · every ${POLL_MS / 1000}s` : 'Loading…'}</span>
        </div>
      </div>
      <p className="muted small">Average of the sheets submitted so far. Not the official result. Drafts are not counted.</p>
      {error && <p className="banner" role="alert">{error}</p>}
      {board && (
        <>
          {board.rows.length === 0 && <p className="muted">No sheet has been submitted yet.</p>}
          <ol className="r1-live-list">
            {board.rows.map((r, i) => !(topOnly && r.rank > cutN) && (
              <Fragment key={r.entryId}>
                {i === board.cutAfter && !topOnly && <li className="r1-live-cut" aria-label="Cut line">Top {cutN} cut line</li>}
                <li className={`r1-live-row${r.tied ? ' r1-tied' : ''}${r.rank <= cutN ? ' r1-live-in' : ''}`}>
                  <span className="r1-live-rank">{r.rank}</span>
                  <span className="r1-live-who"><strong>{r.appName}</strong><span className="muted small">{r.university} · {r.category}</span></span>
                  <span className="r1-live-score"><strong>{r.avg}</strong><span className="muted small">avg /100</span></span>
                  <span className="r1-live-meta small">
                    <span>{r.judgesDone}/{r.judgesTotal} judges</span>
                    {r.partial && <span className="pill draft">Partial</span>}
                    {r.tied && <span className="pill draft">Tie</span>}
                  </span>
                </li>
              </Fragment>
            ))}
          </ol>
          {!topOnly && board.noScores.length > 0 && (
            <>
              <h3>No scores yet ({board.noScores.length})</h3>
              <ul className="r1-live-none">
                {board.noScores.map((t) => <li key={t.entryId}><strong>{t.appName}</strong> <span className="muted small">{t.university} · {t.category} · 0/{t.judgesTotal} judges</span></li>)}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  )
}
