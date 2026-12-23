/**
 * PRO-1371 · Lo cocinado en el lote no vuelve a la lista (Dani y Sara,
 * 2026-11-30 → 2026-12-23).
 *   - After Sunday 29's batch (curry ×8), the list from Monday 30 asked again
 *     for its chickpeas, spinach and garlic: a batch day before the list (or
 *     before today) was bought and cooked then — its dishes and their
 *     leftovers add nothing (`withoutPastBatches`).
 *   - The batch never cooks ahead what doesn't reheat: Mimo put «huevos con
 *     cordero ×4» in Sunday's batch («quedan gomosos») and «Ternera a la
 *     plancha con pimientos y huevo frito» as a táper (`reheatsBadly`,
 *     `keepsInBatch`, `set_batch_day`).
 *   - The same rice in four meals was four «×2 · Cocinar» on Sunday: one pot,
 *     «×8» (`batchCookingOn`).
 */
import { describe, expect, it, vi } from 'vitest'
import { batchCookingOn, batchCookLine, reheatsBadly, type DayMenu, type MealSlot, type RecipeDish } from '@ona/shared'
import { sumDinersByRecipe, withLeftoverBatches, withoutPastBatches } from '../services/shoppingList.js'
import { applyBatchWeek, keepsInBatch } from '../services/menuBatchWeek.js'
import { setBatchDay } from '../services/assistant/batchDaySkills.js'

const SUNDAY = '2026-11-29'
const MONDAY = '2026-11-30'

const curry = (over: Partial<RecipeDish> = {}): RecipeDish => ({ kind: 'recipe', recipeId: 'r-curry', recipeName: 'Curry de garbanzos y espinacas', ...over })
const leftoverOf = (day: number, meal = 'lunch'): MealSlot => ({
  dishes: [{ kind: 'recipe', recipeId: 'r-curry', recipeName: 'Curry de garbanzos y espinacas', variant: 'leftover', leftoverOf: { day, meal, dishPosition: 0 } }],
})
const plain = (id: string, over: Partial<RecipeDish> = {}): MealSlot => ({ dishes: [{ kind: 'recipe', recipeId: id, recipeName: id, ...over }] })

/** The week of the 30th: the curry Monday lunch from Sunday's batch, leftovers Tuesday to Thursday; dinners cooked each day. */
function weekOf30(batchDate: string | null = SUNDAY): DayMenu[] {
  return [
    { lunch: { servings: 2, dishes: [curry(batchDate ? { batchDate } : {})] }, dinner: plain('r-tortilla') },
    { lunch: leftoverOf(0), dinner: plain('r-merluza') },
    { lunch: leftoverOf(0), dinner: plain('r-crema') },
    { lunch: leftoverOf(0), dinner: plain('r-fajitas') },
    { lunch: plain('r-arroz', batchDate ? { batchDate } : {}) },
    {},
    {},
  ]
}

const diners = (days: DayMenu[], cutoff: string) => sumDinersByRecipe(withLeftoverBatches(withoutPastBatches(days, cutoff), 2), 2)

describe('a batch day already gone by adds nothing to the list', () => {
  it('list from Monday 30: the curry cooked on Sunday 29 and its leftovers add nothing; the rest is bought', () => {
    const d = diners(weekOf30(), MONDAY)
    expect(d.get('r-curry')).toBeUndefined()
    expect(d.get('r-arroz')).toBeUndefined()
    expect(d.get('r-merluza')).toBe(2)
    expect(d.get('r-tortilla')).toBe(2)
  })

  it('on Sunday 29 itself (the batch still to cook) the curry is bought for the whole batch, as before', () => {
    expect(diners(weekOf30(), SUNDAY).get('r-curry')).toBe(8)
    expect(diners(weekOf30(), SUNDAY)).toEqual(diners(weekOf30(null), SUNDAY))
  })

  it('a batch inside the week, Wednesday for Thursday: bought until Wednesday, not from Thursday', () => {
    const days: DayMenu[] = [{}, {}, { dinner: { dishes: [curry({ batchDate: '2026-12-02' })] } }, { dinner: leftoverOf(2, 'dinner') }, {}, {}, {}]
    expect(diners(days, '2026-12-02').get('r-curry')).toBe(4)
    expect(diners(days, '2026-12-03').get('r-curry')).toBeUndefined()
  })

  it('a dish cooked its own day is never touched; the input is not mutated', () => {
    const week = weekOf30(null)
    expect(withoutPastBatches(week, '2026-12-31')).toBe(week)
    const batched = weekOf30()
    const snapshot = JSON.stringify(batched)
    withoutPastBatches(batched, MONDAY)
    expect(JSON.stringify(batched)).toBe(snapshot)
  })
})

