// Google sign-in for the operator: verifies a Google Identity Services ID token on the server.
// No library: RS256 signature against Google's published keys (JWKS), then the claims that matter.
// The token itself is never logged or stored; a rejection says only that the sign-in failed.

import { createPublicKey, verify, type JsonWebKey } from 'node:crypto'
import { ApiError } from '../service'

const JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs'
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com']
const KEY_TTL_MS = 3600_000

type Jwk = JsonWebKey & { kid?: string }
export type GoogleKeys = () => Promise<Jwk[]>

let cache: { at: number; keys: Jwk[] } | undefined
/** Google's signing keys, cached for an hour. A failure to reach Google is a 503, never a pass. */
export const googleKeys: GoogleKeys = async () => {
  if (cache && Date.now() - cache.at < KEY_TTL_MS) return cache.keys
  try {
    const res = await fetch(JWKS_URL)
    if (!res.ok) throw new Error(String(res.status))
    const keys = ((await res.json()) as { keys?: Jwk[] }).keys ?? []
    cache = { at: Date.now(), keys }
    return keys
  } catch {
    throw new ApiError(503, 'sso_unavailable', 'Google sign-in is not reachable right now. Use the operator PIN.')
  }
}

const reject = () => new ApiError(401, 'sso_failed', 'Google sign-in failed')

export interface GoogleRules { clientId: string; domain: string; now: number; keys: GoogleKeys }

/** Returns the verified email, or throws 401 sso_failed. Checks: RS256 signature, iss, aud, exp, email_verified, hd and email domain. */
export async function verifyGoogleIdToken(token: unknown, r: GoogleRules): Promise<{ email: string }> {
  if (typeof token !== 'string' || token.length > 4096) throw reject()
  const parts = token.split('.')
  if (parts.length !== 3) throw reject()
  let header: { alg?: string; kid?: string }
  let p: Record<string, unknown>
  try {
    header = JSON.parse(Buffer.from(parts[0], 'base64url').toString())
    p = JSON.parse(Buffer.from(parts[1], 'base64url').toString())
  } catch { throw reject() }
  if (header.alg !== 'RS256' || !header.kid) throw reject()
  const jwk = (await r.keys()).find((k) => k.kid === header.kid)
  if (!jwk) throw reject()
  let ok = false
  try { ok = verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(parts[2], 'base64url')) } catch { ok = false }
  if (!ok) throw reject()
  const domain = r.domain.toLowerCase()
  const email = typeof p.email === 'string' ? p.email.toLowerCase() : ''
  if (!ISSUERS.includes(p.iss as string)) throw reject()
  if (!r.clientId || p.aud !== r.clientId) throw reject()
  if (typeof p.exp !== 'number' || p.exp * 1000 <= r.now) throw reject()
  if (p.email_verified !== true) throw reject()
  if (!domain || !email.endsWith(`@${domain}`) || p.hd !== domain) throw reject()
  return { email }
}
