/**
 * 2026-12-10 (Miguel): «me aparecen muchos días de la semana tipo vacíos». A
 * household with 30 min in total every day asked for a guiso on Tuesdays and
 * a pizza on Fridays; every guiso and pizza takes longer in total, so the
 * week type wrote «Guisos» / «Pizza» with no recipe, week after week. A
 * dish type asked for by name now lets the day's time limit give way (as a
 * free slot does), before writing the type with no recipe.
 */
import { describe, expect, it } from 'vitest'
import type { DayMenu, DayTemplate, DayTimeBudget } from '@ona/shared'
import { buildRandomMenu } from '../services/menuGenerator.js'
import type { RecipeWithCourse } from '../services/matchableRecipes.js'
import type { DishSpec } from '../services/weekTypePlan.js'

const recipe = (id: string, name: string, dishTypes: string[], totalTime: number) =>
  ({
    id,
    name,
    meals: ['lunch', 'dinner'],
    seasons: [],
    frequency: null,
    tags: [],
    allergens: [],
    course: 'main',
    dishTypes,
    activeTime: 15,
    totalTime,
    ingredients: [{ ingredientId: `i-${id}`, ingredientName: `verdura ${id}`, quantity: 100, unit: 'g', allergenTags: [] }],
  }) as unknown as RecipeWithCourse

const quick = Array.from({ length: 20 }, (_, i) => recipe(`q${i}`, `Plato rápido ${i}`, [], 20))
const guiso = recipe('guiso', 'Lentejas estofadas', ['guisos', 'legumbres'], 60)
const pizza = recipe('pizza', 'Pizza margarita casera', ['pizza', 'italiano'], 45)
const lunchDinner: DayTemplate[] = Array.from({ length: 7 }, () => ({ lunch: true, dinner: true }))
const thirtyTotal: Record<number, DayTimeBudget> = Object.fromEntries(Array.from({ length: 7 }, (_, d) => [d, { mode: 'total', minutes: 30 }]))

function week(slotSpecs: Record<string, DishSpec[]>, budget = thirtyTotal): DayMenu[] {
  return buildRandomMenu(
    lunchDinner, [...quick, guiso, pizza], 'winter', [], new Set(), {}, undefined, undefined, undefined, undefined, undefined, budget, undefined, undefined,
    undefined, undefined, undefined, undefined, slotSpecs,
  ).days
}

describe('a dish type of the semana tipo with a tight time limit', () => {
  it('takes the guiso and the pizza that only take longer than the day allows, instead of writing the type', () => {
    for (let i = 0; i < 5; i++) {
      const days = week({ '1:lunch': [{ kind: 'type', type: 'guisos' }], '4:dinner': [{ kind: 'type', type: 'pizza' }] })
      expect(days[1].lunch?.dishes?.[0]).toMatchObject({ kind: 'recipe', recipeId: 'guiso', fromWeekType: { type: 'guisos' } })
      expect(days[4].dinner?.dishes?.[0]).toMatchObject({ kind: 'recipe', recipeId: 'pizza', fromWeekType: { type: 'pizza' } })
    }
  })

  it('the free slots still keep the day’s limit while something fits', () => {
    const days = week({ '1:lunch': [{ kind: 'type', type: 'guisos' }] })
    const free = days.flatMap((d, day) => Object.entries(d).flatMap(([meal, s]) => (day === 1 && meal === 'lunch' ? [] : (s?.dishes ?? []))))
    expect(free.every((x) => x.kind !== 'recipe' || x.recipeId.startsWith('q'))).toBe(true)
  })

  it('with no recipe of the type at all, the type is still written (as before)', () => {
    const days = week({ '2:lunch': [{ kind: 'type', type: 'ceviche' }] })
    expect(days[2].lunch?.dishes?.[0]).toMatchObject({ fromWeekType: { type: 'ceviche', missing: true } })
  })
})
