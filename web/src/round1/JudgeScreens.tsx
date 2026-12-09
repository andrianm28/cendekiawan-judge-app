import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Header } from '../ui/Header'
import type { Round1Api } from './api'
import { useCfg } from './config'
import { isCompleteSheet } from './domain/rubric'
import { deadlineLocks } from './domain/config'
import { orderForJudge } from './domain/judgeOrder'
import { finalOf, judgeStatus, progress, queue, refusedIds, scoredCount, statusOf, type LocalSheets } from './logic'
import { Countdown, Guide, GuideVideo, StatusPanel } from './JudgeHome'
import { CriterionGuideModal } from './CriterionGuide'
import { HelpButton, Tour, useTour } from './Tour'
import { FeedbackButton, FeedbackModal, useAppFeedback } from './AppFeedback'
import { RubricForm } from './RubricForm'
import { QuickFacts } from './QuickFacts'
import { Viewer } from './Viewer'
import { SheetStore, syncJudge, type SyncResult } from './sync'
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

/** True once the judge's deadline has locked scoring. Re-checks every second so the banner and buttons flip on the tick, like the countdown; setting the same value does not re-render. */
export function useDeadlineLocked(c: Parameters<typeof deadlineLocks>[0], judgeId: string): boolean {
  const [locked, setLocked] = useState(() => deadlineLocks(c, Date.now(), judgeId))
  useEffect(() => {
    const check = () => setLocked(deadlineLocks(c, Date.now(), judgeId))
    check()
    const id = setInterval(check, 1000)
    return () => clearInterval(id)
  }, [c, judgeId])
  return locked
}

/** The judge's screens. A stage switcher shows only when more than one stage is open. */
export function JudgeApp({ api, judge, onLogout }: { api: Round1Api; judge: R1Judge; onLogout: () => void }) {
  const { c } = useCfg()
  const tour = useTour(judge.id)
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
  return (
    <>
      <JudgeStage key={stage.id} api={api} judge={judge} stage={stage} stages={open} onPick={setPicked} onLogout={onLogout} onHelp={tour.start} tourDone={tour.done} />
      {tour.open && c.tour.enabled && <Tour steps={c.tour.steps} onClose={tour.close} />}
    </>
  )
}

