// The judge's screens: finalists in presentation order, one sheet per team, big tap targets, autosave on the device,
// offline queue with a sync pill. Technical judges get a second tab on each team for their Progress Evidence.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FinaleApi } from './api'
import { LEVELS, type EvidenceFacts, type Finalist, type FinaleJudge, type JudgeFinaleConfig, type Level } from './domain/types'
import { EvidenceFactsCard, EvidenceForm } from './EvidenceForm'
import { Modal } from '../round1/Modal'
import { Round1CardView } from './Round1CardView'
import { LocalStore, refusedIds, teamStatus, type EvidenceData, syncJudge, waiting, type Saved, type SyncResult } from './sync'

const SYNC_MS = 8000
const DEBOUNCE_MS = 500

export function JudgeApp({ api, judge, cfg, kv = localStorage, onLogout }: { api: FinaleApi; judge: FinaleJudge; cfg: JudgeFinaleConfig; kv?: Storage; onLogout: () => void }) {
  const store = useMemo(() => new LocalStore(kv, judge.id), [kv, judge.id])
  const [saved, setSaved] = useState<Saved>(() => store.load())
  const [sync, setSync] = useState<SyncResult | null>(null)
  const [open, setOpen] = useState<{ teamId: string; tab: 'score' | 'evidence' } | null>(null)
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
  const technical = judge.group === 'technical'
  const locked = sync?.locked ?? false
  const submitted = finalists.filter((f) => teamStatus(cfg, saved.sheets[f.id]).status === 'submitted').length
  const team = open ? finalists.find((f) => f.id === open.teamId) : undefined

  return (
    <div className="screen r1 fin">
      <header className="header fin-bar">
        <div className="fin-who"><b>{judge.name}</b><span>{technical ? (judge.ai ? 'Technical judge (AI)' : 'Technical judge') : 'Judge'}</span></div>
        <SyncPill sync={sync} saved={saved} />
        <button className="secondary" onClick={onLogout}>Log out</button>
      </header>
      {sync?.absent && <p className="banner" role="alert">You are marked absent. Scores are not accepted.</p>}
      {locked && <p className="banner" role="alert">The Finale is locked. Nothing more is accepted.</p>}
      {sync?.replaced.length ? <p className="banner" role="status">The operator changed {sync.replaced.length} of your sheets. The operator's version is shown.</p> : null}
      {!sync && <p className="muted">Loading…</p>}
      {sync && !team && (
        <>
          <div className="r1-progress"><span className="r1-bar"><span style={{ width: `${finalists.length ? (100 * submitted) / finalists.length : 0}%` }} /></span><b>{submitted} of {finalists.length} submitted</b></div>
          <ul className="fin-list">
            {finalists.map((f) => {
              const st = teamStatus(cfg, saved.sheets[f.id])
              return (
                <li key={f.id}>
                  <button className={`fin-team ${st.status}`} onClick={() => setOpen({ teamId: f.id, tab: 'score' })}>
                    <span className="fin-order">{f.order}</span>
                    <span className="fin-name"><b>{f.teamName}</b><small>{[f.appName, f.university].filter(Boolean).join(' · ')}</small></span>
                    <span className={`fin-chip ${st.status}`}>{st.status === 'submitted' ? '✓ Submitted' : st.status === 'refused' ? 'Not submitted' : st.status === 'draft' ? `Draft ${st.scored}/${cfg.criteria.length}` : 'To do'}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </>
      )}
      {sync && team && open && (
        <TeamSheet
          key={team.id} team={team} cfg={cfg} judge={judge} saved={saved} sync={sync} tab={open.tab} facts={facts.find((x) => x.teamId === team.id)}
          onTab={(tab) => setOpen({ teamId: team.id, tab })} onBack={() => setOpen(null)}
          onSheet={(change) => { setSaved(store.editSheet(team.id, change)); later() }}
          onEvidence={(change) => { setSaved(store.editEvidence(team.id, change)); later() }}
        />
      )}
    </div>
  )
}

export function SyncPill({ sync, saved }: { sync: SyncResult | null; saved: Saved }) {
  const w = waiting(saved.sheets).length + waiting(saved.evidence).length
  const r = refusedIds(saved.sheets).length + refusedIds(saved.evidence).length
  let text = 'Checking…', cls = 'wait'
  if (sync) {
    if (r > 0) { text = `${r} not submitted`; cls = 'bad' }
    else if (!sync.online) { text = w ? `Offline · ${w} saved on this device` : 'Offline · all saved on this device'; cls = 'off' }
    else if (w > 0) { text = `Syncing ${w}…`; cls = 'wait' }
    else { text = 'All synced'; cls = 'ok' }
  }
  return <span className={`fin-sync ${cls}`} role="status" aria-live="polite">{text}</span>
}

function TeamSheet({ team, cfg, judge, saved, sync, tab, facts, onTab, onBack, onSheet, onEvidence }: {
  team: Finalist; cfg: JudgeFinaleConfig; judge: FinaleJudge; saved: Saved; sync: SyncResult; tab: 'score' | 'evidence'; facts?: EvidenceFacts
  onTab: (t: 'score' | 'evidence') => void; onBack: () => void
  onSheet: (c: { sheet?: Partial<Record<string, Level>>; note?: string; backupVideo?: boolean; status?: 'draft' | 'submitted'; reasons?: Record<string, string> }) => void
  onEvidence: (c: Partial<EvidenceData>) => void
}) {
  const [guide, setGuide] = useState<string | null>(null)
  const local = saved.sheets[team.id]
  const st = teamStatus(cfg, local)
  const frozen = sync.locked || sync.absent
  const total = cfg.criteria.length
  const complete = st.scored === total && (!judge.ai || cfg.criteria.every((c) => (local?.reasons?.[c.key] ?? '').trim()))
  const technical = judge.group === 'technical'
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
        {!technical && facts && <EvidenceFactsCard facts={facts} />}
      </aside>
      <div className="fin-main">
      {technical && (
        <div className="r1-tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'score'} className={tab === 'score' ? 'chip on' : 'chip'} onClick={() => onTab('score')}>Score</button>
          <button role="tab" aria-selected={tab === 'evidence'} className={tab === 'evidence' ? 'chip on' : 'chip'} onClick={() => onTab('evidence')}>Progress evidence</button>
        </div>
      )}
      {tab === 'evidence' && technical ? (
        <EvidenceForm cfg={cfg} value={saved.evidence[team.id]} disabled={frozen} onChange={onEvidence} refused={saved.evidence[team.id]?.refused === true} />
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
                    {judge.ai && (
                      <label className="note"><span>Reason (required)</span>
                        <input type="text" maxLength={600} value={local?.reasons?.[c.key] ?? ''} disabled={frozen} onChange={(e) => onSheet({ reasons: { [c.key]: e.target.value } })} /></label>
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

