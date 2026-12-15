// Entry of the Grand Finale scorecard: open the app with ?mode=finale (or build with VITE_MODE=finale).
import { useCallback, useEffect, useMemo, useState } from 'react'
import { createFinaleApi, type ConfigReply, type FinaleApi } from './api'
import type { FinaleConfig, JudgeFinaleConfig, LoginResult } from './domain/types'
import { FinaleApiError } from './domain/types'
import { JudgeApp } from './JudgeFinale'
import { OperatorApp } from './OperatorFinale'
import '../round1/round1.css'
import './finale.css'

const KEY = 'fin-session'
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫']
const MAX_PIN = 8
const MIN_PIN = 4

const load = (): LoginResult | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') } catch { return null } }
const save = (s: LoginResult | null) => { try { if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY) } catch { /* private mode */ } }

export default function FinaleApp({ api: given }: { api?: FinaleApi } = {}) {
  const [base] = useState<FinaleApi>(() => given ?? createFinaleApi())
  const [session, setSession] = useState<LoginResult | null>(load)
  const [conf, setConf] = useState<ConfigReply | null>(null)
  const api = useMemo(() => (session ? base.withToken(session.token) : base), [base, session])
  const login = useCallback((s: LoginResult | null) => { save(s); setSession(s); if (!s) setConf(null) }, [])

  useEffect(() => {
    if (!session) return
    let live = true
    const get = () => api.config().then((c) => { if (live) setConf((cur) => (cur && cur.version === c.version ? cur : c)) })
      .catch((e) => { if (e instanceof FinaleApiError && e.status === 401) login(null) })
    const first = setTimeout(() => void get(), 0)
    const t = setInterval(() => void get(), 30_000)
    return () => { live = false; clearTimeout(first); clearInterval(t) }
  }, [api, session, login])

  if (!session) return <Login api={base} onLogin={login} />
  if (!conf) return <div className="screen r1 fin"><p className="muted">Loading…</p></div>
  if (session.role === 'admin') return <OperatorApp api={api} cfg={conf.config as FinaleConfig} onLogout={() => login(null)} />
  return <JudgeApp api={api} judge={session.judge!} cfg={conf.config as JudgeFinaleConfig} onLogout={() => login(null)} />
}

function Login({ api, onLogin }: { api: FinaleApi; onLogin: (s: LoginResult) => void }) {
  const [pub, setPub] = useState<{ eventName: string; title: string } | null>(null)
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { let live = true; void api.publicConfig().then((p) => { if (live) setPub(p) }).catch(() => undefined); return () => { live = false } }, [api])
  const press = (k: string) => { setError(''); if (k === '⌫') setPin(pin.slice(0, -1)); else if (k && pin.length < MAX_PIN) setPin(pin + k) }
  const submit = async () => {
    setBusy(true)
    try { onLogin(await api.login(pin)) } catch (e) {
      setError(e instanceof FinaleApiError ? (e.status === 401 ? 'Wrong PIN' : e.message) : 'Cannot reach the server. Check the connection and try again.')
      setPin('')
    } finally { setBusy(false) }
  }
  return (
    <div className="screen r1 fin">
      <header className="header"><div className="hero"><span className="eyebrow">{pub?.eventName ?? 'AWS CendekiAwan 2026'}</span><h1>{pub?.title ?? 'Grand Finale scorecard'}</h1></div></header>
      <form className="login" onSubmit={(e) => { e.preventDefault(); if (pin.length >= MIN_PIN) void submit() }}>
        <h2 className="section-title">Enter your PIN</h2>
        <div className="pin-dots" aria-label={`${pin.length} digits entered`}>{Array.from({ length: Math.max(6, pin.length) }, (_, i) => <span key={i} className={i < pin.length ? 'dot on' : 'dot'} />)}</div>
        {error && <p className="banner" role="alert">{error}</p>}
        <div className="pinpad">{KEYS.map((k, i) => <button type="button" key={i} className="pin-key" disabled={!k || busy} aria-label={k === '⌫' ? 'Delete' : k} onClick={() => press(k)}>{k}</button>)}</div>
        <button className="primary" type="submit" disabled={pin.length < MIN_PIN || busy}>{busy ? 'Checking…' : 'Log in'}</button>
      </form>
    </div>
  )
}
