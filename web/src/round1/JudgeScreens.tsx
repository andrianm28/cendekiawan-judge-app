import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CRITERIA, isComplete } from '../domain/scoring'
import { Header } from '../ui/Header'
import type { Round1Api } from './api'
import { finalOf, progress, queue, scoredCount, statusOf, type LocalSheets } from './logic'
import { RubricForm } from './RubricForm'
import { SheetStore, syncJudge, type SyncResult } from './sync'
import { R1_CATEGORIES, type Entry, type R1Category, type R1Judge } from './types'

const SYNC_MS = 4000

/** Judge device state: sheets live on the device first and sync in the background. */
function useJudgeSheets(api: Round1Api, judge: R1Judge) {
  const store = useMemo(() => new SheetStore(localStorage, judge.id), [judge.id])
  const entriesKey = `r1-entries:${judge.id}`
  const [sheets, setSheets] = useState<LocalSheets>(() => store.load().sheets)
  const [entries, setEntries] = useState<Entry[]>(() => { try { return JSON.parse(localStorage.getItem(entriesKey) ?? '[]') } catch { return [] } })
  const [info, setInfo] = useState<SyncResult | null>(null)
  const busy = useRef(false)

  const sync = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    try {
      const r = await syncJudge(api, store)
      setSheets(r.sheets)
      setInfo(r)
      if (r.entries) { setEntries(r.entries); try { localStorage.setItem(entriesKey, JSON.stringify(r.entries)) } catch { /* ignore */ } }
    } finally { busy.current = false }
  }, [api, store, entriesKey])

  useEffect(() => {
    const first = setTimeout(() => void sync(), 0)
    const t = setInterval(() => void sync(), SYNC_MS)
    return () => { clearTimeout(first); clearInterval(t) }
  }, [sync])

  const edit = useCallback((entryId: string, change: Parameters<SheetStore['edit']>[1]) => {
    setSheets(store.edit(entryId, change))
    setTimeout(() => void sync(), 600)
  }, [store, sync])

  return { sheets, entries, info, edit }
}

export function JudgeApp({ api, judge, onLogout }: { api: Round1Api; judge: R1Judge; onLogout: () => void }) {
  const { sheets, entries, info, edit } = useJudgeSheets(api, judge)
  const [open, setOpen] = useState<string | null>(null)
  const [cat, setCat] = useState<R1Category | 'all'>('all')
  const locked = info?.locked === true
  const absent = info?.absent === true
  const entry = entries.find((e) => e.id === open)

  const syncPill = !info ? <span className="sync">…</span>
    : info.waiting > 0 ? <span className="sync wait">{info.online ? 'Saving…' : `Offline · ${info.waiting} waiting`}</span>
    : info.online ? <span className="sync ok">Synced</span> : <span className="sync wait">Offline</span>

  if (entry) {
    const s = sheets[entry.id]
    const sheet = s?.sheet ?? {}
    const submitted = s?.status === 'submitted'
    const complete = isComplete(sheet)
    const frozen = locked
    return (
      <div className="screen r1">
        <Header>
          <button className="link" onClick={() => setOpen(null)}>‹ Queue</button>
          <div className="bar-title">
            <strong>{entry.appName}</strong>
            <span className="sub">{entry.teamName} · {entry.university}</span>
          </div>
          {syncPill}
          <div className="final" aria-live="polite"><span className="final-num">{finalOf(sheet) ?? '–'}</span><span className="sub small">/100</span></div>
        </Header>
        {locked && <p className="banner">Round 1 is locked. Scores can no longer be changed.</p>}
        {absent && !locked && <p className="banner">You are marked absent, so your scores are not saved. Ask the operator.</p>}
        <div className="r1-links">
          <a className="secondary" href={entry.deckUrl} target="_blank" rel="noopener noreferrer">Deck (PDF)</a>
          <a className="secondary" href={entry.videoUrl} target="_blank" rel="noopener noreferrer">Demo video</a>
          {entry.appUrl && <a className="secondary" href={entry.appUrl} target="_blank" rel="noopener noreferrer">App</a>}
        </div>
        <RubricForm sheet={sheet} note={s?.note ?? ''} disabled={frozen}
          onPick={(k, l) => edit(entry.id, { sheet: { [k]: l } })} onNote={(note) => edit(entry.id, { note })} />
        <footer className="actions">
          {submitted ? (
            <p className="muted submitted-note">{frozen ? '✓ Submitted.' : '✓ Submitted. To change it, tap a new level, then press Submit again.'}</p>
          ) : (
            <button className="primary" disabled={!complete || frozen} onClick={() => edit(entry.id, { status: 'submitted' })}>
              {complete ? 'Submit score' : `Score all ${CRITERIA.length} criteria (${scoredCount(sheet)}/${CRITERIA.length})`}
            </button>
          )}
        </footer>
      </div>
    )
  }

  const all = queue(entries, sheets)
  const items = queue(entries, sheets, cat)
  const p = progress(all)
  return (
    <div className="screen r1">
      <Header hero={
        <div className="hero">
          <span className="eyebrow">AWS CendekiAwan · Round 1</span>
          <h1>My queue</h1>
          <span className="sub">{judge.name} · {judge.affiliation}</span>
        </div>
      }>
        <div className="bar-title" />
        {syncPill}
        <button className="link" onClick={onLogout}>Log out</button>
      </Header>
      {locked && <p className="banner">Round 1 is locked. Scores can no longer be changed.</p>}
      {absent && !locked && <p className="banner">You are marked absent, so your scores are not saved. Ask the operator.</p>}
      <div className="r1-progress" role="progressbar" aria-valuenow={p.percent} aria-valuemin={0} aria-valuemax={100}>
        <div className="r1-bar"><span style={{ width: `${p.percent}%` }} /></div>
        <span className="small">{p.submitted} of {p.total} submitted</span>
      </div>
      <div className="r1-chips" role="group" aria-label="Filter by category">
        {[{ id: 'all' as const, name: 'All' }, ...R1_CATEGORIES].map((c) => (
          <button key={c.id} className={cat === c.id ? 'chip on' : 'chip'} aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>{c.name}</button>
        ))}
      </div>
      {items.length === 0 && <p className="muted">{entries.length === 0 ? 'No entries assigned to you yet.' : 'Nothing in this category.'}</p>}
      <ul className="teams">
        {items.map(({ entry: e, status, scored, final }) => (
          <li key={e.id}>
            <button className="team" onClick={() => setOpen(e.id)}>
              <span className="team-name">
                <strong>{e.appName}</strong>
                <span className="muted small">{e.teamName} · {R1_CATEGORIES.find((c) => c.id === e.category)?.name}</span>
              </span>
              {status === 'draft' && <span className="muted small">{scored}/{CRITERIA.length}</span>}
              {final !== null && <span className="score">{final}</span>}
              <span className={`pill ${statusOf(sheets[e.id])}`}>{status === 'todo' ? 'To do' : status === 'draft' ? 'Draft' : 'Submitted'}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
