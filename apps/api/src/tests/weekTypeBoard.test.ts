/**
 * «Tu semana tipo» a pantalla completa (2026-12-12): the time goes per day
 * (Miguel, 12-dic), and by default it is what the household said in the
 * sign-up («¿Cómo te gusta cocinar?» → `time_available`); without an answer,
 * the menu's own default. The screen and the generator read the same rule
 * (`weekTimeBudgets`, `@ona/shared`), and a change of one day never moves
 * the others (`timeAvailableWithDay`). Plus what each cell of the board says.
 * The browser flow is apps/web/e2e/week-type-board.spec.ts.
 */
import { describe, expect, it } from 'vitest'
import { timeAvailableForChoice, timeAvailableWithDay, validateMemoryFactValue, weekTimeBudgets } from '@ona/shared'
import { weekTimeBudgets as generatorTimeBudgets } from '../services/onboardingPreferences.js'
import { DAY_TIME_CHOICES, dayTimeCell, offSlotText, slotDiners } from '../../../web/src/lib/weekTypeBoard'

const ALL = [0, 1, 2, 3, 4, 5, 6]

describe('the time of each day, by default', () => {
  it('is what the sign-up answered: «Lo mínimo» is 20 min of work every day', () => {
    const t = weekTimeBudgets(timeAvailableForChoice('lo_minimo'), {})
    expect(ALL.map((d) => t[d])).toEqual(ALL.map(() => ({ mode: 'activo', minutes: 20 })))
  })

  it('«Rápido» is 30 min in total Monday to Friday, and the weekend without a limit', () => {
    const t = weekTimeBudgets(timeAvailableForChoice('rapido'), {})
    expect([0, 1, 2, 3, 4].map((d) => t[d])).toEqual([0, 1, 2, 3, 4].map(() => ({ mode: 'total', minutes: 30 })))
    expect(t[5]).toBeUndefined()
    expect(t[6]).toBeUndefined()
  })

  it('«Sin prisa» is no limit any day, even for a household that once chose «Rapidez»', () => {
    expect(weekTimeBudgets(timeAvailableForChoice('sin_prisa'), { priority: 'quick' })).toEqual({})
  })

  it('without an answer, ours: no limit, or 30 min in total on weekdays for «Rapidez» / «Cocino poco»', () => {
    expect(weekTimeBudgets(undefined, {})).toEqual({})
    const quick = weekTimeBudgets(null, { priority: 'quick' })
    expect(Object.keys(quick).map(Number)).toEqual([0, 1, 2, 3, 4])
    expect(quick[0]).toEqual({ mode: 'total', minutes: 30 })
    expect(weekTimeBudgets(undefined, { cookingFreq: 'rarely' })[4]).toEqual({ mode: 'total', minutes: 30 })
  })

  it('the screen and the menu generator use the very same rule', () => {
    expect(generatorTimeBudgets).toBe(weekTimeBudgets)
  })
})

describe('changing the time of one day', () => {
  it('changes only that day and keeps the sign-up answer of the others', () => {
    const stored = timeAvailableForChoice('lo_minimo')
    const next = timeAvailableWithDay(stored, {}, 3, { mode: 'total', minutes: 60 })
    const t = weekTimeBudgets(next, {})
    expect(t[3]).toEqual({ mode: 'total', minutes: 60 })
    for (const d of [0, 1, 2, 4, 5, 6]) expect(t[d]).toEqual({ mode: 'activo', minutes: 20 })
    expect(validateMemoryFactValue('time_available', next).ok).toBe(true)
  })

  it('«Sin límite» leaves the day out', () => {
    const next = timeAvailableWithDay(timeAvailableForChoice('rapido'), {}, 0, null)
    expect(next).not.toHaveProperty('lunes')
    expect(weekTimeBudgets(next, {})[0]).toBeUndefined()
    expect(weekTimeBudgets(next, {})[1]).toEqual({ mode: 'total', minutes: 30 })
  })

  it('a household with no answer keeps our default on the other days (it is written out)', () => {
    const next = timeAvailableWithDay(undefined, { priority: 'quick' }, 5, { mode: 'activo', minutes: 20 })
    const t = weekTimeBudgets(next, { priority: 'quick' })
    expect([0, 1, 2, 3, 4].map((d) => t[d])).toEqual([0, 1, 2, 3, 4].map(() => ({ mode: 'total', minutes: 30 })))
    expect(t[5]).toEqual({ mode: 'activo', minutes: 20 })
    expect(t[6]).toBeUndefined()
    // Without «Rapidez», only that day gets a limit.
    expect(timeAvailableWithDay(undefined, {}, 2, { mode: 'total', minutes: 30 })).toEqual({ miercoles: { mode: 'total', minutes: 30 } })
  })

  it('reads the old shape Mimo still writes (plain minutes = total)', () => {
    const next = timeAvailableWithDay({ lunes: 45 }, {}, 1, { mode: 'activo', minutes: 20 })
    expect(next).toEqual({ lunes: { mode: 'total', minutes: 45 }, martes: { mode: 'activo', minutes: 20 } })
  })
})

describe('what the board says', () => {
  it('a day of work only: «Preparar 20 min», total without a limit', () => {
    expect(dayTimeCell({ mode: 'activo', minutes: 20 })).toMatchObject({ prep: '20 min', total: 'Sin límite', short: 'Preparar 20 min', slow: false })
  })

  it('a day «pronto en la mesa»: the preparation fits in the total', () => {
    expect(dayTimeCell({ mode: 'total', minutes: 60 })).toMatchObject({ prep: '1 h', total: '1 h', short: '1 h en total', slow: false })
  })

  it('a day without a limit is «Sin prisa»', () => {
    expect(dayTimeCell(null)).toMatchObject({ short: 'Sin prisa', slow: true })
    expect(dayTimeCell(undefined).slow).toBe(true)
  })

  it('the time chips are the sign-up limits plus an hour', () => {
    expect(DAY_TIME_CHOICES.map((c) => c.minutes)).toEqual([20, 30, 60])
  })

  it('diners: the household number, or the slot one in terracotta when it differs', () => {
    expect(slotDiners({}, 4)).toEqual({ n: 4, differs: false })
    expect(slotDiners({ diners: 2 }, 4)).toEqual({ n: 2, differs: true })
    expect(slotDiners({ diners: 4 }, 4)).toEqual({ n: 4, differs: false })
  })

  it('a meal off: lunch and dinner are eaten out, breakfast and snack there are none', () => {
    expect(offSlotText('lunch').long).toBe('No comemos en casa')
    expect(offSlotText('dinner')).toEqual({ long: 'No cenamos en casa', short: 'Fuera' })
    expect(offSlotText('breakfast').long).toBe('Sin desayuno')
  })
})
