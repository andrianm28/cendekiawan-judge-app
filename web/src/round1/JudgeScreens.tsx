import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Header } from '../ui/Header'
import type { Round1Api } from './api'
import { useCfg } from './config'
import { isCompleteSheet } from './domain/rubric'
import { deadlineLocks } from './domain/config'
import { finalOf, fmtLocal, fmtMyt, judgeStatus, progress, queue, scoredCount, statusOf, timeLeft, type LocalSheets } from './logic'
import { Guide, StatusPanel } from './JudgeHome'
import { RubricForm } from './RubricForm'
import { Viewer } from './Viewer'
import { SheetStore, syncJudge, type SyncResult } from './sync'
import type { GuideLang } from './domain/guide'
import type { Entry, R1Category, R1Judge, StageStatus } from './types'

/** Judge device state: sheets live on the device first and sync in the background. */
function useJudgeSheets(api: Round1Api, judge: R1Judge, stageId: string, syncMs: number) {
  const store = useMemo(() => new SheetStore(localStorage, judge.id, stageId), [judge.id, stageId])
  const entriesKey = `r1-entries:${judge.id}:${stageId}`
  const [sheets, setSheets] = useState<LocalSheets>(() => store.load().sheets)
  const [entries, setEntries] = useState<Entry[]>(() => { try { return JSON.parse(localStorage.getItem(entriesKey) ?? '[]') } catch { return [] } })
  const [info, setInfo] = useState<SyncResult | null>(null)
  const busy = useRef(false)

  const sync = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    try {
      const r = await syncJudge(api, store, stageId)
      setSheets(r.sheets)
      setInfo(r)
      if (r.entries) { setEntries(r.entries); try { localStorage.setItem(entriesKey, JSON.stringify(r.entries)) } catch { /* ignore */ } }
    } finally { busy.current = false }
  }, [api, store, entriesKey, stageId])

  useEffect(() => {
    const first = setTimeout(() => void sync(), 0)
    const t = setInterval(() => void sync(), syncMs)
    return () => { clearTimeout(first); clearInterval(t) }
  }, [sync, syncMs])

  const edit = useCallback((entryId: string, change: Parameters<SheetStore['edit']>[1]) => {
    setSheets(store.edit(entryId, change))
    setTimeout(() => void sync(), 600)
  }, [store, sync])

  return { sheets, entries, info, edit }
}

/** The judge's screens. A stage switcher shows only when more than one stage is open. */
export function JudgeApp({ api, judge, onLogout }: { api: Round1Api; judge: R1Judge; onLogout: () => void }) {
  const { c } = useCfg()
  const [stages, setStages] = useState<StageStatus[]>([])
  const [picked, setPicked] = useState<string | null>(null)
  useEffect(() => {
    const load = () => { void api.stages().then(setStages).catch(() => { /* keep the last list while offline */ }) }
    const first = setTimeout(load, 0)
    const t = setInterval(load, c.timing.syncMs)
    return () => { clearTimeout(first); clearInterval(t) }
  }, [api, c.timing.syncMs])
  const open = stages.filter((s) => s.open)
  // Default to the latest open stage; keep the judge's pick while it stays open.
  const stage = open.find((s) => s.id === picked) ?? open[open.length - 1] ?? stages[0]
  if (!stage) return <div className="screen r1"><p className="muted">…</p></div>
  return <JudgeStage key={stage.id} api={api} judge={judge} stage={stage} stages={open} onPick={setPicked} onLogout={onLogout} />
}

/** 'Scoring closes ...' in MYT and on the judge's device, with the time left; refreshed every 30 s. */
function DeadlineLine() {
  const { c, t } = useCfg()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(id) }, [])
  const iso = c.judgeDeadlineAt
  if (!iso || Number.isNaN(Date.parse(iso))) return null
  const ms = Date.parse(iso) - now
  const myt = fmtMyt(iso)
  return ms > 0
    ? <p className="banner r1-deadline" role="status">{t('deadlineLine', { myt, local: fmtLocal(iso), left: timeLeft(ms) })}</p>
    : <p className="banner r1-deadline past" role="status">{t('deadlinePast', { myt })}</p>
}

