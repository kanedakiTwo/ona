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
import { DAY_TIME_CHOICES, DAY_TOTAL_CHOICES, dayTimeCell, offSlotText, slotDiners } from '../../../web/src/lib/weekTypeBoard'

const ALL = [0, 1, 2, 3, 4, 5, 6]

describe('the time of each day, by default', () => {
  it('is what the sign-up answered: «Lo mínimo» is 20 min of work every day', () => {
    const t = weekTimeBudgets(timeAvailableForChoice('lo_minimo'), {})
    expect(ALL.map((d) => t[d])).toEqual(ALL.map(() => ({ activo: 20 })))
  })

  it('«Rápido» is 30 min in total Monday to Friday, and the weekend without a limit', () => {
    const t = weekTimeBudgets(timeAvailableForChoice('rapido'), {})
    expect([0, 1, 2, 3, 4].map((d) => t[d])).toEqual([0, 1, 2, 3, 4].map(() => ({ total: 30 })))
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
    expect(quick[0]).toEqual({ total: 30 })
    expect(weekTimeBudgets(undefined, { cookingFreq: 'rarely' })[4]).toEqual({ total: 30 })
  })

  it('the screen and the menu generator use the very same rule', () => {
    expect(generatorTimeBudgets).toBe(weekTimeBudgets)
  })
})

describe('changing the time of one day', () => {
  it('changes only that day and keeps the sign-up answer of the others', () => {
    const stored = timeAvailableForChoice('lo_minimo')
    const next = timeAvailableWithDay(stored, {}, 3, { total: 60 })
    const t = weekTimeBudgets(next, {})
    expect(t[3]).toEqual({ total: 60 })
    for (const d of [0, 1, 2, 4, 5, 6]) expect(t[d]).toEqual({ activo: 20 })
    expect(validateMemoryFactValue('time_available', next).ok).toBe(true)
  })

  it('«Sin límite» leaves the day out', () => {
    const next = timeAvailableWithDay(timeAvailableForChoice('rapido'), {}, 0, null)
    expect(next).not.toHaveProperty('lunes')
    expect(weekTimeBudgets(next, {})[0]).toBeUndefined()
    expect(weekTimeBudgets(next, {})[1]).toEqual({ total: 30 })
  })

  it('a household with no answer keeps our default on the other days (it is written out)', () => {
    const next = timeAvailableWithDay(undefined, { priority: 'quick' }, 5, { activo: 20 })
    const t = weekTimeBudgets(next, { priority: 'quick' })
    expect([0, 1, 2, 3, 4].map((d) => t[d])).toEqual([0, 1, 2, 3, 4].map(() => ({ total: 30 })))
    expect(t[5]).toEqual({ activo: 20 })
    expect(t[6]).toBeUndefined()
    // Without «Rapidez», only that day gets a limit.
    expect(timeAvailableWithDay(undefined, {}, 2, { total: 30 })).toEqual({ miercoles: { total: 30 } })
  })

  it('reads the old shapes (plain minutes = total; one `mode` + `minutes`) and writes the two-limit one', () => {
    const next = timeAvailableWithDay({ lunes: 45, miercoles: { mode: 'activo', minutes: 15 } }, {}, 1, { activo: 20 })
    expect(next).toEqual({ lunes: { total: 45 }, martes: { activo: 20 }, miercoles: { activo: 15 } })
  })

  it('a day keeps both limits at once (2026-12-15)', () => {
    const next = timeAvailableWithDay(timeAvailableForChoice('lo_minimo'), {}, 3, { activo: 20, total: 45 })
    expect(next.jueves).toEqual({ activo: 20, total: 45 })
    expect(validateMemoryFactValue('time_available', next).ok).toBe(true)
    expect(weekTimeBudgets(next, {})[3]).toEqual({ activo: 20, total: 45 })
  })
})

describe('what the board says', () => {
  it('a day of work only: «Preparar 20 min», total without a limit', () => {
    expect(dayTimeCell({ activo: 20 })).toMatchObject({ prep: '20 min', total: 'Sin límite', short: 'Preparar 20 min', slow: false })
  })

  it('a day «pronto en la mesa»: total only, preparation without its own limit', () => {
    expect(dayTimeCell({ total: 60 })).toMatchObject({ prep: 'Sin límite', total: '1 h', short: '1 h en total', slow: false })
  })

  it('a day with both limits says both', () => {
    const cell = dayTimeCell({ activo: 20, total: 45 })
    expect(cell).toMatchObject({ prep: '20 min', total: '45 min', short: 'Prep. 20 min · Total 45 min', slow: false })
    expect(cell.label).toBe('preparar como mucho 20 min y como mucho 45 min en total, de empezar a la mesa')
  })

  it('a day without a limit is «Sin prisa»', () => {
    expect(dayTimeCell(null)).toMatchObject({ short: 'Sin prisa', slow: true })
    expect(dayTimeCell(undefined).slow).toBe(true)
  })

  it('the time chips are the sign-up limits plus an hour; the total ones, half an hour to an hour and a half', () => {
    expect(DAY_TIME_CHOICES.map((c) => c.minutes)).toEqual([20, 30, 60])
    expect(DAY_TOTAL_CHOICES.map((c) => c.minutes)).toEqual([30, 60, 90])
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