function JudgeStage({ api, judge, stage, stages, onPick, onLogout, onHelp, tourDone }: {
  api: Round1Api; judge: R1Judge; stage: StageStatus; stages: StageStatus[]; onPick: (id: string) => void; onLogout: () => void; onHelp: () => void; tourDone: boolean
}) {
  const { c, t } = useCfg()
  const { sheets, entries: stored, info, edit } = useJudgeSheets(api, judge, stage.id, c.timing.syncMs)
  // Also reorders an old cached list: the stored order may be the screening rank.
  const entries = useMemo(() => orderForJudge(stored, judge.id, c.home.judgeOrder), [stored, judge.id, c.home.judgeOrder])
  const [open, setOpen] = useState<string | null>(null)
  const [cat, setCat] = useState<R1Category | 'all'>('all')
  const [guideKey, setGuideKey] = useState<string | null>(null)
  const [viewing, setViewing] = useState<'deck' | 'video' | null>(null)
  const [from, setFrom] = useState<string | null>(null)
  const [fbOpen, setFbOpen] = useState(false)
  const fb = useAppFeedback(api, judge.id, c.appFeedback.enabled, c.timing.syncMs)
  const deadlineLocked = useDeadlineLocked(c, judge.id)
  const locked = info?.locked === true || deadlineLocked
  const absent = info?.absent === true
  const entry = entries.find((e) => e.id === open)
  const rubric = c.rubric
  const total = rubric.criteria.length
  const lockedBanner = t('lockedBanner', { stage: stage.name })

  const refusedN = refusedIds(sheets).length
  const syncPill = !info ? <span className="sync">…</span>
    : refusedN > 0 ? <span className="sync wait" role="alert">{t('refusedSync', { n: refusedN })}</span>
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
    const refused = s?.refused === true
    const submitted = s?.status === 'submitted' && !refused
    const needFeedback = c.teamFeedback.enabled && c.teamFeedback.required && !(s?.feedback ?? '').trim()
    const complete = isCompleteSheet(rubric, sheet)
    const frozen = locked || absent
    return (
      <div className="screen r1">
        <Header>
          <button className="link" onClick={() => { setOpen(null); setViewing(null); setFrom(null) }}>{t('backToQueue')}</button>
          <div className="bar-title">
            <strong>{entry.appName}</strong>
            <span className="sub">{entry.teamName} · {entry.university}</span>
          </div>
          <span data-tour="sync">{syncPill}</span>
          <FeedbackButton onClick={() => setFbOpen(true)} />
          {c.tour.enabled && <HelpButton onClick={onHelp} />}
          <div className="final" aria-live="polite"><span className="final-num">{finalOf(rubric, sheet) ?? '–'}</span><span className="sub small">{t('scoreSuffix')}</span></div>
        </Header>
        <Countdown judgeId={judge.id} />
        {fbOpen && <FeedbackModal state={fb} screen={`Team ${entry.id} (${entry.appName})`} onClose={() => setFbOpen(false)} />}
        {locked && <p className="banner">{lockedBanner}</p>}
        {absent && !locked && <p className="banner">{t('absentBanner')}</p>}
        <QuickFacts entry={entry} />
        <Viewer entry={entry} open={viewing} onOpen={setViewing}
          returnTo={from ? { label: t('criterionGuideBack', { name: rubric.criteria.find((x) => x.key === from)?.name ?? '' }), onReturn: () => { const k = from; setFrom(null); setViewing(null); setGuideKey(k); document.getElementById(`crit-${k}`)?.scrollIntoView({ block: 'center' }) } } : null} />
        <RubricForm sheet={sheet} note={s?.note ?? ''} feedback={s?.feedback ?? ''} disabled={frozen} onInfo={setGuideKey} onFeedback={(feedback) => edit(entry.id, { feedback })}
          onPick={(k, l) => edit(entry.id, { sheet: { [k]: l } })} onNote={(note) => edit(entry.id, { note })} />
        {guideKey && rubric.criteria.find((x) => x.key === guideKey) && (
          <CriterionGuideModal criterion={rubric.criteria.find((x) => x.key === guideKey)!} entry={entry} onClose={() => setGuideKey(null)}
            onView={(w) => {
              const url = w === 'deck' ? entry.deckUrl : entry.videoUrl
              if (!c.viewer.enabled) { if (url) window.open(url, '_blank', 'noopener,noreferrer'); return }
              setFrom(guideKey); setGuideKey(null); setViewing(w)
              setTimeout(() => document.querySelector('[data-tour="viewer"]')?.scrollIntoView({ block: 'start' }), 0)
            }} />
        )}
        <footer className="actions" data-tour="submit">
          {refused && <p className="banner submitted-note" role="alert">{t('refusedNote')}</p>}
          {submitted ? (
            <p className="muted submitted-note">{frozen ? t('submittedLockedNote') : t('submittedNote')}</p>
          ) : absent ? null : (
            <button className="primary" disabled={!complete || frozen || needFeedback} onClick={() => edit(entry.id, { status: 'submitted' })}>
              {complete ? (needFeedback ? t('teamFeedbackRequired') : t('submit')) : t('scoreAll', { total, done: scoredCount(rubric, sheet) })}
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
        <span data-tour="sync">{syncPill}</span>
        <FeedbackButton onClick={() => setFbOpen(true)} />
          {c.tour.enabled && <HelpButton onClick={onHelp} />}
        <button className="link" onClick={onLogout}>{t('logout')}</button>
      </Header>
      {switcher}
      <Countdown judgeId={judge.id} />
      {fbOpen && <FeedbackModal state={fb} screen="Team list" onClose={() => setFbOpen(false)} />}
      {locked && <p className="banner">{lockedBanner}</p>}
      {absent && !locked && <p className="banner">{t('absentBanner')}</p>}
      {c.home.showStatus && <StatusPanel status={judgeStatus(rubric, entries, sheets)} />}
      {c.tour.enabled && (
        <section className="card r1-tour-card" aria-label={t('tourTitle')}>
          <p>{tourDone ? t('tourFinished') : t('tourIntro')}</p>
          <button className={tourDone ? 'secondary' : 'primary'} onClick={onHelp}>{tourDone ? t('tourReplay') : t('tourTake')}</button>
        </section>
      )}
      {c.home.guideVideoUrl && <GuideVideo />}
      {c.home.showGuide && <Guide sections={c.guide} />}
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
      <ul className="teams" data-tour="queue">
        {items.map(({ entry: e, status, scored, final }) => (
          <li key={e.id}>
            <button className="team" onClick={() => setOpen(e.id)}>
              <span className="team-name">
                <strong>{e.appName}</strong>
                <span className="muted small">{e.teamName} · {catName(e.category)}</span>
              </span>
              {status === 'draft' && <span className="muted small">{scored}/{total}</span>}
              {final !== null && <span className="score">{final}</span>}
              <span className={`pill ${statusOf(rubric, sheets[e.id])}`}>{sheets[e.id]?.refused ? t('refusedPill') : label[status]}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