function JudgeStage({ api, judge, stage, stages, onPick, onLogout }: {
  api: Round1Api; judge: R1Judge; stage: StageStatus; stages: StageStatus[]; onPick: (id: string) => void; onLogout: () => void
}) {
  const { c, t } = useCfg()
  const { sheets, entries, info, edit } = useJudgeSheets(api, judge, stage.id, c.timing.syncMs)
  const [open, setOpen] = useState<string | null>(null)
  const [cat, setCat] = useState<R1Category | 'all'>('all')
  const [lang, setLang] = useState<GuideLang>(c.home.defaultLang)
  const locked = info?.locked === true || deadlineLocks(c, Date.now())
  const absent = info?.absent === true
  const entry = entries.find((e) => e.id === open)
  const rubric = c.rubric
  const total = rubric.criteria.length
  const lockedBanner = t('lockedBanner', { stage: stage.name })

  const syncPill = !info ? <span className="sync">…</span>
    : info.waiting > 0 ? <span className="sync wait">{info.online ? t('saving') : t('offlineWaiting', { n: info.waiting })}</span>
    : info.online ? <span className="sync ok">{t('synced')}</span> : <span className="sync wait">{t('offline')}</span>

  const switcher = stages.length > 1 && (
    <div className="r1-chips" role="group" aria-label={t('stageLabel')}>
      {stages.map((s) => <button key={s.id} className={s.id === stage.id ? 'chip on' : 'chip'} aria-pressed={s.id === stage.id} onClick={() => onPick(s.id)}>{s.name}</button>)}
    </div>
  )

  if (entry) {
    const s = sheets[entry.id]
    const sheet = s?.sheet ?? {}
    const submitted = s?.status === 'submitted'
    const complete = isCompleteSheet(rubric, sheet)
    const frozen = locked
    return (
      <div className="screen r1">
        <Header>
          <button className="link" onClick={() => setOpen(null)}>{t('backToQueue')}</button>
          <div className="bar-title">
            <strong>{entry.appName}</strong>
            <span className="sub">{entry.teamName} · {entry.university}</span>
          </div>
          {syncPill}
          <div className="final" aria-live="polite"><span className="final-num">{finalOf(rubric, sheet) ?? '–'}</span><span className="sub small">{t('scoreSuffix')}</span></div>
        </Header>
        <DeadlineLine />
        {locked && <p className="banner">{lockedBanner}</p>}
        {absent && !locked && <p className="banner">{t('absentBanner')}</p>}
        <Viewer entry={entry} />
        <RubricForm sheet={sheet} note={s?.note ?? ''} disabled={frozen}
          onPick={(k, l) => edit(entry.id, { sheet: { [k]: l } })} onNote={(note) => edit(entry.id, { note })} />
        <footer className="actions">
          {submitted ? (
            <p className="muted submitted-note">{frozen ? t('submittedLockedNote') : t('submittedNote')}</p>
          ) : (
            <button className="primary" disabled={!complete || frozen} onClick={() => edit(entry.id, { status: 'submitted' })}>
              {complete ? t('submit') : t('scoreAll', { total, done: scoredCount(rubric, sheet) })}
            </button>
          )}
        </footer>
      </div>
    )
  }

  const all = queue(rubric, entries, sheets)
  const items = queue(rubric, entries, sheets, cat)
  const p = progress(all)
  const catName = (id: string) => c.categories.find((x) => x.id === id)?.name ?? id
  const label = { todo: t('statusTodo'), draft: t('statusDraft'), submitted: t('statusSubmitted') }
  return (
    <div className="screen r1">
      <Header hero={
        <div className="hero">
          <span className="eyebrow">{c.eventName} · {stage.name}</span>
          <h1>{t('queueTitle')}</h1>
          <span className="sub">{judge.name} · {judge.affiliation}</span>
        </div>
      }>
        <div className="bar-title" />
        {syncPill}
        <button className="link" onClick={onLogout}>{t('logout')}</button>
      </Header>
      {switcher}
      {!c.home.showStatus && <DeadlineLine />}
      {locked && <p className="banner">{lockedBanner}</p>}
      {absent && !locked && <p className="banner">{t('absentBanner')}</p>}
      {c.home.showStatus && <StatusPanel status={judgeStatus(rubric, entries, sheets)} />}
      {c.home.showGuide && <Guide sections={c.guide} lang={lang} onLang={setLang} />}
      <h2 className="r1-teams-h">{t('statusTeams')}</h2>
      <div className="r1-progress" role="progressbar" aria-valuenow={p.percent} aria-valuemin={0} aria-valuemax={100}>
        <div className="r1-bar"><span style={{ width: `${p.percent}%` }} /></div>
        <span className="small">{t('progress', { done: p.submitted, total: p.total })}</span>
      </div>
      <div className="r1-chips" role="group" aria-label={t('filterLabel')}>
        {[{ id: 'all', name: t('filterAll') }, ...c.categories].map((x) => (
          <button key={x.id} className={cat === x.id ? 'chip on' : 'chip'} aria-pressed={cat === x.id} onClick={() => setCat(x.id)}>{x.name}</button>
        ))}
      </div>
      {items.length === 0 && <p className="muted">{entries.length === 0 ? t('noEntries') : t('noneInCategory')}</p>}
      <ul className="teams">
        {items.map(({ entry: e, status, scored, final }) => (
          <li key={e.id}>
            <button className="team" onClick={() => setOpen(e.id)}>
              <span className="team-name">
                <strong>{e.appName}</strong>
                <span className="muted small">{e.teamName} · {catName(e.category)}</span>
              </span>
              {status === 'draft' && <span className="muted small">{scored}/{total}</span>}
              {final !== null && <span className="score">{final}</span>}
              <span className={`pill ${statusOf(rubric, sheets[e.id])}`}>{label[status]}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
