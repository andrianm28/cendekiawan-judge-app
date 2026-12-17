// Shared voting state for the public pages (/?vote=1 list and /?team=<id> single team): the poll, the voter's
// affiliation answer, codes and the cast call. The rules (one vote, own team refused) are enforced by the server.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { VoteApi, VoteError, type PublicVote } from './voteApi'

export const NONE = 'none'
const AFF_KEY = 'cv_aff'

export function useVoting() {
  const api = useMemo(() => new VoteApi(), [])
  const [data, setData] = useState<PublicVote | null>(null)
  const [offline, setOffline] = useState(false)
  const [aff, setAff] = useState(() => { try { return localStorage.getItem(AFF_KEY) ?? '' } catch { return '' } })
  const [joinCode, setJoinCode] = useState('')
  const [voteCode, setVoteCode] = useState('')
  const [confirm, setConfirm] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const ready = useRef(false)

  const refresh = useCallback(async () => {
    try {
      if (!ready.current) { await api.ensureToken(); ready.current = true }
      setData(await api.public())
      setOffline(false)
    } catch { setOffline(true) }
  }, [api])

  useEffect(() => {
    void refresh()
    const t = setInterval(() => void refresh(), 10000)
    return () => clearInterval(t)
  }, [refresh])

  const pickAff = (v: string) => {
    setAff(v); setConfirm(null); setError('')
    try { localStorage.setItem(AFF_KEY, v) } catch { /* not kept */ }
  }

  const vote = async (teamId: string) => {
    if (busy) return
    setBusy(true); setError('')
    try {
      await api.cast({ teamId, affiliation: aff, ...(joinCode ? { joinCode } : {}), ...(voteCode ? { voteCode } : {}) })
      setConfirm(null)
    } catch (e) {
      setConfirm(null)
      setError(e instanceof VoteError ? e.message : 'No connection. Your vote was not counted. Try again.')
    } finally {
      setBusy(false)
      void refresh()
    }
  }

  return { data, offline, aff, pickAff, joinCode, setJoinCode, voteCode, setVoteCode, confirm, setConfirm, busy, error, setError, vote }
}
export type Voting = ReturnType<typeof useVoting>
