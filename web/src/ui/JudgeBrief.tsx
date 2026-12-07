import { useEvent } from '../event/context'

/**
 * The judges' one-page brief and video brief (config.brand.judgeBriefPdf / judgeBriefVideo), folded away under the
 * team list so a judge can look again before the first team. Hidden when neither is set. Files under /juri/ are
 * left alone by the service worker, so a video there streams normally.
 */
export function JudgeBrief() {
  const { brand } = useEvent()
  if (!brand.judgeBriefPdf && !brand.judgeBriefVideo) return null
  return (
    <details className="judge-brief">
      <summary>Judge brief{brand.judgeBriefPdf && brand.judgeBriefVideo ? ': one-page PDF and video' : ''}</summary>
      {brand.judgeBriefVideo && <video src={brand.judgeBriefVideo} controls playsInline preload="none" />}
      {brand.judgeBriefPdf && <a className="link-btn" href={brand.judgeBriefPdf} target="_blank" rel="noopener">Open the one-page brief (PDF)</a>}
    </details>
  )
}
