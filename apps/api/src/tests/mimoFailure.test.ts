/**
 * Reenfoque (2026-12-11; specs/advisor.md): when Mimo's chat fails in the web
 * the household reads plain Spanish, never «No he podido responder: Internal
 * server error». Pure logic of apps/web/src/lib/mimoFailure.ts.
 */
import { describe, expect, it } from 'vitest'
import { MIMO_FAILURE_TEXT, mimoFailureText } from '../../../web/src/lib/mimoFailure'

describe('what the chat says when a turn fails', () => {
  it('a server error or no connection: the plain sentence', () => {
    expect(MIMO_FAILURE_TEXT).toBe('Ahora mismo no puedo contestar. Prueba otra vez en un momento.')
    expect(mimoFailureText({ status: 500, message: 'Internal server error' })).toBe(MIMO_FAILURE_TEXT)
    expect(mimoFailureText(new TypeError('Failed to fetch'))).toBe(MIMO_FAILURE_TEXT)
    expect(mimoFailureText(undefined)).toBe(MIMO_FAILURE_TEXT)
    expect(mimoFailureText({ status: 400, message: 'Internal server error' })).toBe(MIMO_FAILURE_TEXT)
  })

  it('a refusal the API words for the household is shown as is', () => {
    expect(mimoFailureText({ status: 403, message: 'No puedes usar el asistente de otro usuario.' })).toBe(
      'No puedes usar el asistente de otro usuario.',
    )
  })
})
