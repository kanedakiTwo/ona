/**
 * PRO-1367: a dish written in the «semana tipo» with the name of one of the
 * household's recipes («Lentejas guisadas») is that recipe, so tapping it in
 * the menu opens it — in the weeks drawn from now on (`planWeekType`) and in
 * the ones already made (`linkWrittenDishes`, on every menu response).
 */
import { describe, expect, it } from 'vitest'
import { fullWeekTypeDays, weekTypeChipOf, type DayMenu, type WeekTypeDays } from '@ona/shared'
import { ownRecipeNamed, planWeekType } from '../services/weekTypePlan.js'
import { isWrittenWeekTypeDish, linkWrittenDishes } from '../services/weekTypeWrittenDish.js'
import type { RecipeWithCourse } from '../services/matchableRecipes.js'

const W1 = '2026-12-07' // a Monday

function recipe(id: string, name: string, over: Partial<RecipeWithCourse> = {}): RecipeWithCourse {
  return {
    id,
    name,
    authorId: null,
    meals: ['lunch', 'dinner'],
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    frequency: null,
    tags: [],
    allergens: [],
    course: null,
    dishTypes: [],
    ingredients: [{ ingredientId: `i-${id}`, ingredientName: 'lenteja pardina', quantity: 300, unit: 'g', allergenTags: [] }],
    ...over,
  } as RecipeWithCourse
}

const OWN = recipe('mis-lentejas', 'Lentejas guisadas', { authorId: 'carmen', course: 'main' })
const CATALOGUE = recipe('lentejas-catalogo', 'Lentejas guisadas')

function mondayLunch(label: string): WeekTypeDays {
  const days = fullWeekTypeDays()
  days[0].lunch = { options: [{ kind: 'fixed', label, items: [] }], since: W1 }
  return days
}

describe('ownRecipeNamed', () => {
  it('finds the household’s recipe by its very name, accents and case aside', () => {
    expect(ownRecipeNamed('lentejas  GUISADAS', [CATALOGUE, OWN])?.id).toBe('mis-lentejas')
    expect(ownRecipeNamed('Lentejas guisadas', [CATALOGUE])).toBeNull()
    expect(ownRecipeNamed('Lentejas', [OWN])).toBeNull()
    expect(ownRecipeNamed('  ', [OWN])).toBeNull()
  })
})

describe('the week type draws the household’s recipe for a dish written with its name', () => {
  it('puts the recipe (it opens), with the «Semana tipo» chip', () => {
    const plan = planWeekType(mondayLunch('Lentejas guisadas'), W1, { recipes: [CATALOGUE, OWN], restrictions: [] })
    const spec = plan.specs['0:lunch']
    expect(spec).toEqual([{ kind: 'preset', dish: { kind: 'recipe', recipeId: 'mis-lentejas', recipeName: 'Lentejas guisadas', course: 'main', fixedDish: true } }])
    const dish = spec[0].kind === 'preset' ? spec[0].dish : null
    expect(weekTypeChipOf(dish ? [dish] : [])).toEqual({ label: 'Semana tipo', missing: false, type: null })
  })

  it('with no recipe of that name, it stays written as before', () => {
    const plan = planWeekType(mondayLunch('Sándwich mixto'), W1, { recipes: [OWN], restrictions: [] })
    expect(plan.specs['0:lunch']).toEqual([{ kind: 'preset', dish: { kind: 'note', text: 'Sándwich mixto', fixedDish: true } }])
  })

  it('a recipe vetoed this week is not put: written as before', () => {
    const plan = planWeekType(mondayLunch('Lentejas guisadas'), W1, { recipes: [OWN], restrictions: [], bannedRecipeIds: new Set(['mis-lentejas']) })
    expect(plan.specs['0:lunch']).toEqual([{ kind: 'preset', dish: { kind: 'note', text: 'Lentejas guisadas', fixedDish: true } }])
  })

  it('a recipe that breaks an allergy is not put: the slot is free and says why', () => {
    const wheat = recipe('mis-lentejas', 'Lentejas guisadas', { authorId: 'carmen', ingredients: [{ ingredientId: 'harina', ingredientName: 'harina de trigo', quantity: 20, unit: 'g', allergenTags: ['gluten'] }] } as Partial<RecipeWithCourse>)
    const plan = planWeekType(mondayLunch('Lentejas guisadas'), W1, { recipes: [wheat], restrictions: ['sin gluten'] })
    expect(plan.specs['0:lunch']).toBeUndefined()
    expect(plan.conflicts).toEqual([{ dayIndex: 0, meal: 'lunch', dish: 'Lentejas guisadas' }])
  })
})

describe('a week already made with the dish written', () => {
  const days: DayMenu[] = [
    {
      lunch: { dishes: [{ kind: 'note', text: 'Lentejas guisadas', fixedDish: true }] },
      dinner: { dishes: [{ kind: 'recipe', recipeId: 'tortilla', recipeName: 'Tortilla francesa con calabacín' }] },
    },
    { lunch: { dishes: [{ kind: 'note', text: 'Fijo: Lentejas guisadas', fixed: { items: [{ name: 'lentejas', quantity: 100, unit: 'g' }] } }] } },
    { lunch: { dishes: [{ kind: 'note', text: 'Lentejas guisadas' }] } },
  ]
  const own = [{ id: 'mis-lentejas', name: 'Lentejas guisadas', authorId: 'carmen', course: 'main' }]

  it('goes out as the household’s recipe; the rest as it was', () => {
    const out = linkWrittenDishes(days, own)
    expect(out[0].lunch!.dishes).toEqual([{ kind: 'recipe', recipeId: 'mis-lentejas', recipeName: 'Lentejas guisadas', course: 'main', fixedDish: true }])
    expect(out[0].dinner).toEqual(days[0].dinner)
    // A «Fijo: …» with its things and a note written by hand stay notes.
    expect(out[1]).toEqual(days[1])
    expect(out[2]).toEqual(days[2])
  })

  it('only the week type’s written dishes are looked at', () => {
    expect(days.flatMap((d) => Object.values(d).flatMap((s) => s!.dishes)).filter(isWrittenWeekTypeDish)).toHaveLength(1)
  })
})
