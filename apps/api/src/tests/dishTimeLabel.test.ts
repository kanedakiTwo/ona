/**
 * Reenfoque (2026-12-11): a menu dish's card says the cook's own time first
 * (`workTotalLabel` / `dishTimeLabel` in packages/shared/src/types/cookingTime.ts).
 * A household with «Lo mínimo» read «45 min» on a baked salmon that is 5
 * minutes of work. The browser check is apps/web/e2e/menu-dish-work-time.spec.ts.
 */
import { describe, expect, it } from 'vitest'
import { dishTimeLabel, workTotalLabel } from '@ona/shared'

describe('a dish time on the menu card', () => {
  it('total equal to the work, or at most 5 minutes more: one time', () => {
    expect(workTotalLabel(12, 12)).toBe('12 min')
    expect(workTotalLabel(12, 17)).toBe('12 min')
    expect(workTotalLabel(12, null)).toBe('12 min')
  })

  it('total more than 5 minutes over the work: both', () => {
    expect(workTotalLabel(5, 45)).toBe('5 min tuyos · 45 en total')
    expect(workTotalLabel(12, 18)).toBe('12 min tuyos · 18 en total')
    expect(workTotalLabel(20, 90)).toBe('20 min tuyos · 1 h 30 min en total')
  })

  it('without the work: the total, as before', () => {
    expect(workTotalLabel(null, 45)).toBe('45 min')
    expect(workTotalLabel(null, 120)).toBe('2 h')
  })

  it('without either: nothing', () => {
    expect(workTotalLabel(null, null)).toBe('')
  })

  it('reads the work from activeTime, else prepTime, and the total from totalTime', () => {
    expect(dishTimeLabel({ activeTime: 5, prepTime: 10, totalTime: 45 })).toBe('5 min tuyos · 45 en total')
    expect(dishTimeLabel({ prepTime: 10, totalTime: 45 })).toBe('10 min tuyos · 45 en total')
    expect(dishTimeLabel({ totalTime: 30 })).toBe('30 min')
    expect(dishTimeLabel({})).toBe('')
  })
})
