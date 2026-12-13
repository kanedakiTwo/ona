/**
 * Reenfoque (2026-12-11): the catalogue's dishes repeated two weeks running
 * (lentejas on Sunday and again on Monday), because only the household's own
 * dishes looked at last week. Now a dish of the catalogue that came out last
 * week goes after the ones that didn't, as a soft rule: with a short
 * catalogue (a vegan household with little time has about 14 dishes) the
 * week repeats before leaving a meal empty or breaking the diet, an allergy
 * or the time limit.
 */
import { describe, it, expect } from 'vitest'
import type { DayMenu, DayTimeBudget } from '@ona/shared'
import { buildRandomMenu, defaultTemplate } from '../services/menuGenerator.js'
import { matchRecipes } from '../services/recipeMatcher.js'
import type { RecipeWithCourse } from '../services/matchableRecipes.js'

function recipe(id: string, name: string, totalTime: number, ingredients: string[]): RecipeWithCourse {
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
  } as RecipeWithCourse
}

const idsOf = (days: DayMenu[]) => days.flatMap((d) => Object.values(d ?? {}).flatMap((s) => (s?.dishes ?? []).flatMap((x) => (x.kind === 'recipe' ? [x.recipeId] : []))))
const slotsOf = (days: DayMenu[]) => days.flatMap((d, i) => (['lunch', 'dinner'] as const).map((m) => ({ day: i, meal: m, dishes: d?.[m]?.dishes ?? [] })))

/** The week drawn with last week's catalogue dishes (`lastWeekIds`, the last argument). */
function drawWeek(pool: RecipeWithCourse[], restrictions: string[], lastWeekIds?: ReadonlySet<string>, budgets?: Record<number, DayTimeBudget>) {
  return buildRandomMenu(defaultTemplate(), pool, 'winter', restrictions, new Set(), {}, undefined, undefined, undefined, undefined, undefined, budgets,
    undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
    lastWeekIds)
}

const PROTEINS = ['pollo', 'merluza', 'garbanzos cocidos', 'huevo', 'lentejas cocidas', 'ternera', 'tofu', 'salmón']

describe('a catalogue dish of last week goes after the ones that did not come out', () => {
  it('with catalogue to spare, the new week repeats none of last week', () => {
    const pool = Array.from({ length: 48 }, (_, i) => recipe(`r${i}`, `Plato ${i}`, 25, [PROTEINS[i % PROTEINS.length], 'patata']))
    for (let n = 0; n < 15; n++) {
      const last = new Set(idsOf(drawWeek(pool, []).days))
      expect(last.size).toBe(14)
      const next = idsOf(drawWeek(pool, [], last).days)
      expect(next.length).toBe(14)
      expect(next.filter((id) => last.has(id))).toEqual([])
    }
  })

  it('with a short catalogue (vegan, nuts allergy, little time), no meal is empty and it repeats within the diet and allergy', () => {
    const vegan = Array.from({ length: 14 }, (_, i) => recipe(`v${i}`, `Guiso vegetal ${i}`, 25, [i % 2 ? 'garbanzos cocidos' : 'lentejas cocidas', 'espinacas']))
    const nuts = Array.from({ length: 10 }, (_, i) => recipe(`n${i}`, `Ensalada con nueces ${i}`, 15, ['nueces', 'lechuga']))
    const meat = Array.from({ length: 20 }, (_, i) => recipe(`m${i}`, `Pollo al horno ${i}`, 20, ['pollo', 'patata']))
    const restrictions = ['vegano', 'sin frutos secos']
    const quick: Record<number, DayTimeBudget> = Object.fromEntries([0, 1, 2, 3, 4].map((d) => [d, { mode: 'total', minutes: 30 } as DayTimeBudget]))
    const base = { meal: 'lunch' as const, season: 'winter' as const, usedRecipeIds: new Set<string>(), restrictions, favoriteRecipeIds: new Set<string>(), dayIndex: 0 }
    // The allergy and the diet leave the 14 vegan dishes only.
    expect(matchRecipes([...vegan, ...nuts, ...meat], base).map((r) => r.id).sort()).toEqual(vegan.map((r) => r.id).sort())

    // Last week took 10 of the 14: this week has 4 fresh ones for 14 meals.
    const last = new Set(vegan.slice(0, 10).map((r) => r.id))
    for (let n = 0; n < 10; n++) {
      const { days, warnings } = drawWeek([...vegan, ...nuts, ...meat], restrictions, last, quick)
      for (const s of slotsOf(days)) expect(s.dishes.length, `${s.meal} d${s.day}`).toBeGreaterThan(0)
      expect(warnings.filter((w) => w.startsWith('no_main_available'))).toEqual([])
      const ids = idsOf(days)
      expect(ids.every((id) => id.startsWith('v'))).toBe(true)
      // The four that did not come out last week are all in.
      for (const r of vegan.slice(10)) expect(ids).toContain(r.id)
    }
  })
})
