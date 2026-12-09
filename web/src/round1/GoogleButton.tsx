import { useEffect, useRef } from 'react'

// Google Identity Services: the button returns an ID token (credential); the API verifies it. No secret lives here.
const GSI_SRC = 'https://accounts.google.com/gsi/client'

interface Gsi {
  accounts: { id: {
    initialize(o: { client_id: string; callback: (r: { credential: string }) => void }): void
    renderButton(el: HTMLElement, o: Record<string, unknown>): void
  } }
}
const gsi = () => (window as unknown as { google?: Gsi }).google

function loadGsi(): Promise<void> {
  if (gsi()) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const s = Object.assign(document.createElement('script'), { src: GSI_SRC, async: true })
    s.onload = () => resolve()
    s.onerror = () => reject(new Error('Google script did not load'))
    document.head.appendChild(s)
  })
}

export function GoogleButton({ clientId, onCredential }: { clientId: string; onCredential: (credential: string) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const cb = useRef(onCredential)
  useEffect(() => { cb.current = onCredential })
  useEffect(() => {
    let live = true
    void loadGsi().then(() => {
      const g = gsi()
      if (!live || !g || !box.current) return
      g.accounts.id.initialize({ client_id: clientId, callback: (r) => cb.current(r.credential) })
      g.accounts.id.renderButton(box.current, { theme: 'outline', size: 'large', text: 'signin_with' })
    }).catch(() => { /* blocked script: the PIN pad still works */ })
    return () => { live = false }
  }, [clientId])
  return <div ref={box} data-testid="google-button" />
}
