/**
 * Prueba de cero (2026-12-11): «la pasta boloñesa vegetal sale hoy en la
 * cena y el lunes otra vez» — Friday to Sunday the sign-up makes this week
 * and the next, and a dish of the Sunday came back on the Monday. The
 * catalogue's soft rule (last week's dishes go after the rest) left out the
 * household's repertoire and the steps after the draw (favourites, the new
 * idea, the batch). Now `avoidWeekBorderRepeats` runs on the finished week:
 * no recipe of last week's Sunday on Monday, nor of next week's Monday on
 * Sunday, as far as another dish fits; locked meals and what is already made
 * stay.
 *
 * Also `withCookedLocks`: «¿Rehago la semana que viene con vuestros platos?»
 * keeps what is already cooked, as it keeps the locked meals.
 */
import { describe, it, expect } from 'vitest'
import type { DayMenu, RecipeDish } from '@ona/shared'
import { avoidWeekBorderRepeats } from '../services/menuFavoriteShare.js'
import { withCookedLocks } from '../services/menuWeek.js'

const dish = (id: string, extra: Partial<RecipeDish> = {}): RecipeDish => ({ kind: 'recipe', recipeId: id, recipeName: id, course: 'main', ...extra }) as RecipeDish
const week = (perDay: Array<{ lunch?: RecipeDish[]; dinner?: RecipeDish[] }>): DayMenu[] =>
  perDay.map((d) => ({ ...(d.lunch ? { lunch: { dishes: d.lunch } } : {}), ...(d.dinner ? { dinner: { dishes: d.dinner } } : {}) }))
const ids = (day: DayMenu | undefined, meal: string) => (day?.[meal]?.dishes ?? []).map((d) => (d.kind === 'recipe' ? d.recipeId : 'nota'))

/** A pick from a fixed pool: the first that is not on that border nor in the week. */
const poolPick = (pool: string[]) => (_d: number, _m: string, _dish: RecipeDish, _days: DayMenu[], used: ReadonlySet<string>, avoid: ReadonlySet<string>) => {
  const id = pool.find((p) => !used.has(p) && !avoid.has(p))
  return id ? dish(id) : null
}

const seven = () =>
  week([
    { lunch: [dish('lentejas')], dinner: [dish('boloñesa')] },
    { lunch: [dish('a2')], dinner: [dish('b2')] },
    { lunch: [dish('a3')], dinner: [dish('b3')] },
    { lunch: [dish('a4')], dinner: [dish('b4')] },
    { lunch: [dish('a5')], dinner: [dish('b5')] },
    { lunch: [dish('a6')], dinner: [dish('b6')] },
    { lunch: [dish('paella')], dinner: [dish('tortilla')] },
  ])

describe('no dish on two days running across the week’s border', () => {
  it('Monday takes nothing of last week’s Sunday; the rest of the week stays', () => {
    const days = seven()
    const out = avoidWeekBorderRepeats(days, { before: new Set(['boloñesa', 'x']), after: new Set(), pick: poolPick(['nuevo1', 'nuevo2']) })
    expect(out.swapped).toBe(1)
    expect(ids(out.days[0], 'lunch')).toEqual(['lentejas'])
    expect(ids(out.days[0], 'dinner')).toEqual(['nuevo1'])
    for (let i = 1; i < 7; i++) expect(out.days[i]).toEqual(days[i])
  })

  it('Sunday takes nothing of next week’s Monday (the week redone before the next one)', () => {
    const out = avoidWeekBorderRepeats(seven(), { before: new Set(), after: new Set(['paella', 'tortilla']), pick: poolPick(['nuevo1', 'nuevo2']) })
    expect(out.swapped).toBe(2)
    expect(ids(out.days[6], 'lunch')).toEqual(['nuevo1'])
    expect(ids(out.days[6], 'dinner')).toEqual(['nuevo2'])
  })

  it('never a dish already in the week, nor one of the border, as the new one', () => {
    const out = avoidWeekBorderRepeats(seven(), { before: new Set(['lentejas', 'nuevo1']), after: new Set(), pick: () => dish('a3') })
    expect(out.swapped).toBe(0)
    const again = avoidWeekBorderRepeats(seven(), { before: new Set(['lentejas', 'nuevo1']), after: new Set(), pick: () => dish('nuevo1') })
    expect(again.swapped).toBe(0)
  })

  it('with nothing else that fits, the dish stays: never an empty meal', () => {
    const out = avoidWeekBorderRepeats(seven(), { before: new Set(['boloñesa']), after: new Set(), pick: () => null })
    expect(out.swapped).toBe(0)
    expect(ids(out.days[0], 'dinner')).toEqual(['boloñesa'])
  })

  it('a locked meal, a kept slot, a skipped day, a táper, a leftover and a batch dish stay as they are', () => {
    const pick = poolPick(['nuevo1', 'nuevo2', 'nuevo3'])
    const before = new Set(['lentejas', 'boloñesa'])
    expect(avoidWeekBorderRepeats(seven(), { before, after: new Set(), pick, locked: { '0': { lunch: true, dinner: true } } }).swapped).toBe(0)
    expect(avoidWeekBorderRepeats(seven(), { before, after: new Set(), pick, keep: () => true }).swapped).toBe(0)
    expect(avoidWeekBorderRepeats(seven(), { before, after: new Set(), pick, skippedDays: new Set([0]) }).swapped).toBe(0)
    const made = week([{ lunch: [dish('lentejas', { variant: 'freezer' })], dinner: [dish('boloñesa', { batchDate: '2026-12-13' })] }])
    expect(avoidWeekBorderRepeats(made, { before, after: new Set(), pick }).swapped).toBe(0)
    const leftover = week([{ lunch: [dish('lentejas', { variant: 'leftover', leftoverOf: { day: 0, meal: 'dinner', dishPosition: 0 } } as Partial<RecipeDish>)] }])
    expect(avoidWeekBorderRepeats(leftover, { before, after: new Set(), pick }).swapped).toBe(0)
  })

  it('without border dishes the week comes back untouched (same object)', () => {
    const days = seven()
    expect(avoidWeekBorderRepeats(days, { before: new Set(), after: new Set(), pick: poolPick(['n']) }).days).toBe(days)
  })
})

describe('«¿Rehago la semana que viene con vuestros platos?» keeps what is cooked', () => {
  const today = '2026-12-15'
  it('an eaten meal, a táper already made and a batch dish whose day came are kept, with the locks', () => {
    const days: DayMenu[] = [
      { lunch: { dishes: [dish('a')], eaten: true }, dinner: { dishes: [dish('b')] } },
      { lunch: { dishes: [dish('c', { variant: 'freezer' })] }, dinner: { dishes: [dish('d', { batchDate: '2026-12-14' })] } },
      { lunch: { dishes: [dish('e', { batchDate: '2026-12-20' })] }, dinner: { dishes: [dish('f')] } },
    ]
    expect(withCookedLocks({ '2': { dinner: true } }, days, today)).toEqual({
      '0': { lunch: true },
      '1': { lunch: true, dinner: true },
      '2': { dinner: true },
    })
  })

  it('the stored locks are not changed', () => {
    const locked = { '0': { lunch: true } }
    withCookedLocks(locked, [{ dinner: { dishes: [dish('x')], eaten: true } }], today)
    expect(locked).toEqual({ '0': { lunch: true } })
    expect(withCookedLocks(locked, undefined, today)).toEqual(locked)
  })
})
