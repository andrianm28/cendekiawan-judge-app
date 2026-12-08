// Shows a PDF one page at a time with pdf.js, so it works on phones where an <iframe> cannot render a PDF.
// The library loads only when a judge opens a deck. If the file cannot be read (for example the host sends
// no CORS header), onFail is called and the caller shows the open-in-new-tab link instead.
import { useEffect, useRef, useState } from 'react'
import { useCfg } from './config'

interface Doc {
  numPages: number
  getPage(n: number): Promise<{ getViewport(o: { scale: number }): { width: number; height: number }; render(o: { canvasContext: CanvasRenderingContext2D; viewport: unknown }): { promise: Promise<void> } }>
  destroy(): Promise<void>
}

export function PdfViewer({ src, onFail }: { src: string; onFail: () => void }) {
  const { t } = useCfg()
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [doc, setDoc] = useState<Doc | null>(null)
  const [page, setPage] = useState(1)

  useEffect(() => {
    let dead = false
    let loaded: Doc | null = null
    void (async () => {
      try {
        const pdfjs = await import('pdfjs-dist')
        pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString()
        const d = (await pdfjs.getDocument({ url: src, isEvalSupported: false }).promise) as unknown as Doc
        if (dead) { void d.destroy(); return }
        loaded = d
        setDoc(d)
      } catch { if (!dead) onFail() }
    })()
    return () => { dead = true; void loaded?.destroy() }
  }, [src, onFail])

  useEffect(() => {
    if (!doc || !canvas.current || !box.current) return
    let dead = false
    void (async () => {
      try {
        const p = await doc.getPage(page)
        const width = box.current?.clientWidth || 360
        const scale = (width / p.getViewport({ scale: 1 }).width) * (window.devicePixelRatio || 1)
        const vp = p.getViewport({ scale })
        const cv = canvas.current
        if (dead || !cv) return
        cv.width = vp.width
        cv.height = vp.height
        const ctx = cv.getContext('2d')
        if (ctx) await p.render({ canvasContext: ctx, viewport: vp }).promise
      } catch { if (!dead) onFail() }
    })()
    return () => { dead = true }
  }, [doc, page, onFail])

  return (
    <div className="r1-pdf" ref={box}>
      {!doc && <p className="muted small">{t('viewerLoading')}</p>}
      <canvas ref={canvas} aria-label={t('deckTitle')} />
      {doc && (
        <div className="r1-pdf-nav">
          <button className="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('pdfPrev')}</button>
          <span className="small" aria-live="polite">{t('pdfPage', { n: page, total: doc.numPages })}</span>
          <button className="secondary" disabled={page >= doc.numPages} onClick={() => setPage(page + 1)}>{t('pdfNext')}</button>
        </div>
      )}
    </div>
  )
}