describe('what does not reheat never goes in the batch', () => {
  it('fried, set, poached or scrambled eggs; a tortilla francesa, a shakshuka', () => {
    for (const name of [
      'Huevos con cordero',
      'Ternera a la plancha con pimientos y huevo frito',
      'Huevos rotos con jamón',
      'Espárragos con huevo poché',
      'Revuelto de espinacas y atún',
      'Tortilla francesa con queso',
      'Shakshuka',
      'Pisto con huevo',
      'Huevos a la flamenca',
    ]) expect(reheatsBadly(name), name).toBe(true)
  })

  it('a boiled egg, a tortilla de patatas or a dish with no egg keep', () => {
    for (const name of ['Tortilla de patatas', 'Huevos rellenos de atún', 'Ensalada con huevo duro y atún', 'Curry de garbanzos', 'Arroz con pollo y garbanzos', '', null])
      expect(reheatsBadly(name), String(name)).toBe(false)
  })

  it('the generator’s batch swaps the eggs with lamb for one that keeps', () => {
    const recipes: Record<string, { name: string; fridgeDays: number | null }> = {
      huevos: { name: 'Huevos con cordero', fridgeDays: null },
      guiso: { name: 'Guiso de ternera', fridgeDays: 4 },
    }
    expect(keepsInBatch(recipes.huevos, 1)).toBe(false)
    expect(keepsInBatch(recipes.guiso, 3)).toBe(true)
    expect(keepsInBatch({ name: 'Merluza en salsa', fridgeDays: 1 }, 2)).toBe(false)
    const week: DayMenu[] = Array.from({ length: 7 }, (_, d) => ({ lunch: plain(d === 0 ? 'huevos' : `l${d}`), dinner: plain(`d${d}`) }))
    const out = applyBatchWeek(week, {
      weekStart: '2026-12-07',
      keeps: (id, days) => keepsInBatch(recipes[id] ?? { name: id }, days),
      replace: (_d, _m, _dish, days) => (keepsInBatch(recipes.guiso, days) ? { kind: 'recipe', recipeId: 'guiso', recipeName: 'Guiso de ternera' } : null),
    })
    expect(out[0].lunch!.dishes[0]).toMatchObject({ recipeId: 'guiso', batchDate: '2026-12-06' })
    expect(out[1].lunch!.dishes[0]).toMatchObject({ recipeId: 'guiso', variant: 'leftover' })
  })

  const run = async (params: Record<string, unknown>, days: DayMenu[]) => {
    vi.useFakeTimers({ now: new Date('2026-12-05T10:00:00Z') }) // Saturday in Madrid
    const calls: Array<[string, string, unknown]> = []
    const api = vi.fn(async (method: string, path: string, body?: unknown) => {
      calls.push([method, path, body])
      return method === 'GET' ? { id: 'm-7', days } : {}
    })
    try {
      return { r: await setBatchDay.handler(params, { userId: 'u-1', db: {} as any, api } as any), calls }
    } finally {
      vi.useRealTimers()
    }
  }

  it('Mimo’s set_batch_day leaves the eggs to their day and says why; only when asked for that dish it puts them', async () => {
    const days: DayMenu[] = [{ dinner: plain('r-huevos', { recipeName: 'Huevos con cordero' }) }, { lunch: plain('r-arroz', { recipeName: 'Arroz con pollo' }) }, {}, {}, {}, {}, {}]
    const { r, calls } = await run({ batchDay: 'domingo', dishes: [{ day: 'lunes', meal: 'dinner' }, { day: 'martes', meal: 'lunch' }] }, days)
    expect(calls.filter(([m]) => m === 'PATCH')).toEqual([['PATCH', '/menu/m-7/day/1/meal/lunch/dish/0', { batchDate: '2026-12-06' }]])
    expect(r.summary).toContain('«Huevos con cordero» no aguanta recalentado')
    const forced = await run({ batchDay: 'domingo', dishes: [{ day: 'lunes', meal: 'dinner' }], evenIfReheatsBadly: true }, days)
    expect(forced.calls.filter(([m]) => m === 'PATCH')).toHaveLength(1)
  })
})

describe('the same dish in several meals is one pot on the batch day', () => {
  it('the rice for Monday to Thursday, each meal ×2 with no leftovers: «Arroz con pollo y garbanzos ×8 (para lunes a jueves)»', () => {
    const rice = (): MealSlot => plain('r-arroz', { recipeName: 'Arroz con pollo y garbanzos', batchDate: '2026-12-13' })
    const days: DayMenu[] = [{ lunch: rice() }, { lunch: rice() }, { lunch: rice() }, { lunch: rice() }, {}, {}, {}]
    const items = batchCookingOn('2026-12-13', [{ weekStart: '2026-12-14', days }], 2)
    expect(items.map(batchCookLine)).toEqual(['Arroz con pollo y garbanzos ×8 (para lunes a jueves)'])
    expect(items[0]).toMatchObject({ day: 0, meal: 'lunch', servings: 8 })
  })
})
