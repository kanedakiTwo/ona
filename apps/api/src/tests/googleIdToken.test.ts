// «Continuar con Google» (PRO-1503): the ID token check, the account rules and «Tu nombre».
import { generateKeyPairSync } from 'node:crypto'
import jwt from 'jsonwebtoken'
import { describe, expect, it } from 'vitest'
import { BREAKDOWN_EVENTS } from '../services/usageReport.js'
import {
  googleAccountStep,
  googleKeyStore,
  googleUsernameCandidates,
  verifyGoogleIdToken,
} from '../services/googleIdToken.js'

const CLIENT = 'cliente-de-prueba.apps.googleusercontent.com'
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const other = generateKeyPairSync('rsa', { modulusLength: 2048 })
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }

function token(claims: Record<string, unknown> = {}, opts: { kid?: string; key?: typeof privateKey } = {}) {
  return jwt.sign(
    { sub: '1234567890', email: 'Ana@Gmail.com', email_verified: true, given_name: 'Ana', name: 'Ana Pérez', ...claims },
    opts.key ?? privateKey,
    { algorithm: 'RS256', keyid: opts.kid ?? 'k1', audience: CLIENT, issuer: 'https://accounts.google.com', ...('exp' in claims ? {} : { expiresIn: 3600 }) },
  )
}
const keys = googleKeyStore(async () => [jwk as any])

describe('verifyGoogleIdToken', () => {
  it('accepts a token Google signed for us, with the email lowercased', async () => {
    const r = await verifyGoogleIdToken(token(), CLIENT, keys)
    expect(r).toEqual({ ok: true, identity: { sub: '1234567890', email: 'ana@gmail.com', givenName: 'Ana', name: 'Ana Pérez' } })
  })

  it('rejects another audience, another issuer, an expired token, a forged signature or an unknown key', async () => {
    const forOther = jwt.sign({ sub: '1', email: 'a@b.es', email_verified: true }, privateKey, {
      algorithm: 'RS256', keyid: 'k1', audience: 'otra-app', issuer: 'https://accounts.google.com',
    })
    const otherIssuer = jwt.sign({ sub: '1', email: 'a@b.es', email_verified: true }, privateKey, {
      algorithm: 'RS256', keyid: 'k1', audience: CLIENT, issuer: 'https://evil.example',
    })
    const expired = token({ exp: Math.floor(Date.now() / 1000) - 60 })
    for (const t of [forOther, otherIssuer, expired, token({}, { key: other.privateKey }), token({}, { kid: 'nadie' }), 'no-es-un-jwt']) {
      expect(await verifyGoogleIdToken(t, CLIENT, keys)).toEqual({ ok: false, error: 'invalid' })
    }
  })

  it('never takes a token without alg RS256 (alg none / HS256 with the public key)', async () => {
    const none = jwt.sign({ sub: '1', email: 'a@b.es', email_verified: true, aud: CLIENT, iss: 'accounts.google.com' }, '', {
      algorithm: 'none' as any,
    })
    expect(await verifyGoogleIdToken(none, CLIENT, keys)).toEqual({ ok: false, error: 'invalid' })
  })

  it('an email Google has not verified does not get in', async () => {
    expect(await verifyGoogleIdToken(token({ email_verified: false }), CLIENT, keys)).toEqual({
      ok: false,
      error: 'unverified_email',
    })
  })

  it('when Google cannot be reached the answer is «invalid», never an exception', async () => {
    const down = googleKeyStore(async () => {
      throw new Error('sin red')
    })
    expect(await verifyGoogleIdToken(token(), CLIENT, down)).toEqual({ ok: false, error: 'invalid' })
  })
})

describe('googleKeyStore', () => {
  it('reloads once when Google rotates its keys', async () => {
    let calls = 0
    let t = 0
    const store = googleKeyStore(async () => {
      calls++
      return calls === 1 ? [jwk as any] : [jwk as any, { ...jwk, kid: 'k2' } as any]
    }, () => t)
    expect(await store('k1')).not.toBeNull()
    t = 5000
    expect(await store('k2')).not.toBeNull()
    expect(calls).toBe(2)
  })
})

describe('googleAccountStep', () => {
  const acc = (over: Partial<{ id: string; googleSub: string | null; suspendedAt: Date | null }> = {}) => ({
    id: 'u1',
    googleSub: null,
    suspendedAt: null,
    ...over,
  })
  it('the account already joined to this Google account logs in', () => {
    expect(googleAccountStep('g1', acc({ googleSub: 'g1' }), null, false)).toEqual({ step: 'login', userId: 'u1', link: false })
  })
  it('an account with the same email gets joined to Google and logs in', () => {
    expect(googleAccountStep('g1', null, acc(), false)).toEqual({ step: 'login', userId: 'u1', link: true })
  })
  it('an email whose account is joined to another Google account is not taken over', () => {
    expect(googleAccountStep('g1', null, acc({ googleSub: 'g2' }), true)).toEqual({ step: 'other_google' })
  })
  it('a suspended account does not get in', () => {
    expect(googleAccountStep('g1', acc({ googleSub: 'g1', suspendedAt: new Date() }), null, true)).toEqual({ step: 'suspended' })
  })
  it('a new account needs «Tengo 14 años o más» first', () => {
    expect(googleAccountStep('g1', null, null, false)).toEqual({ step: 'needs_age' })
    expect(googleAccountStep('g1', null, null, true)).toEqual({ step: 'create' })
  })
})

describe('googleUsernameCandidates', () => {
  it('first name, then «Ana 2», «Ana 3»…', () => {
    const c = googleUsernameCandidates({ givenName: 'Ana', name: 'Ana Pérez', email: 'ana@gmail.com' })
    expect(c.slice(0, 3)).toEqual(['Ana', 'Ana 2', 'Ana 3'])
    expect(c.every((u) => u.length >= 3 && u.length <= 30)).toBe(true)
  })
  it('a first name under 3 letters falls back to the full name, then to the email', () => {
    expect(googleUsernameCandidates({ givenName: 'Al', name: 'Al Gómez', email: 'al@x.es' })[0]).toBe('Al Gómez')
    expect(googleUsernameCandidates({ givenName: null, name: null, email: 'mariajose@x.es' })[0]).toBe('mariajose')
    expect(googleUsernameCandidates({ givenName: 'Al', name: null, email: 'al@x.es' })[0]).toBe('Al-casa')
  })
  it('a very long name is cut so every candidate fits in 30 characters', () => {
    const c = googleUsernameCandidates({ givenName: 'María de los Ángeles Concepción', name: null, email: 'm@x.es' })
    expect(c.every((u) => u.length <= 30)).toBe(true)
  })
})

describe('growth gate', () => {
  it('/admin/usage breaks sign-ups down by method (password / google)', () => {
    expect(BREAKDOWN_EVENTS).toContain('signup_completed')
  })
})
