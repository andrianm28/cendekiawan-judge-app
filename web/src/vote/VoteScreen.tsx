// Projector screen (/?screen=vote): the one QR code, whether voting is open, and the total vote count. No per-team numbers.
import { useEffect, useState } from 'react'
import { useEvent } from '../event/context'
import { QrCode } from '../ui/QrCode'
import './vote.css'
import { VoteApi, voteUrl, type PublicVote } from './voteApi'

const LABEL = { draft: 'Voting opens soon', open: 'Voting is open', closed: 'Voting is closed' } as const

export function VoteScreen() {
  const ev = useEvent()
  const [data, setData] = useState<Pick<PublicVote, 'status' | 'total'> | null>(null)
  const [offline, setOffline] = useState(false)
  useEffect(() => {
    const api = new VoteApi()
    const load = () => api.public().then((d) => { setData({ status: d.status, total: d.total }); setOffline(false) }).catch(() => setOffline(true))
    void load()
    const t = setInterval(() => void load(), 4000)
    return () => clearInterval(t)
  }, [])
  const url = voteUrl()
  return (
    <div className="vote-screen">
      {ev.brand.logo && <img src={ev.brand.logo} alt={ev.brand.logoAlt} className="vote-screen-logo" />}
      <h1>People's Choice</h1>
      <p className="vote-screen-status" data-status={data?.status ?? 'draft'}>{data ? LABEL[data.status] : '…'}</p>
      {data?.status !== 'closed' && (
        <>
          <QrCode value={url} className="vote-screen-qr" />
          <p className="vote-screen-url">Scan to vote · {url.replace(/^https?:\/\//, '')}</p>
        </>
      )}
      <p className="vote-screen-total">{data ? `${data.total} ${data.total === 1 ? 'vote' : 'votes'}` : ''}</p>
      {offline && <p className="vote-screen-off">Connection lost. Retrying…</p>}
    </div>
  )
}
