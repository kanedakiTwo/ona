/**
 * PRO-1340 · «Como mucho un capricho por semana» (D-1033): the menu chooses
 * at most 1 `precio:capricho` dish a week (2 in a week of 14 lunches and
 * dinners, the household's quota when it said one), on Saturday or Sunday
 * when it fits. A dish chosen by hand, a favourite, a holiday and a meal
 * with guests don't count. Never an empty meal for it.
 */
import { describe, expect, it } from 'vitest'
import type { DayMenu, DayTemplate, LockedSlots } from '@ona/shared'
import { buildRandomMenu } from '../services/menuGenerator.js'
import {
  CAPRICHO_TAG,
  countCaprichos,
  countChosenCaprichos,
  householdCaprichos,
  isCapricho,
  lunchesAndDinnersOf,
  weekCaprichoCap,
  type CaprichoRule,
} from '../services/menuCaprichos.js'
import { matchRecipes, withWorkCapFallback, type MatcherOptions } from '../services/recipeMatcher.js'
import { slotCaprichoOptions } from '../services/menuSlotPick.js'
import { skillUsageEvents } from '../services/usageEvents.js'
import type { RecipeWithCourse } from '../services/matchableRecipes.js'

const recipe = (id: string, capricho = false, extra: Partial<RecipeWithCourse> = {}) =>
  ({
    id,
    name: `Plato ${id}`,
    meals: ['lunch', 'dinner'],
    seasons: [],
    // Caprichos weigh double, so the draw would pick them often without the cap.
    frequency: capricho ? 'frequent' : null,
    tags: [],
    allergens: [],
    course: null,
    internalTags: capricho ? [CAPRICHO_TAG, 'tipo:pescado'] : [],
    ingredients: [{ ingredientId: `i-${id}`, ingredientName: `verdura ${id}`, quantity: 100, unit: 'g', allergenTags: [] }],
    activeTime: 15,
    ...extra,
  }) as unknown as RecipeWithCourse

const normal = Array.from({ length: 40 }, (_, i) => recipe(`n${i}`))
const caprichos = Array.from({ length: 12 }, (_, i) => recipe(`c${i}`, true))
const pool = [...normal, ...caprichos]
const byId = new Map(pool.map((r) => [r.id, r]))
const isCaprichoId = (id: string) => isCapricho(byId.get(id))

const lunchDinner: DayTemplate[] = Array.from({ length: 7 }, () => ({ lunch: true, dinner: true }))
const dinnersOnly: DayTemplate[] = Array.from({ length: 7 }, () => ({ lunch: false, dinner: true }))

const picks = (days: DayMenu[]) =>
  days.flatMap((d, day) => Object.entries(d).flatMap(([meal, s]) => (s?.dishes ?? []).flatMap((x) => (x.kind === 'recipe' ? [{ day, meal, id: x.recipeId }] : []))))

function week(
  template: DayTemplate[],
  rule: CaprichoRule | undefined,
  o: { favorites?: Set<string>; locked?: LockedSlots; existing?: DayMenu[]; workCapOf?: (d: number, m: string) => number | null } = {},
) {
  return buildRandomMenu(
    template, pool, 'autumn', [], o.favorites ?? new Set(), o.locked ?? {}, o.existing, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
    undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, o.workCapOf, undefined, rule,
  ).days
}
const ruleFor = (template: DayTemplate[], quota: unknown = undefined, extra: Partial<CaprichoRule> = {}): CaprichoRule => ({
  cap: weekCaprichoCap(householdCaprichos(quota), lunchesAndDinnersOf(template)),
  exempt: new Set(),
  ...extra,
})

describe('the quota', () => {
  it('1 by default, 2 in a week of 14 lunches and dinners; what the household said stays', () => {
    expect(householdCaprichos(undefined)).toBe(1)
    expect(householdCaprichos(0)).toBe(0)
    expect(householdCaprichos(3)).toBe(3)
    expect(householdCaprichos(7)).toBe(1)
    expect(householdCaprichos('3')).toBe(1)
    expect(weekCaprichoCap(1, 14)).toBe(2)
    expect(weekCaprichoCap(1, 13)).toBe(1)
    expect(weekCaprichoCap(0, 14)).toBe(0)
    expect(weekCaprichoCap(3, 7)).toBe(3)
    expect(lunchesAndDinnersOf(lunchDinner)).toBe(14)
    expect(lunchesAndDinnersOf(lunchDinner, new Set([0]))).toBe(12)
    expect(lunchesAndDinnersOf(dinnersOnly)).toBe(7)
  })
})

