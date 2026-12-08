// Turn a team's https link into something the app can show in place: a video player, a PDF or a hosted
// preview frame. Pure. Anything not recognised returns kind 'none', and the UI shows only the
// open-in-new-tab link. Only https links are accepted (the same rule as the import).
// shortcut: hosts are matched by name, so a new video host needs a line here; a link the host refuses to
// frame still gets the open-in-new-tab fallback.

export type EmbedKind = 'frame' | 'video' | 'pdf' | 'none'
export interface Embed {
  kind: EmbedKind
  /** What to load: the frame URL, the media file or the PDF. '' for 'none'. */
  src: string
  /** Which host rule matched, for display and tests. */
  host: 'youtube' | 'drive' | 'vimeo' | 'slides' | 'file' | 'other'
}

const NONE: Embed = { kind: 'none', src: '', host: 'other' }
const ID = /^[\w-]{5,}$/
const VIDEO_EXT = /\.(mp4|m4v|webm|mov|ogv)$/i
const PDF_EXT = /\.pdf$/i

function parse(url: string): URL | null {
  try {
    const u = new URL(url.trim())
    return u.protocol === 'https:' && !u.username && !u.password ? u : null
  } catch { return null }
}
const bareHost = (u: URL) => u.hostname.toLowerCase().replace(/^(www|m)\./, '')

/** The Drive file id of /file/d/ID/..., /open?id=ID or /uc?id=ID links. */
function drive(u: URL): string | null {
  const m = /^\/file\/d\/([\w-]{5,})/.exec(u.pathname)
  const id = m?.[1] ?? (['/open', '/uc'].includes(u.pathname) ? u.searchParams.get('id') : null)
  return id && ID.test(id) ? id : null
}

/** The embeddable form of a demo-video link: YouTube, Google Drive, Vimeo or a direct video file. */
export function videoEmbed(url: string): Embed {
  const u = parse(url)
  if (!u) return NONE
  const h = bareHost(u)
  if (h === 'youtube.com' || h === 'youtube-nocookie.com' || h === 'youtu.be') {
    const parts = u.pathname.split('/').filter(Boolean)
    const id = h === 'youtu.be' ? parts[0] : u.searchParams.get('v') ?? (['embed', 'shorts', 'live', 'v'].includes(parts[0]) ? parts[1] : undefined)
    if (!id || !ID.test(id)) return NONE
    const t = u.searchParams.get('t') ?? ''
    return { kind: 'frame', src: `https://www.youtube-nocookie.com/embed/${id}${/^\d+$/.test(t) ? `?start=${t}` : ''}`, host: 'youtube' }
  }
  if (h === 'drive.google.com') {
    const id = drive(u)
    return id ? { kind: 'frame', src: `https://drive.google.com/file/d/${id}/preview`, host: 'drive' } : NONE
  }
  if (h === 'vimeo.com' || h === 'player.vimeo.com') {
    const parts = u.pathname.split('/').filter(Boolean)
    const i = h === 'player.vimeo.com' ? parts.indexOf('video') + 1 : 0
    const id = parts[i]
    if (!id || !/^\d+$/.test(id)) return NONE
    // An unlisted video carries a hash: /123456/abcdef or ?h=abcdef.
    const hash = u.searchParams.get('h') ?? (/^[0-9a-f]+$/i.test(parts[i + 1] ?? '') ? parts[i + 1] : '')
    return { kind: 'frame', src: `https://player.vimeo.com/video/${id}${hash && /^[\w]+$/.test(hash) ? `?h=${hash}` : ''}`, host: 'vimeo' }
  }
  if (VIDEO_EXT.test(u.pathname)) return { kind: 'video', src: u.href, host: 'file' }
  return NONE
}

/** The embeddable form of a deck link: a PDF file, a Google Drive file or a Google Slides deck. */
export function deckEmbed(url: string): Embed {
  const u = parse(url)
  if (!u) return NONE
  const h = bareHost(u)
  if (h === 'drive.google.com') {
    const id = drive(u)
    return id ? { kind: 'frame', src: `https://drive.google.com/file/d/${id}/preview`, host: 'drive' } : NONE
  }
  if (h === 'docs.google.com') {
    const m = /^\/presentation\/d\/([\w-]{5,})/.exec(u.pathname)
    return m ? { kind: 'frame', src: `https://docs.google.com/presentation/d/${m[1]}/embed`, host: 'slides' } : NONE
  }
  if (PDF_EXT.test(u.pathname)) return { kind: 'pdf', src: u.href, host: 'file' }
  return NONE
}
