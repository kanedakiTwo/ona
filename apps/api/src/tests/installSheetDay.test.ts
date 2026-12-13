/**
 * Reenfoque (2026-12-11; specs/pwa.md): «Añade Mimoia a tu inicio» never on
 * the day a household first reaches its menu (it came right after the
 * «Primeros pasos» guide), only from the day after. Pure gate of
 * apps/web/src/lib/pwa/installPrompt.ts.
 */
import { describe, expect, it } from 'vitest'
import { localDay, pastFirstMenuDay } from '../../../web/src/lib/pwa/installPrompt'

describe('the install sheet waits for the day after the first menu', () => {
  it('not the same day, yes the next one and later', () => {
    expect(pastFirstMenuDay('2026-12-11', '2026-12-11')).toBe(false)
    expect(pastFirstMenuDay('2026-12-11', '2026-12-12')).toBe(true)
    expect(pastFirstMenuDay('2026-11-30', '2027-01-02')).toBe(true)
  })

  it('without a first day (never reached /menu here) or with junk, not yet', () => {
    expect(pastFirstMenuDay(null, '2026-12-12')).toBe(false)
    expect(pastFirstMenuDay('ayer', '2026-12-12')).toBe(false)
  })

  it('the day is the local calendar day', () => {
    expect(localDay(new Date(2026, 11, 3, 23, 59))).toBe('2026-12-03')
  })
})
