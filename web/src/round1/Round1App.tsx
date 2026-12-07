import { useEffect, useState } from 'react'
import { Header } from '../ui/Header'
import { createApi, type Round1Api } from './api'
import { JudgeApp } from './JudgeScreens'
import { OperatorBoard } from './OperatorBoard'
import { ApiError, type LoginResult } from './types'
import './round1.css'

const KEY = 'r1-session'
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫']

const loadSession = (): LoginResult | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') } catch { return null } }
const saveSession = (s: LoginResult | null) => { try { if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY) } catch { /* private mode */ } }

export default function Round1App() {
  const [base] = useState<Round1Api>(createApi)
  const [session, setSession] = useState<LoginResult | null>(loadSession)
  const api = session ? base.withToken(session.token) : base
  const login = (s: LoginResult | null) => { saveSession(s); setSession(s) }

  if (!session) return <Login api={base} onLogin={login} />
  if (session.role === 'admin') return <OperatorBoard api={api} onLogout={() => login(null)} />
  return <JudgeGate api={api} session={session} onLogout={() => login(null)} />
}

/** A judge whose token stopped working is sent back to the PIN pad. */
function JudgeGate({ api, session, onLogout }: { api: Round1Api; session: LoginResult; onLogout: () => void }) {
  useEffect(() => {
    const t = setInterval(() => { void api.judgeState().catch((e) => { if (e instanceof ApiError && e.status === 401) onLogout() }) }, 30000)
    return () => clearInterval(t)
  }, [api, onLogout])
  return <JudgeApp api={api} judge={session.judge!} onLogout={onLogout} />
}

function Login({ api, onLogin }: { api: Round1Api; onLogin: (s: LoginResult) => void }) {
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const press = (k: string) => {
    setError('')
    if (k === '⌫') setPin(pin.slice(0, -1))
    else if (k && pin.length < 8) setPin(pin + k)
  }
  const submit = async () => {
    setBusy(true)
    try { onLogin(await api.login(pin)) } catch (e) {
      setError(e instanceof ApiError && e.status === 401 ? 'Wrong PIN. Try again.' : e instanceof ApiError ? e.message : 'Cannot reach the server. Check your connection and try again.')
      setPin('')
    } finally { setBusy(false) }
  }
  return (
    <div className="screen r1">
      <Header hero={<div className="hero"><span className="eyebrow">AWS CendekiAwan Bedrock AI Solution</span><h1>Round 1 judging</h1><span className="sub">Score your assigned entries at your own pace</span></div>} />
      <form className="login" onSubmit={(e) => { e.preventDefault(); if (pin.length >= 4) void submit() }}>
        <h2 className="section-title">Enter your PIN</h2>
        <div className="pin-dots" aria-label={`${pin.length} digits entered`}>
          {Array.from({ length: Math.max(6, pin.length) }, (_, i) => <span key={i} className={i < pin.length ? 'dot on' : 'dot'} />)}
        </div>
        {error && <p className="banner" role="alert">{error}</p>}
        <div className="pinpad">
          {KEYS.map((k, i) => <button type="button" key={i} className="pin-key" disabled={!k || busy} aria-label={k === '⌫' ? 'Delete' : k} onClick={() => press(k)}>{k}</button>)}
        </div>
        <button className="primary" type="submit" disabled={pin.length < 4 || busy}>{busy ? 'Checking…' : 'Log in'}</button>
      </form>
    </div>
  )
}
