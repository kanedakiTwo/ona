/**
 * PRO-1351: a sign-up with a username or email that already has an account
 * says which, in Spanish (the route only asks past the closed-beta gate; the
 * «same 403 with or without an account» half is in e2e closed-beta.spec.ts).
 */
import { describe, expect, it } from 'vitest'
import { REGISTER_EMAIL_TAKEN, REGISTER_USERNAME_TAKEN, registerConflict } from '../services/registerConflict.js'

const wanted = { username: 'laura', email: 'hogar.laura@example.com' }

describe('registerConflict', () => {
  it('nothing found → no conflict', () => {
    expect(registerConflict([], wanted)).toBeNull()
  })

  it('the email has an account (whatever its capitals) → EMAIL_TAKEN, in Spanish', () => {
    const r = registerConflict([{ username: 'otra', email: 'Hogar.Laura@example.com' }], wanted)
    expect(r).toBe(REGISTER_EMAIL_TAKEN)
    expect(r?.error).toMatch(/^Ya hay una cuenta con este email/)
  })

  it('only the username is taken → USERNAME_TAKEN', () => {
    const r = registerConflict([{ username: 'laura', email: 'otra@example.com' }], wanted)
    expect(r).toBe(REGISTER_USERNAME_TAKEN)
    expect(r?.error).toMatch(/nombre de usuario/)
  })

  it('both, in two accounts → the email (it has the way in)', () => {
    const found = [
      { username: 'laura', email: 'otra@example.com' },
      { username: 'otra', email: 'hogar.laura@example.com' },
    ]
    expect(registerConflict(found, wanted)).toBe(REGISTER_EMAIL_TAKEN)
  })
})
