// The scoring guide popup for one criterion: what it asks, how to find the evidence, what levels 1-4 look like and
// what a 4 needs. All text comes from the rubric configuration. It never shows weights.
import { useCfg } from './config'
import { criterionGuide } from './domain/criterionGuide'
import type { CriterionConfig } from './domain/defaults'
import { GuideBody } from './JudgeHome'
import { Modal } from './Modal'
import type { Entry } from './types'

export type ViewerTarget = 'deck' | 'video'

export function CriterionGuideModal({ criterion, entry, onClose, onView }: {
  criterion: CriterionConfig
  entry?: Entry
  onClose: () => void
  /** Open the deck or the video in the in-app viewer (the caller closes this popup and scrolls to it). */
  onView?: (w: ViewerTarget) => void
}) {
  const { c, t } = useCfg()
  const g = criterionGuide(criterion)
  const titleId = `crit-guide-${criterion.key}`
  const names = c.rubric.levelNames
  const hasUrl = {
    deck: !!entry?.deckUrl && !!onView, video: !!entry?.videoUrl && !!onView, app: !!entry?.appUrl,
  }
  const sources = g.sources.filter((s) => hasUrl[s])
  return (
    <Modal labelledBy={titleId} onClose={onClose} className="r1-critguide">
      <div className="r1-modal-head">
        <h2 id={titleId}>{criterion.name}</h2>
        <button className="chip" onClick={onClose} aria-label={t('criterionGuideClose')}>{t('criterionGuideClose')}</button>
      </div>
      <div className="r1-modal-body">
        {g.asks && <><h3>{t('criterionGuideAsks')}</h3><p>{g.asks}</p></>}
        {(g.how || sources.length > 0) && (
          <>
            <h3>{t('criterionGuideHow')}</h3>
            {g.how && <GuideBody body={g.how} />}
            {sources.length > 0 && (
              <div className="r1-chips" role="group" aria-label={t('criterionGuideSources')}>
                {sources.map((s) => s === 'app'
                  ? <a key={s} className="chip" href={entry!.appUrl} target="_blank" rel="noopener noreferrer">{t('linkApp')}</a>
                  : <button key={s} className="chip" onClick={() => onView!(s)}>{t(s === 'deck' ? 'linkDeck' : 'linkVideo')}</button>)}
              </div>
            )}
          </>
        )}
        <h3>{t('criterionGuideLevels')}</h3>
        <dl className="r1-levels-guide">
          {(['1', '2', '3', '4'] as const).map((l) => (
            <div key={l}><dt>{l} {names[Number(l) - 1]}</dt><dd>{criterion.levels[l]}</dd></div>
          ))}
        </dl>
        {g.evidence4 && <><h3>{t('criterionGuideEvidence')}</h3><p>{g.evidence4}</p></>}
        {g.tip && <><h3>{t('criterionGuideTip')}</h3><p>{g.tip}</p></>}
      </div>
    </Modal>
  )
}
