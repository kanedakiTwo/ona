/**
 * Simulación del alta (2026-12-01, hogares 11 y 11b): a vegan household with
 * «rápido» entre semana (≤ 30 min in total Mon–Fri) got 3 lunches and dinners
 * with nothing in them, and its repertoire dishes over 30 minutes never came
 * out on a weekday.
 *
 * - A slot is never left empty while some recipe fits the allergies and the
 *   diet: the time limit is loosened first, then the season and the repeats.
 * - The recipe matcher can leave a recipe out of the day's time limit
 *   (`timeBudgetExempt`); since 2026-12-11 the weekly draw no longer does it
 *   for the repertoire: a long dish of theirs goes to the weekend.
 */
import { describe, it, expect } from 'vitest'
import type { DayMenu, DayTimeBudget } from '@ona/shared'
import { buildRandomMenu, defaultTemplate } from '../services/menuGenerator.js'
import { matchRecipes } from '../services/recipeMatcher.js'
import type { RecipeWithCourse } from '../services/matchableRecipes.js'

function recipe(id: string, name: string, totalTime: number, ingredients: string[], extra: Partial<RecipeWithCourse> = {}): RecipeWithCourse {
  return {
    id,
    name,
    meals: ['lunch', 'dinner'],
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    tags: [],
    course: 'main',
    totalTime,
    prepTime: 10,
    activeTime: 10,
    ingredients: ingredients.map((n, i) => ({ ingredientId: `${id}-${i}`, ingredientName: n, quantity: 100, unit: 'g' })),
    ...extra,
  } as RecipeWithCourse
}

const quickWeekdays: Record<number, DayTimeBudget> = Object.fromEntries([0, 1, 2, 3, 4].map((d) => [d, { mode: 'total', minutes: 30 } as DayTimeBudget]))

const slotsOf = (days: DayMenu[]) => days.flatMap((d, i) => (['lunch', 'dinner'] as const).map((m) => ({ day: i, meal: m, dishes: d?.[m]?.dishes ?? [] })))

describe('a lunch or dinner is never left empty while a recipe fits the allergies and diet', () => {
  it('vegan + rápido: the 45-minute vegan dishes fill the weekday slots the 30-minute limit left empty', () => {
    const vegan = Array.from({ length: 8 }, (_, i) => recipe(`v${i}`, `Guiso de garbanzos ${i}`, 45, ['garbanzos cocidos', 'espinacas']))
    const quick = Array.from({ length: 3 }, (_, i) => recipe(`q${i}`, `Ensalada de lentejas ${i}`, 20, ['lentejas cocidas', 'tomate']))
    const meat = Array.from({ length: 10 }, (_, i) => recipe(`m${i}`, `Pollo al horno ${i}`, 20, ['pollo', 'patata']))
    const { days, warnings } = buildRandomMenu(defaultTemplate(), [...vegan, ...quick, ...meat], 'winter', ['vegano'], new Set(), {}, undefined, undefined, undefined, undefined, undefined, quickWeekdays)
    for (const s of slotsOf(days)) expect(s.dishes.length, `${s.meal} d${s.day}`).toBeGreaterThan(0)
    expect(warnings.filter((w) => w.startsWith('no_main_available'))).toEqual([])
    // Never meat for a vegan household, however loosened.
    const ids = days.flatMap((d) => Object.values(d).flatMap((s) => (s?.dishes ?? []).map((x) => (x as { recipeId: string }).recipeId)))
    expect(ids.some((id) => id.startsWith('m'))).toBe(false)
  })

  it('then the season and the repeats: a single winter-less vegan dish still fills every slot', () => {
    const only = recipe('v0', 'Gazpacho de la casa', 15, ['tomate', 'pepino'], { seasons: ['summer'] })
    const { days } = buildRandomMenu(defaultTemplate(), [only, recipe('m0', 'Pollo', 20, ['pollo'])], 'winter', ['vegano'], new Set(), {})
    for (const s of slotsOf(days)) expect(s.dishes.length, `${s.meal} d${s.day}`).toBeGreaterThan(0)
  })

  it('nothing fits the diet at all: the slot stays empty (never a dish they can’t eat)', () => {
    const { days, warnings } = buildRandomMenu(defaultTemplate(), [recipe('m0', 'Pollo', 20, ['pollo'])], 'winter', ['vegano'], new Set(), {})
    expect(slotsOf(days).every((s) => s.dishes.length === 0)).toBe(true)
    expect(warnings.some((w) => w.startsWith('no_main_available'))).toBe(true)
  })
})

