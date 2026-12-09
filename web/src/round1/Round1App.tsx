import { useEffect, useMemo, useState } from 'react'
import { Header } from '../ui/Header'
import { createApi, setRequestTimeout, type Round1Api } from './api'
import { ConfigContext } from './config'
import { withDefaults } from './domain/config'
import { defaultConfig, DEFAULT_TEXTS } from './domain/defaults'
import { fmt } from './domain/text'
import { JudgeApp } from './JudgeScreens'
import { HelpButton, Tour } from './Tour'
import { OperatorBoard } from './OperatorBoard'
import { GoogleButton } from './GoogleButton'
import { ApiError, type LoginResult, type PublicConfig, type StoredConfig } from './types'
import './round1.css'

// Technical constants: the device storage key and the pin pad layout.
const KEY = 'r1-session'
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫']
const MAX_PIN = 8
const MIN_PIN = 4

const loadSession = (): LoginResult | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') } catch { return null } }
const saveSession = (s: LoginResult | null) => { try { if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY) } catch { /* private mode */ } }

export default function Round1App() {
  const [base] = useState<Round1Api>(createApi)
  const [session, setSession] = useState<LoginResult | null>(loadSession)
  const [stored, setStored] = useState<StoredConfig | null>(null)
  const api = useMemo(() => (session ? base.withToken(session.token) : base), [base, session])
  const login = (s: LoginResult | null) => { saveSession(s); setSession(s) }

  // Load the configuration after login and keep it fresh (a judge's device picks up the operator's edits).
  const refreshMs = stored?.config.timing.tokenCheckMs ?? defaultConfig().timing.tokenCheckMs
  useEffect(() => {
    if (!session) return
    let live = true
    const load = () => { void api.config().then((c) => { if (live) setStored((cur) => (cur && cur.version === c.version ? cur : c)) }).catch((e) => { if (e instanceof ApiError && e.status === 401) login(null) }) }
    const first = setTimeout(load, 0)
    const t = setInterval(load, refreshMs)
    return () => { live = false; clearTimeout(first); clearInterval(t) }
  }, [api, session, refreshMs])
  useEffect(() => { if (stored) setRequestTimeout(stored.config.timing.requestTimeoutMs) }, [stored])

  const value = useMemo(() => ({ config: stored?.config ? withDefaults(stored.config) : defaultConfig(), version: stored?.version ?? 0 }), [stored])
  let screen
  if (!session) screen = <Login api={base} onLogin={login} />
  else if (!stored) screen = <div className="screen r1"><p className="muted">…</p></div>
  else if (session.role === 'admin') screen = <OperatorBoard api={api} onLogout={() => login(null)} onConfig={setStored} />
  else screen = <JudgeApp api={api} judge={session.judge!} onLogout={() => login(null)} />
  return <ConfigContext.Provider value={value}>{screen}</ConfigContext.Provider>
}

function Login({ api, onLogin }: { api: Round1Api; onLogin: (s: LoginResult) => void }) {
  const [pub, setPub] = useState<PublicConfig | null>(null)
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [touring, setTouring] = useState(false)
  useEffect(() => {
    let live = true
    void api.publicConfig().then((p) => { if (live) setPub(p) }).catch(() => { /* defaults stay */ })
    return () => { live = false }
  }, [api])
  const d = defaultConfig()
  const tx = { ...DEFAULT_TEXTS, ...pub?.texts }
  const press = (k: string) => {
    setError('')
    if (k === '⌫') setPin(pin.slice(0, -1))
    else if (k && pin.length < MAX_PIN) setPin(pin + k)
  }
  const submit = async () => {
    setBusy(true)
    try { onLogin(await api.login(pin)) } catch (e) {
      setError(e instanceof ApiError && e.status === 401 ? tx.wrongPin : e instanceof ApiError ? e.message : tx.unreachable)
      setPin('')
    } finally { setBusy(false) }
  }
  const eventName = pub?.eventName ?? d.eventName
  return (
    <div className="screen r1">
      <Header hero={<div className="hero"><span className="eyebrow">{eventName}</span><h1>{pub?.roundTitle ?? d.roundTitle}</h1><span className="sub">{pub?.subtitle ?? d.subtitle}</span></div>}>
        <div className="bar-title" />
        {d.tour.enabled && <HelpButton onClick={() => setTouring(true)} />}
      </Header>
      {touring && <Tour steps={d.tour.steps} onClose={() => setTouring(false)} />}
      <form className="login" onSubmit={(e) => { e.preventDefault(); if (pin.length >= MIN_PIN) void submit() }}>
        <h2 className="section-title">{tx.loginTitle}</h2>
        {tx.loginHint && <p className="muted small">{fmt(tx.loginHint, { event: eventName })}</p>}
        <div className="pin-dots" aria-label={`${pin.length} digits entered`}>
          {Array.from({ length: Math.max(pub?.pinLength ?? d.limits.pinLength, pin.length) }, (_, i) => <span key={i} className={i < pin.length ? 'dot on' : 'dot'} />)}
        </div>
        {error && <p className="banner" role="alert">{error}</p>}
        <div className="pinpad" data-tour="pin">
          {KEYS.map((k, i) => <button type="button" key={i} className="pin-key" disabled={!k || busy} aria-label={k === '⌫' ? tx.pinDelete : k} onClick={() => press(k)}>{k}</button>)}
        </div>
        <button className="primary" type="submit" disabled={pin.length < MIN_PIN || busy}>{busy ? tx.loginChecking : tx.loginButton}</button>
      </form>
      {pub?.googleClientId && (
        <div className="login r1-google">
          <p className="muted small">{tx.loginGoogleOr}</p>
          <GoogleButton clientId={pub.googleClientId} onCredential={(cred) => { setError(''); api.loginGoogle(cred).then(onLogin).catch(() => setError(tx.loginGoogleFailed)) }} />
        </div>
      )}
    </div>
  )
}
