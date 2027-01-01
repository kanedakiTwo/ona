/**
 * «Continuar con Google» (PRO-1503): checks the ID token that Google Identity
 * Services gives the browser. It is a JWT signed by Google (RS256) whose public
 * keys are published at GOOGLE_CERTS_URL; no client secret is involved and no
 * new dependency: `jsonwebtoken` verifies it with the key turned into a
 * KeyObject by node:crypto.
 *
 * Only an account Google vouches for gets through: right audience (our client
 * id), Google as issuer, not expired, and `email_verified`.
 */
import { createPublicKey, type KeyObject } from 'node:crypto'
import jwt from 'jsonwebtoken'

export const GOOGLE_CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs'
const ISSUERS: [string, string] = ['https://accounts.google.com', 'accounts.google.com']
const KEYS_TTL_MS = 60 * 60 * 1000

export interface GoogleIdentity {
  /** Google's stable id for the person (`sub`): what links the account. */
  sub: string
  /** Trimmed and lowercased, like `registerSchema` does. */
  email: string
  givenName: string | null
  name: string | null
}

export type GoogleTokenError = 'invalid' | 'unverified_email'

type Jwk = JsonWebKey & { kid?: string }
export type FetchKeys = () => Promise<Jwk[]>

export async function fetchGoogleKeys(): Promise<Jwk[]> {
  const r = await fetch(GOOGLE_CERTS_URL, { signal: AbortSignal.timeout(5000) })
  if (!r.ok) throw new Error(`google certs ${r.status}`)
  const body = (await r.json()) as { keys?: Jwk[] }
  return Array.isArray(body.keys) ? body.keys : []
}

/** Google's keys, cached for an hour; an unknown `kid` refreshes them once. */
export function googleKeyStore(fetchKeys: FetchKeys = fetchGoogleKeys, now: () => number = Date.now) {
  let cache: { at: number; keys: Map<string, KeyObject> } | null = null
  async function load(): Promise<Map<string, KeyObject>> {
    const keys = new Map<string, KeyObject>()
    for (const k of await fetchKeys()) {
      if (k.kid && k.kty === 'RSA') keys.set(k.kid, createPublicKey({ key: k, format: 'jwk' }))
    }
    cache = { at: now(), keys }
    return keys
  }
  return async function keyFor(kid: string): Promise<KeyObject | null> {
    const fresh = cache && now() - cache.at < KEYS_TTL_MS ? cache.keys : await load()
    if (fresh.has(kid)) return fresh.get(kid)!
    // Google rotates its keys: one reload when the cached ones don't know this kid.
    if (cache && cache.keys === fresh && now() - cache.at > 1000) return (await load()).get(kid) ?? null
    return null
  }
}

const defaultKeyFor = googleKeyStore()

export async function verifyGoogleIdToken(
  credential: string,
  clientId: string,
  keyFor: (kid: string) => Promise<KeyObject | null> = defaultKeyFor,
): Promise<{ ok: true; identity: GoogleIdentity } | { ok: false; error: GoogleTokenError }> {
  const decoded = jwt.decode(credential, { complete: true })
  const kid = decoded && typeof decoded === 'object' ? decoded.header?.kid : undefined
  if (!kid || decoded?.header.alg !== 'RS256') return { ok: false, error: 'invalid' }
  let key: KeyObject | null
  try {
    key = await keyFor(kid)
  } catch {
    return { ok: false, error: 'invalid' }
  }
  if (!key) return { ok: false, error: 'invalid' }
  let claims: jwt.JwtPayload
  try {
    claims = jwt.verify(credential, key, { algorithms: ['RS256'], audience: clientId, issuer: ISSUERS }) as jwt.JwtPayload
  } catch {
    return { ok: false, error: 'invalid' }
  }
  const email = typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : ''
  if (typeof claims.sub !== 'string' || !claims.sub || !email) return { ok: false, error: 'invalid' }
  if (claims.email_verified !== true && claims.email_verified !== 'true') return { ok: false, error: 'unverified_email' }
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
  return { ok: true, identity: { sub: claims.sub, email, givenName: text(claims.given_name), name: text(claims.name) } }
}

/**
 * What to do with a Google identity, from the accounts found by its `sub` and
 * by its email. Pure, so the rules are tested without a database.
 */
export type GoogleAccountStep =
  | { step: 'login'; userId: string; link: boolean }
  | { step: 'other_google' }
  | { step: 'suspended' }
  | { step: 'needs_age' }
  | { step: 'create' }

interface Found {
  id: string
  googleSub: string | null
  suspendedAt: Date | string | null
}

export function googleAccountStep(
  sub: string,
  bySub: Found | null,
  byEmail: Found | null,
  ageConfirmed: boolean,
): GoogleAccountStep {
  const account = bySub ?? byEmail
  if (account) {
    // The email's account is already joined to another Google account: never swap it silently.
    if (!bySub && account.googleSub && account.googleSub !== sub) return { step: 'other_google' }
    if (account.suspendedAt) return { step: 'suspended' }
    return { step: 'login', userId: account.id, link: !account.googleSub }
  }
  return ageConfirmed ? { step: 'create' } : { step: 'needs_age' }
}

/**
 * «Tu nombre» for an account made with Google: the first name (3 to 30
 * characters, like `registerSchema`), else the full name, else the part of the
 * email before the @; «Ana», then «Ana 2», «Ana 3»… when taken.
 */
export function googleUsernameCandidates(identity: Pick<GoogleIdentity, 'givenName' | 'name' | 'email'>): string[] {
  const fit = (s: string | null) => (s ? s.replace(/\s+/g, ' ').trim().slice(0, 26).trim() : '')
  let base = [identity.givenName, identity.name, identity.email.split('@')[0]].map(fit).find((s) => s.length >= 3)
  if (!base) base = `${fit(identity.givenName) || fit(identity.email.split('@')[0]) || 'hogar'}-casa`.slice(0, 26)
  return [base, ...Array.from({ length: 49 }, (_, i) => `${base} ${i + 2}`)]
}