describe('the repertoire is out of the day’s time limit (fitsTimeBudget)', () => {
  const tortilla = recipe('t', 'Tortilla de patatas', 38, ['huevo', 'patata'])
  const base = { meal: 'dinner' as const, season: 'winter' as const, usedRecipeIds: new Set<string>(), restrictions: [], favoriteRecipeIds: new Set<string>(), dayIndex: 1, timeBudget: { mode: 'total', minutes: 30 } as DayTimeBudget }

  it('a 38-minute repertoire dish passes a 30-minute weekday; another recipe doesn’t', () => {
    expect(matchRecipes([tortilla], base)).toEqual([])
    expect(matchRecipes([tortilla], { ...base, timeBudgetExempt: new Set(['t']) })).toEqual([tortilla])
  })

  // 2026-12-11 (new sign-up, «En finde» no longer asked): the weekly draw
  // keeps the household's repertoire inside each day's time, so a long dish
  // of theirs goes to the weekend by itself. A dish whose work fits («Puede
  // quedarse algo haciéndose solo»: limit on hands-on time) still comes out on
  // weekdays.
  it('in the weekly draw, a 40-minute repertoire dish goes to the weekend with 30 minutes in total on weekdays', () => {
    const macarrones = recipe('r', 'Macarrones de casa', 40, ['macarrones', 'tomate'], { activeTime: 35, prepTime: 35 })
    const others = Array.from({ length: 30 }, (_, i) => recipe(`o${i}`, `Plato ${i}`, 20, ['patata']))
    let weekendHits = 0
    for (let n = 0; n < 20; n++) {
      const { days } = buildRandomMenu(defaultTemplate(), [macarrones, ...others], 'winter', [], new Set(['r']), {}, undefined, undefined, undefined, undefined, undefined, quickWeekdays,
        undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, new Set(['r']))
      const has = (d: DayMenu) => Object.values(d).some((s) => s?.dishes.some((x) => (x as { recipeId: string }).recipeId === 'r'))
      expect(days.slice(0, 5).some(has)).toBe(false)
      if (days.slice(5).some(has)) weekendHits++
    }
    expect(weekendHits).toBeGreaterThan(0)
  })

  it('with the limit on hands-on time, the same 40-minute dish (10 of work) comes out on weekdays', () => {
    const macarrones = recipe('r', 'Macarrones de casa', 40, ['macarrones', 'tomate'])
    const others = Array.from({ length: 30 }, (_, i) => recipe(`o${i}`, `Plato ${i}`, 20, ['patata']))
    const handsOn: Record<number, DayTimeBudget> = Object.fromEntries([0, 1, 2, 3, 4].map((d) => [d, { mode: 'activo', minutes: 20 } as DayTimeBudget]))
    let weekdayHits = 0
    for (let n = 0; n < 20; n++) {
      const { days } = buildRandomMenu(defaultTemplate(), [macarrones, ...others], 'winter', [], new Set(['r']), {}, undefined, undefined, undefined, undefined, undefined, handsOn,
        undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, new Set(['r']))
      if (days.slice(0, 5).some((d) => Object.values(d).some((s) => s?.dishes.some((x) => (x as { recipeId: string }).recipeId === 'r')))) weekdayHits++
    }
    expect(weekdayHits).toBeGreaterThan(0)
  })
})
