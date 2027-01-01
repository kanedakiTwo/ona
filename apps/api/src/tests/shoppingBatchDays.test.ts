/**
 * PRO-1401 · «Mañana» en la compra enseña lo que se cocina mañana (Dani y
 * Sara, 2026-12-05 → 12-30). On Saturday 5, «Mañana» said «6 DIC · Nada que
 * comprar» and the chili of Sunday's lote (eaten Monday 7 and Tuesday 8)
 * came out as «La que viene». The rolling list now puts a batch dish and its
 * leftovers on the batch day (`rangeDaysByCookDate`), so the shortcut of the
 * Sunday has them and their lines carry the Sunday's week.
 *
 * Run: pnpm --filter @ona/api test src/tests/shoppingBatchDays.test.ts
 */
import { describe, expect, it } from 'vitest'
import type { DayMenu, MealSlot, RecipeDish } from '@ona/shared'
import { rangeDaysByCookDate } from '../services/shoppingBatchDays.js'
import { sumDinersByRecipe, withLeftoverBatches } from '../services/shoppingList.js'
import { lineWeekLabel, mondayOfIso, quickRanges, shiftIso } from '../../../web/src/lib/shoppingRange'

const CHILI = 'chili'
const dish = (recipeId: string, extra: Partial<RecipeDish> = {}): RecipeDish =>
  ({ kind: 'recipe', recipeId, recipeName: recipeId, ...extra }) as RecipeDish
const slot = (dishes: RecipeDish[], extra: Partial<MealSlot> = {}): MealSlot => ({ dishes, ...extra }) as MealSlot
const week = (days: Record<number, DayMenu>): DayMenu[] => Array.from({ length: 7 }, (_, i) => days[i] ?? {})

/** The week of Monday 7 Dec: chili on Monday's lunch, cooked in Sunday 6's lote, its leftover on Tuesday. */
const W07 = '2026-12-07'
const W30 = '2026-11-30'
const chiliWeek = (batchDate: string | null = '2026-12-06') =>
  week({
    0: { lunch: slot([dish(CHILI, { batchDate })], { servings: 2 }) },
    1: { lunch: slot([dish(CHILI, { variant: 'leftover', leftoverOf: { day: 0, meal: 'lunch', dishPosition: 0 } })], { servings: 2 }) },
    2: { dinner: slot([dish('lentejas')]) },
  })
const lastWeek = week({ 5: { dinner: slot([dish('tortilla')]) } })

/** What the rolling route does: menus by Monday, leftovers resolved per week, then by cooking day. */
function rangeDays(weeks: Record<string, DayMenu[]>, from: string, to: string) {
  const resolved = new Map(Object.entries(weeks).map(([wk, days]) => [wk, withLeftoverBatches(days, 2)]))
  return rangeDaysByCookDate(resolved, from, to)
}
const recipesOf = (days: DayMenu[]) => [...sumDinersByRecipe(days, 2).keys()].sort()
/** The week (Monday) of each recipe on these days, as the route's per-week split reads it. */
const weekOfRecipe = (days: DayMenu[], from: string, recipeId: string) =>
  [...new Set(days.flatMap((d, i) => (sumDinersByRecipe([d], 2).has(recipeId) ? [mondayOfIso(shiftIso(from, i))] : [])))]

describe('the list buys a batch on its batch day (PRO-1401)', () => {
  const today = '2026-12-05' // Saturday
  const ranges = Object.fromEntries(quickRanges(today).map((r) => [r.key, r]))

  it('«Mañana» on Saturday 5 is Sunday 6, with the chili of the lote (meal and leftover)', () => {
    const { from, to } = ranges.manana
    expect([from, to]).toEqual(['2026-12-06', '2026-12-06'])
    const days = rangeDays({ [W30]: lastWeek, [W07]: chiliWeek() }, from, to)
    expect(recipesOf(days)).toEqual([CHILI])
    // Monday's 2 and Tuesday's leftover 2: the whole batch.
    expect(sumDinersByRecipe(days, 2).get(CHILI)).toBe(4)
  })

  it('its lines are for the Sunday\'s week: «Esta semana», not «La que viene»', () => {
    const { from, to } = ranges.dos
    const days = rangeDays({ [W30]: lastWeek, [W07]: chiliWeek() }, from, to)
    const weeks = weekOfRecipe(days, from, CHILI)
    expect(weeks).toEqual([W30])
    expect(lineWeekLabel({ [weeks[0]]: 1000 }, today)).toBe('Esta semana')
    // Monday's own dishes stay in the week that starts on Monday.
    expect(weekOfRecipe(days, from, 'lentejas')).toEqual([W07])
    expect(lineWeekLabel({ [W07]: 300 }, today)).toBe('La que viene')
  })

  it('«La que viene» (Monday 7 → 13) no longer asks for the chili, already bought for Sunday', () => {
    const { from, to } = ranges.siguiente
    expect(recipesOf(rangeDays({ [W07]: chiliWeek() }, from, to))).toEqual(['lentejas'])
  })

  it('without a lote, the chili is bought for its own Monday, as before', () => {
    expect(recipesOf(rangeDays({ [W07]: chiliWeek(null) }, '2026-12-06', '2026-12-06'))).toEqual([])
    expect(recipesOf(rangeDays({ [W07]: chiliWeek(null) }, W07, W07))).toEqual([CHILI])
  })

  it('a batch day before the range was bought and cooked: not on the list', () => {
    expect(recipesOf(rangeDays({ [W07]: chiliWeek() }, W07, '2026-12-08'))).toEqual([])
  })

  it('Wednesday 30: the lote of Sunday 3 for Monday 4 is in «Esta semana» (2026-12-30)', () => {
    const r = Object.fromEntries(quickRanges('2026-12-30').map((x) => [x.key, x]))
    const nextWeek = week({ 0: { lunch: slot([dish('contramuslos', { batchDate: '2027-01-03' })]) } })
    expect([r.semana.from, r.semana.to]).toEqual(['2026-12-30', '2027-01-03'])
    expect(recipesOf(rangeDays({ '2027-01-04': nextWeek }, r.semana.from, r.semana.to))).toEqual(['contramuslos'])
    expect(recipesOf(rangeDays({ '2027-01-04': nextWeek }, r.siguiente.from, r.siguiente.to))).toEqual([])
  })

  it('a slot with another dish keeps it on its day; the moved one keeps the slot\'s diners', () => {
    const w = week({ 0: { lunch: slot([dish(CHILI, { batchDate: '2026-12-06' }), dish('ensalada')], { servings: 3 }) } })
    const [sunday, monday] = rangeDays({ [W07]: w }, '2026-12-06', W07)
    expect(recipesOf([sunday])).toEqual([CHILI])
    expect(sumDinersByRecipe([sunday], 2).get(CHILI)).toBe(3)
    expect(recipesOf([monday])).toEqual(['ensalada'])
  })

  it('a batch date out of the 1–6 days before stays on its meal', () => {
    const w = week({ 0: { lunch: slot([dish(CHILI, { batchDate: '2026-11-20' })]) } })
    expect(recipesOf(rangeDays({ [W07]: w }, W07, W07))).toEqual([CHILI])
  })
})
