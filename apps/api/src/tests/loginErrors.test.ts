/**
 * PRO-1553 (specs/auth.md): /login speaks Spanish and never shows the API's
 * «Invalid credentials» (apps/web/src/lib/loginErrors.ts), with the same map
 * as the sign-up (PRO-1505).
 */
import { describe, expect, it } from 'vitest'
import { LOGIN_WRONG, loginErrorMessage } from '../../../web/src/lib/loginErrors'

/** What `apiFetch` throws for a non-2xx (same shape as `ApiError`). */
function apiError(status: number, error: string, code?: string) {
  return Object.assign(new Error(error), { status, code, body: { error, code } })
}

describe('loginErrorMessage', () => {
  it('a 401 says it in Spanish, the same whether the account exists or not', () => {
    expect(loginErrorMessage(apiError(401, 'Invalid credentials'))).toBe(LOGIN_WRONG)
    expect(LOGIN_WRONG).not.toMatch(/invalid|credentials|no existe|no tiene cuenta/i)
  })

  it('too many attempts keeps the API Spanish text, or says it in Spanish', () => {
    expect(loginErrorMessage(apiError(429, 'Demasiados intentos de inicio de sesión. Espera unos minutos.', 'RATE_LIMITED'))).toBe(
      'Demasiados intentos de inicio de sesión. Espera unos minutos.',
    )
    expect(loginErrorMessage(apiError(429, 'Request failed: 429'))).toMatch(/^Demasiados intentos/)
  })

  it('no connection and our own failures, as in the sign-up', () => {
    expect(loginErrorMessage(new TypeError('Failed to fetch'))).toMatch(/^No hemos podido conectar con Mimoia/)
    expect(loginErrorMessage(apiError(500, 'Internal server error'))).toMatch(/^Algo ha fallado de nuestro lado/)
  })

  it('a 400 asks for both fields, a suspended account keeps its Spanish text', () => {
    expect(loginErrorMessage(apiError(400, 'Validation failed'))).toBe('Escribe tu usuario o email y tu contraseña.')
    const suspended = 'Tu cuenta está suspendida. Contacta con el equipo de Mimoia si crees que es un error.'
    expect(loginErrorMessage(apiError(403, suspended, 'SUSPENDED'))).toBe(suspended)
  })

  it('never an English text', () => {
    for (const status of [401, 403, 404, 418]) {
      expect(loginErrorMessage(apiError(status, 'Invalid credentials'))).not.toMatch(/invalid|credentials/i)
    }
  })
})
