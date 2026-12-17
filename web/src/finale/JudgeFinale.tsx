// The judge's screens: finalists in presentation order, one sheet per team, big tap targets, autosave on the device,
// offline queue with a sync pill. Validators get a note form (label and two lines) on each team instead of a score sheet.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FinaleApi } from './api'
import { capOf } from './domain/score'
import { LABEL_NAME, LEVELS, noteReady, type Finalist, type FinaleJudge, type JudgeFinaleConfig, type Level, type ValidatorFacts } from './domain/types'
import { NoteForm, ValidatorFactsCard } from './ValidatorNote'
import { Modal } from '../round1/Modal'
import { Round1CardView } from './Round1CardView'
import { Round1LinksView } from './Round1LinksView'
import { LocalStore, refusedIds, teamStatus, type NoteData, syncJudge, waiting, type Saved, type SyncResult } from './sync'

const SYNC_MS = 8000
const DEBOUNCE_MS = 500

export function JudgeApp({ api, judge, cfg, kv = localStorage, onLogout }: { api: FinaleApi; judge: FinaleJudge; cfg: JudgeFinaleConfig; kv?: Storage; onLogout: () => void }) {
  const store = useMemo(() => new LocalStore(kv, judge.id), [kv, judge.id])
  const [saved, setSaved] = useState<Saved>(() => store.load())
  const [sync, setSync] = useState<SyncResult | null>(null)
  const [open, setOpen] = useState<{ teamId: string } | null>(null)
  const busy = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const run = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    try {
      const r = await syncJudge(api, store)
      setSync(r)
      setSaved(r.saved)
      if (r.error === 'unauthorized') onLogout()
    } finally { busy.current = false }
  }, [api, store, onLogout])

  useEffect(() => {
    const first = setTimeout(() => void run(), 0)
    const t = setInterval(() => void run(), SYNC_MS)
    const on = () => void run()
    window.addEventListener('online', on)
    return () => { clearTimeout(first); clearInterval(t); window.removeEventListener('online', on); clearTimeout(timer.current) }
  }, [run])

  const later = () => { clearTimeout(timer.current); timer.current = setTimeout(() => void run(), DEBOUNCE_MS) }
  const finalists = sync?.finalists ?? []
  const facts = sync?.facts ?? []
  const validator = judge.group === 'validator'
  const locked = sync?.locked ?? false
  const submitted = finalists.filter((f) => (validator ? noteReady(saved.notes[f.id] ?? { label: null, lines: [] }) : teamStatus(cfg, saved.sheets[f.id]).status === 'submitted')).length
  const team = open ? finalists.find((f) => f.id === open.teamId) : undefined

  return (
    <div className="screen r1 fin">
      <header className="header fin-bar">
        <div className="fin-who"><b>{judge.name}</b><span>{validator ? 'Validator' : 'Judge'}</span></div>
        <SyncPill sync={sync} saved={saved} />
        <button className="secondary" onClick={onLogout}>Log out</button>
      </header>
      {sync?.absent && <p className="banner" role="alert">You are marked absent. Scores are not accepted.</p>}
      {locked && <p className="banner" role="alert">The Finale is locked. Nothing more is accepted.</p>}
      {sync?.replaced.length ? <p className="banner" role="status">The operator changed {sync.replaced.length} of your sheets. The operator's version is shown.</p> : null}
      {!sync && <p className="muted">Loading…</p>}
      {sync && !team && (
        <>
          <div className="r1-progress"><span className="r1-bar"><span style={{ width: `${finalists.length ? (100 * submitted) / finalists.length : 0}%` }} /></span><b>{submitted} of {finalists.length} {validator ? 'notes ready' : 'submitted'}</b></div>
          <ul className="fin-list">
            {finalists.map((f) => {
              const nt = saved.notes[f.id]
              const st = validator
                ? { status: (nt?.refused ? 'refused' : nt && noteReady(nt) ? 'submitted' : nt ? 'draft' : 'todo') as 'todo' | 'draft' | 'submitted' | 'refused', scored: 0 }
                : teamStatus(cfg, saved.sheets[f.id])
              return (
                <li key={f.id}>
                  <button className={`fin-team ${st.status}`} onClick={() => setOpen({ teamId: f.id })}>
                    <span className="fin-order">{f.order}</span>
                    <span className="fin-name"><b>{f.teamName}</b><small>{[f.appName, f.university].filter(Boolean).join(' · ')}</small></span>
                    <span className={`fin-chip ${st.status}`}>{st.status === 'submitted' ? (validator ? '✓ Note ready' : '✓ Submitted') : st.status === 'refused' ? 'Not submitted' : st.status === 'draft' ? (validator ? 'Draft' : `Draft ${st.scored}/${cfg.criteria.length}`) : 'To do'}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </>
      )}
      {sync && team && open && (
        <TeamSheet
          key={team.id} team={team} cfg={cfg} judge={judge} saved={saved} sync={sync} facts={facts.find((x) => x.teamId === team.id)}
          onBack={() => setOpen(null)}
          onSheet={(change) => { setSaved(store.editSheet(team.id, change)); later() }}
          onNote={(change) => { setSaved(store.editNote(team.id, change)); later() }}
        />
      )}
    </div>
  )
}

export function SyncPill({ sync, saved }: { sync: SyncResult | null; saved: Saved }) {
  const w = waiting(saved.sheets).length + waiting(saved.notes).length
  const r = refusedIds(saved.sheets).length + refusedIds(saved.notes).length
  let text = 'Checking…', cls = 'wait'
  if (sync) {
    if (r > 0) { text = `${r} not submitted`; cls = 'bad' }
    else if (!sync.online) { text = w ? `Offline · ${w} saved on this device` : 'Offline · all saved on this device'; cls = 'off' }
    else if (w > 0) { text = `Syncing ${w}…`; cls = 'wait' }
    else { text = 'All synced'; cls = 'ok' }
  }
  return <span className={`fin-sync ${cls}`} role="status" aria-live="polite">{text}</span>
}

function TeamSheet({ team, cfg, judge, saved, sync, facts, onBack, onSheet, onNote }: {
  team: Finalist; cfg: JudgeFinaleConfig; judge: FinaleJudge; saved: Saved; sync: SyncResult; facts?: ValidatorFacts
  onBack: () => void
  onSheet: (c: { sheet?: Partial<Record<string, Level>>; note?: string; backupVideo?: boolean; status?: 'draft' | 'submitted' }) => void
  onNote: (c: Partial<NoteData>) => void
}) {
  const [guide, setGuide] = useState<string | null>(null)
  const local = saved.sheets[team.id]
  const st = teamStatus(cfg, local)
  const frozen = sync.locked || sync.absent
  const total = cfg.criteria.length
  const complete = st.scored === total
  const validator = judge.group === 'validator'
  const segments: { title: string; items: { c: JudgeFinaleConfig['criteria'][number]; n: number }[] }[] = []
  cfg.criteria.forEach((c, i) => {
    const last = segments[segments.length - 1]
    if (last && last.title === c.segment) last.items.push({ c, n: i + 1 })
    else segments.push({ title: c.segment, items: [{ c, n: i + 1 }] })
  })
  const g = guide ? cfg.criteria.find((x) => x.key === guide) : undefined
  return (
    <div className="fin-sheet">
      <div className="fin-sheet-head">
        <button className="secondary fin-back" onClick={onBack} aria-label="Back to the list">← List</button>
        <div><b>{team.order}. {team.teamName}</b><small>{[team.appName, team.university].filter(Boolean).join(' · ')}</small></div>
      </div>
      <div className="fin-split">
      <aside className="fin-aside">
        <Round1CardView card={team.round1Card} />
        <Round1LinksView team={team} />
        <ValidatorFactsCard facts={validator ? undefined : facts} />
      </aside>
      <div className="fin-main">
      {validator ? (
        <NoteForm value={saved.notes[team.id]} disabled={frozen} onChange={onNote} refused={saved.notes[team.id]?.refused === true} />
      ) : (
        <>
          {st.status === 'refused' && <p className="banner" role="alert">Not submitted. The server did not accept this sheet ({sync.locked ? 'the Finale is locked' : sync.absent ? 'you are marked absent' : 'the deadline has passed'}). Your scores stay on this device.</p>}
          {st.status === 'submitted' && <p className="fin-done" role="status">✓ Submitted. To change it, tap a new level, then press Submit again.</p>}
          {segments.map((seg) => (
            <section className="card" key={seg.title}>
              <h2>{seg.title}</h2>
              {seg.items.map(({ c, n }) => {
                const v = local?.sheet[c.key]
                return (
                  <div className="crit fin-crit" key={c.key} id={`crit-${c.key}`}>
                    <div className="fin-crit-head">
                      <span><b>{n}</b> {c.name}</span>
                      <button className="info-btn" aria-label={`Scoring guide: ${c.name}`} aria-haspopup="dialog" onClick={() => setGuide(c.key)}>i</button>
                    </div>
                    <span className="crit-question">{c.question}</span>
                    <div className="fin-levels" role="radiogroup" aria-label={c.name}>
                      {LEVELS.map((l) => (
                        <button key={l} role="radio" aria-checked={v === l} className={v === l ? 'fin-level on' : 'fin-level'} disabled={frozen}
                          onClick={() => onSheet({ sheet: { [c.key]: l } })}>
                          <b>{l}</b><small>{cfg.levelNames[l - 1]}</small><span className="fin-level-text">{c.levels[String(l) as '1']}</span>
                        </button>
                      ))}
                    </div>
                    {v && <span className="fin-level-desc">{c.levels[String(v) as '1']}</span>}
                    {facts && capOf(cfg, c.key, facts.label) < 4 && (
                      <span className="fin-chip warn" role="note">Validator: {LABEL_NAME[facts.label]}. Maximum level {capOf(cfg, c.key, facts.label)} for this criterion.</span>
                    )}
                  </div>
                )
              })}
            </section>
          ))}
          <section className="card">
            <label className="fin-check"><input type="checkbox" checked={local?.backupVideo ?? false} disabled={frozen} onChange={(e) => onSheet({ backupVideo: e.target.checked })} /> Backup video used instead of a live demo</label>
            {cfg.noteMaxLen > 0 && (
              <label className="note"><span>Note (optional)</span>
                <input type="text" value={local?.note ?? ''} maxLength={cfg.noteMaxLen} disabled={frozen} onChange={(e) => onSheet({ note: e.target.value })} /></label>
            )}
          </section>
          <div className="fin-submit">
            <button className="primary" disabled={frozen || !complete || st.status === 'submitted'} onClick={() => { onSheet({ status: 'submitted' }); onBack() }}>
              {st.status === 'submitted' ? '✓ Submitted' : complete ? 'Submit' : `Score all ${total} criteria (${st.scored}/${total})`}
            </button>
          </div>
        </>
      )}
      </div>
      </div>
      {g && (
        <Modal labelledBy="fin-guide-title" onClose={() => setGuide(null)} className="r1-critguide">
          <div className="r1-modal-head"><h2 id="fin-guide-title">{g.name}</h2><button className="chip" onClick={() => setGuide(null)}>Close</button></div>
          <div className="r1-modal-body">
            {g.question && <p>{g.question}</p>}
            <dl className="r1-levels-guide">{LEVELS.map((l) => <div key={l}><dt>{l} {cfg.levelNames[l - 1]}</dt><dd>{g.levels[String(l) as '1']}</dd></div>)}</dl>
            {g.how && <pre className="fin-how">{g.how}</pre>}
          </div>
        </Modal>
      )}
    </div>
  )
}