describe('1.000 generated weeks', () => {
  it('without the rule, the draw puts several caprichos in a week (the test pool is a real risk)', () => {
    let over = 0
    for (let i = 0; i < 200; i++) if (countCaprichos(week(dinnersOnly, undefined), isCaprichoId) > 1) over++
    expect(over).toBeGreaterThan(50)
  })

  it('7 dinners: never more than 1 capricho, and on Saturday or Sunday', () => {
    const rule = ruleFor(dinnersOnly)
    expect(rule.cap).toBe(1)
    let weeksWithOne = 0
    for (let i = 0; i < 1000; i++) {
      const days = week(dinnersOnly, rule)
      const chosen = picks(days).filter((p) => isCaprichoId(p.id))
      expect(chosen.length).toBeLessThanOrEqual(1)
      for (const p of chosen) expect(p.day).toBeGreaterThanOrEqual(5)
      // Never an empty meal.
      expect(picks(days)).toHaveLength(7)
      if (chosen.length) weeksWithOne++
    }
    // The cap limits caprichos; it doesn't take them out of the menu.
    expect(weeksWithOne).toBeGreaterThan(300)
  })

  it('14 lunches and dinners: never more than 2, all on the weekend', () => {
    const rule = ruleFor(lunchDinner)
    expect(rule.cap).toBe(2)
    let sawTwo = false
    for (let i = 0; i < 1000; i++) {
      const chosen = picks(week(lunchDinner, rule)).filter((p) => isCaprichoId(p.id))
      expect(chosen.length).toBeLessThanOrEqual(2)
      for (const p of chosen) expect(p.day).toBeGreaterThanOrEqual(5)
      if (chosen.length === 2) sawTwo = true
    }
    expect(sawTwo).toBe(true)
  })

  it('the household at 3 («nos da igual el precio»): up to 3', () => {
    const rule = ruleFor(lunchDinner, 3)
    expect(rule.cap).toBe(3)
    let max = 0
    for (let i = 0; i < 1000; i++) {
      const n = picks(week(lunchDinner, rule)).filter((p) => isCaprichoId(p.id)).length
      expect(n).toBeLessThanOrEqual(3)
      max = Math.max(max, n)
    }
    expect(max).toBe(3)
  })

  it('the household at 0 («vamos justos»): none, and every meal still has its dish', () => {
    const rule = ruleFor(lunchDinner, 0)
    for (let i = 0; i < 200; i++) {
      const days = week(lunchDinner, rule)
      expect(countCaprichos(days, isCaprichoId)).toBe(0)
      expect(picks(days)).toHaveLength(14)
    }
  })

  it('no weekend meal: the capricho may go on a weekday, still at most 1', () => {
    const weekdays: DayTemplate[] = Array.from({ length: 7 }, (_, d) => ({ lunch: false, dinner: d < 5 }))
    const rule = ruleFor(weekdays)
    let some = 0
    for (let i = 0; i < 300; i++) {
      const n = countCaprichos(week(weekdays, rule), isCaprichoId)
      expect(n).toBeLessThanOrEqual(1)
      some += n
    }
    expect(some).toBeGreaterThan(0)
  })
})

