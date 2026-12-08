// Accessible modal dialog: focus moves in, Tab stays inside, Esc closes, a tap outside closes (optional),
// focus returns to the opener, and the page behind does not scroll.
import { useEffect, useRef, type ReactNode } from 'react'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export function Modal({ labelledBy, onClose, children, className = '', dismissOnBackdrop = true, dim = true }: {
  labelledBy: string
  onClose: () => void
  children: ReactNode
  className?: string
  dismissOnBackdrop?: boolean
  dim?: boolean
}) {
  const box = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    const el = box.current
    const items = () => Array.from(el?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])
    ;(items()[0] ?? el)?.focus()
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onCloseRef.current(); return }
      if (e.key !== 'Tab') return
      const f = items()
      if (f.length === 0) { e.preventDefault(); return }
      const first = f[0], last = f[f.length - 1]
      const active = document.activeElement
      if (e.shiftKey && (active === first || !el?.contains(active))) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && (active === last || !el?.contains(active))) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      document.body.style.overflow = prevOverflow
      if (opener && document.contains(opener)) opener.focus()
    }
  }, [])

  return (
    <div className={dim ? 'r1 r1-modal-back' : 'r1 r1-modal-back clear'} onMouseDown={(e) => { if (dismissOnBackdrop && e.target === e.currentTarget) onClose() }}>
      <div ref={box} className={`r1-modal ${className}`} role="dialog" aria-modal="true" aria-labelledby={labelledBy} tabIndex={-1}>
        {children}
      </div>
    </div>
  )
}
