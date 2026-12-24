/**
 * PRO-1505 (specs/auth.md): the /register form speaks Spanish under each field
 * and never shows the API's «Validation failed» (apps/web/src/lib/registerErrors.ts).
 */
import { describe, expect, it } from 'vitest'
import {
  REGISTER_PASSWORD_HINT,
  registerErrorView,
  registerFieldErrors,
} from '../../../web/src/lib/registerErrors'

const ok = { username: 'Carmen', email: 'carmen@example.com', password: 'secreta1' }

/** What `apiFetch` throws for a non-2xx (same shape as `ApiError`). */
function apiError(status: number, body: Record<string, unknown>, code?: string) {
  return Object.assign(new Error(String(body.error ?? '')), { status, code, body })
}

describe('registerFieldErrors (before sending)', () => {
  it('nothing to say when every field is fine', () => {
    expect(registerFieldErrors(ok)).toEqual({})
  })

  it('a 3-character password says how many it needs and how many are missing', () => {
    expect(registerFieldErrors({ ...ok, password: 'abc' })).toEqual({
      password: 'La contraseña necesita al menos 6 caracteres: te faltan 3.',
    })
    expect(registerFieldErrors({ ...ok, password: 'abcde' }).password).toBe(
      'La contraseña necesita al menos 6 caracteres: te falta 1.',
    )
  })

  it('an email without @ or without its end', () => {
    expect(registerFieldErrors({ ...ok, email: 'carmen' }).email).toMatch(/^Ese correo no parece completo: le falta la @/)
    expect(registerFieldErrors({ ...ok, email: 'carmen@example' }).email).toMatch(/^Ese correo no parece completo/)
    expect(registerFieldErrors({ ...ok, email: ' carmen@example.com ' })).toEqual({})
  })

  it('a name too short or too long', () => {
    expect(registerFieldErrors({ ...ok, username: 'Yo' }).username).toBe('Tu nombre necesita al menos 3 caracteres: te falta 1.')
    expect(registerFieldErrors({ ...ok, username: 'x'.repeat(31) }).username).toBe('Tu nombre puede tener como mucho 30 caracteres.')
  })

  it('the hint under the password', () => {
    expect(REGISTER_PASSWORD_HINT).toBe('Al menos 6 caracteres.')
  })
})

describe('registerErrorView (what the API answered)', () => {
  it('a 400 with `details` is shown in Spanish under the field, never «Validation failed»', () => {
    const err = apiError(400, {
      error: 'Validation failed',
      details: { password: ['String must contain at least 6 character(s)'] },
    })
    const view = registerErrorView(err, { ...ok, password: 'abc' })
    expect(view).toEqual({ fields: { password: 'La contraseña necesita al menos 6 caracteres: te faltan 3.' }, message: null })
    expect(JSON.stringify(view)).not.toMatch(/Validation failed|String must/)
  })

  it('a 400 on a field the form found fine still says it in Spanish', () => {
    const err = apiError(400, { error: 'Validation failed', details: { email: ['Invalid email'] } })
    expect(registerErrorView(err, ok)).toEqual({ fields: { email: 'Revisa el correo: así no nos vale.' }, message: null })
  })

  it('a 400 without known fields: a Spanish message, not the English one', () => {
    expect(registerErrorView(apiError(400, { error: 'Validation failed', details: { ageConfirmed: ['x'] } }), ok).message).toBe(
      'Para usar Mimoia tienes que tener 14 años o más.',
    )
    expect(registerErrorView(apiError(400, { error: 'Validation failed', details: {} }), ok).message).toMatch(/^No hemos podido crear tu cuenta/)
  })

  it('name already used goes under the name', () => {
    const msg = 'Ese nombre de usuario ya lo usa otra persona. Prueba con otro.'
    expect(registerErrorView(apiError(409, { error: msg, code: 'USERNAME_TAKEN' }, 'USERNAME_TAKEN'), ok)).toEqual({
      fields: { username: msg },
      message: null,
    })
  })

  it('too many attempts keeps the API Spanish text', () => {
    const msg = 'Demasiados registros desde esta red. Inténtalo más tarde.'
    expect(registerErrorView(apiError(429, { error: msg, code: 'RATE_LIMITED' }, 'RATE_LIMITED'), ok).message).toBe(msg)
  })

  it('network and server failures, in Spanish', () => {
    expect(registerErrorView(new TypeError('Failed to fetch'), ok).message).toMatch(/^No hemos podido conectar/)
    expect(registerErrorView(new TypeError('Load failed'), ok).message).toMatch(/^No hemos podido conectar/)
    expect(registerErrorView(apiError(500, { error: 'Internal server error' }), ok).message).toMatch(/^Algo ha fallado de nuestro lado/)
    expect(registerErrorView(apiError(404, { error: 'Request failed: 404' }), ok).message).toMatch(/^No hemos podido crear tu cuenta/)
  })
})