describe('what does not count', () => {
  it('a capricho chosen by hand (a locked meal) does not count: the menu may still choose its own', () => {
    const existing: DayMenu[] = Array.from({ length: 7 }, () => ({}))
    existing[1] = { dinner: { dishes: [{ kind: 'recipe', recipeId: 'c0', recipeName: 'Plato c0', course: null }] } }
    const locked: LockedSlots = { '1': { dinner: true } }
    const rule = ruleFor(dinnersOnly)
    let drawnOne = false
    for (let i = 0; i < 300; i++) {
      const days = week(dinnersOnly, rule, { locked, existing })
      expect(days[1].dinner?.dishes[0]).toMatchObject({ recipeId: 'c0' })
      const drawn = picks(days).filter((p) => p.day !== 1 && isCaprichoId(p.id))
      expect(drawn.length).toBeLessThanOrEqual(1)
      if (drawn.length === 1) drawnOne = true
      expect(countChosenCaprichos(days, isCaprichoId, rule, { locked })).toBeLessThanOrEqual(1)
    }
    expect(drawnOne).toBe(true)
  })

  it('a favourite capricho is never capped nor counted', () => {
    const favorites = new Set(['c0', 'c1', 'c2', 'c3', 'c4', 'c5'])
    const rule = ruleFor(dinnersOnly, undefined, { exempt: favorites })
    let favouriteWeekday = false
    for (let i = 0; i < 1000; i++) {
      const days = week(dinnersOnly, rule, { favorites })
      const chosen = picks(days).filter((p) => isCaprichoId(p.id))
      const counted = chosen.filter((p) => !favorites.has(p.id))
      expect(counted.length).toBeLessThanOrEqual(1)
      expect(countChosenCaprichos(days, isCaprichoId, rule)).toBe(counted.length)
      if (chosen.some((p) => favorites.has(p.id) && p.day < 5)) favouriteWeekday = true
    }
    expect(favouriteWeekday).toBe(true)
  })

  it('a holiday or a meal with guests has no cap and does not count', () => {
    const special = (d: number) => d === 2
    const rule = ruleFor(dinnersOnly, undefined, { special })
    let onHoliday = 0
    for (let i = 0; i < 500; i++) {
      const days = week(dinnersOnly, rule, { workCapOf: (d) => (special(d) ? null : 30) })
      const chosen = picks(days).filter((p) => isCaprichoId(p.id))
      expect(chosen.filter((p) => p.day !== 2).length).toBeLessThanOrEqual(1)
      if (chosen.some((p) => p.day === 2)) onHoliday++
    }
    expect(onHoliday).toBeGreaterThan(0)
  })
})

describe('«Cambiar» at random and Mimo (one slot)', () => {
  const days: DayMenu[] = Array.from({ length: 7 }, (_, d) => ({ dinner: { dishes: [{ kind: 'recipe', recipeId: d === 5 ? 'c0' : `n${d}`, recipeName: 'x', course: null }] } }))
  const i = { byId, favorites: new Set<string>(), quota: undefined, locked: null }

  it('the week already has its capricho: another slot gets none', () => {
    expect(slotCaprichoOptions(days, 2, 'dinner', i).noCaprichos).toBe(true)
  })
  it('changing the capricho itself may bring another one', () => {
    expect(slotCaprichoOptions(days, 5, 'dinner', i).noCaprichos).toBe(false)
  })
  it('a capricho chosen by hand or a favourite leaves room', () => {
    expect(slotCaprichoOptions(days, 2, 'dinner', { ...i, locked: { '5': { dinner: true } } }).noCaprichos).toBe(false)
    expect(slotCaprichoOptions(days, 2, 'dinner', { ...i, favorites: new Set(['c0']) }).noCaprichos).toBe(false)
  })
  it('the household at 3 leaves room for more', () => {
    expect(slotCaprichoOptions(days, 2, 'dinner', { ...i, quota: 3 }).noCaprichos).toBe(false)
  })
  it('within the cap first; only a capricho fits → the meal still gets it', () => {
    const base: MatcherOptions = { meal: 'dinner', season: 'autumn', usedRecipeIds: new Set(), restrictions: [], favoriteRecipeIds: new Set(), noCaprichos: true }
    expect(matchRecipes(caprichos, base)).toHaveLength(0)
    expect(matchRecipes(caprichos, { ...base, caprichoExempt: new Set(['c3']) }).map((r) => r.id)).toEqual(['c3'])
    const found = withWorkCapFallback(base, (o) => matchRecipes(caprichos, o)[0])
    expect(found?.id).toBe('c0')
  })
})

describe('the measure', () => {
  it('menu_generated carries caprichos; meal_swapped carries capricho when the dish taken out was one', () => {
    const gen = skillUsageEvents('generate_weekly_menu', { data: { caprichos: 2 } }, 'web', {})
    expect(gen.find((e) => e.name === 'menu_generated')?.props).toMatchObject({ caprichos: 2 })
    const swap = skillUsageEvents('swap_meal', { data: { capricho: true } }, 'web', {})
    expect(swap.find((e) => e.name === 'meal_swapped')?.props).toMatchObject({ capricho: true, how: 'auto' })
    const plain = skillUsageEvents('swap_meal', { data: {} }, 'web', {})
    expect(plain.find((e) => e.name === 'meal_swapped')?.props).not.toHaveProperty('capricho')
  })
})
