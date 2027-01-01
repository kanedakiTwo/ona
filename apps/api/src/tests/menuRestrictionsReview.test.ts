/**
 * PRO-364: which saved slots the review may still change. Days already past
 * and today's meals past their hour (the shopping list's cutoffs) stay.
 * PRO-1067: fixed slots, hand picks and the «En lugar de …» of the card.
 * PRO-1285: «sin embutidos» and «sin sal», the replacement's time, and the
 * warnings Mimo reads.
 */
import { describe, it, expect } from 'vitest'
import { replacedDishLine, type DayMenu, type RecipeDish } from '@ona/shared'
import { pickReplacement, reviewDays, savedRestrictions, slotIsAhead, type ReviewDaysInput } from '../services/menuRestrictionsReview.js'
import { compileRestrictions, violatesRestrictions } from '../services/dietaryRestrictions.js'
import type { MatcherOptions } from '../services/recipeMatcher.js'
import type { RecipeWithCourse } from '../services/matchableRecipes.js'
import { mealLinesForDay } from '../services/menuText.js'
import { mealLinesWithFacts } from '../services/assistant/menuFacts.js'

// Saturday 2026-10-24, 13:30 in Madrid (11:30 UTC, CEST). Week of Monday 2026-10-19.
const now = new Date('2026-10-24T11:30:00Z')

describe('slotIsAhead', () => {
  it('days before today are past', () => {
    expect(slotIsAhead('2026-10-19', 0, 'lunch', now)).toBe(false)
    expect(slotIsAhead('2026-10-19', 4, 'dinner', now)).toBe(false)
    expect(slotIsAhead('2026-10-12', 6, 'dinner', now)).toBe(false)
  })

  it('today: only the meals not past yet', () => {
    expect(slotIsAhead('2026-10-19', 5, 'breakfast', now)).toBe(false)
    expect(slotIsAhead('2026-10-19', 5, 'lunch', now)).toBe(true)
    expect(slotIsAhead('2026-10-19', 5, 'dinner', now)).toBe(true)
    const evening = new Date('2026-10-24T17:00:00Z') // 19:00 Madrid
    expect(slotIsAhead('2026-10-19', 5, 'lunch', evening)).toBe(false)
    expect(slotIsAhead('2026-10-19', 5, 'snack', evening)).toBe(false)
    expect(slotIsAhead('2026-10-19', 5, 'dinner', evening)).toBe(true)
  })

  it('tomorrow and next week are ahead', () => {
    expect(slotIsAhead('2026-10-19', 6, 'breakfast', now)).toBe(true)
    expect(slotIsAhead('2026-10-26', 5, 'lunch', now)).toBe(true)
  })
})

// ─── PRO-1067: what the review does with each dish ──────────

const WEEK = '2026-10-26' // the Monday after `now`
const pizza: RecipeDish = { kind: 'recipe', recipeId: 'pizza', recipeName: 'Pizza margarita', course: 'main' }

/** Pizza on Saturday's lunch, and its leftover on Sunday's. */
function weekWithPizza(): DayMenu[] {
  const days: DayMenu[] = [{}, {}, {}, {}, {}, {}, {}]
  days[5] = { lunch: { dishes: [{ ...pizza }] } }
  days[6] = { lunch: { dishes: [{ ...pizza, variant: 'leftover', leftoverOf: { day: 5, meal: 'lunch', dishPosition: 0 } }] } }
  return days
}

function input(over: Partial<ReviewDaysInput> = {}): ReviewDaysInput {
  return {
    days: weekWithPizza(),
    weekStart: WEEK,
    now,
    breaks: (id) => id === 'pizza',
    breaksSaved: (id) => id === 'pizza',
    handPicked: () => false,
    pick: async () => ({ id: 'lentejas', name: 'Lentejas guisadas', course: 'main' }),
    ...over,
  }
}

const saturday = (days: DayMenu[]) => days[5].lunch!.dishes[0] as RecipeDish
const sunday = (days: DayMenu[]) => days[6].lunch!.dishes[0] as RecipeDish
const pickedByHand = (day: number, meal: string, id: string) => day === 5 && meal === 'lunch' && id === 'pizza'

describe('reviewDays (PRO-1067)', () => {
  it('(1) a «Fijada» slot is changed too, safety first, and says so', async () => {
    // The review no longer reads `menus.locked`: a fixed slot goes the same way as any other.
    const out = await reviewDays(input())
    expect(saturday(out.days).recipeId).toBe('lentejas')
    expect(saturday(out.days).replaced).toEqual({ recipeName: 'Pizza margarita', reason: 'restrictions' })
    expect(saturday(out.days).restrictionConflict).toBeUndefined()
    expect(out.swapped).toEqual([
      { day: 5, meal: 'lunch', before: 'Pizza margarita', after: 'Lentejas guisadas' },
      { day: 6, meal: 'lunch', before: 'Pizza margarita', after: 'Lentejas guisadas' },
    ])
  })

  it('(1) nothing else fits: it stays, with the warning', async () => {
    const out = await reviewDays(input({ pick: async () => null }))
    expect(saturday(out.days)).toMatchObject({ recipeId: 'pizza', restrictionConflict: true })
    expect(out.warned.map((w) => w.day)).toEqual([5, 6])
  })

  it('(2) picked by hand breaking a rule it already had: stays as it is', async () => {
    const out = await reviewDays(input({ handPicked: pickedByHand, breaksSaved: () => false }))
    expect(out.changed).toBe(false)
    expect(saturday(out.days)).toEqual(pizza)
    // Its leftover follows the hand pick.
    expect(sunday(out.days).recipeId).toBe('pizza')
    expect(out.swapped).toEqual([])
    expect(out.warned).toEqual([])
  })

  it('(2) picked by hand, but what was just saved is what it breaks: changed', async () => {
    const out = await reviewDays(input({ handPicked: pickedByHand }))
    expect(saturday(out.days).recipeId).toBe('lentejas')
    expect(sunday(out.days).recipeId).toBe('lentejas')
  })

  it('(3) the new dish and its leftover carry «En lugar de …» for the card', async () => {
    const out = await reviewDays(input())
    expect(sunday(out.days)).toMatchObject({ recipeId: 'lentejas', variant: 'leftover', replaced: { recipeName: 'Pizza margarita', reason: 'restrictions' } })
    expect(replacedDishLine(saturday(out.days).replaced!)).toBe('En lugar de «Pizza margarita», que no encaja con vuestras alergias o dieta')
    // PRO-345's lines don't change.
    expect(replacedDishLine({ recipeName: 'Fajitas de pollo', reason: 'diet' })).toBe('En lugar de «Fajitas de pollo», que ha cambiado y ya no encaja con vuestra dieta')
  })

  it('savedRestrictions: only what wasn’t there before', () => {
    expect(savedRestrictions(['sin gluten', 'Sin lactosa'], ['sin lactosa '])).toEqual(['sin gluten'])
    expect(savedRestrictions(['sin gluten'], ['sin gluten'])).toEqual([])
    expect(savedRestrictions(['vegetariano'], [])).toEqual(['vegetariano'])
  })
})

// ─── PRO-1285: «el peque · 0–2 · sin embutidos» (Marta y Jorge, 2026-11-18 y 24) ──────────

const recipe = (id: string, name: string, totalTime: number | null, ingredients: string[]) =>
  ({
    id,
    name,
    meals: ['lunch', 'dinner'],
    seasons: [],
    frequency: null,
    tags: [],
    allergens: [],
    course: 'main',
    totalTime,
    ingredients: ingredients.map((n, i) => ({ ingredientId: `${id}-${i}`, ingredientName: n, quantity: 100, unit: 'g', allergenTags: [] })),
  }) as unknown as RecipeWithCourse

const sandwich = recipe('sandwich', 'Sándwich mixto', 15, ['pan de molde', 'queso gouda', 'jamón de york'])
const guisantes = recipe('guisantes', 'Guisantes lágrima', 7, ['guisantes lágrima', 'jamón serrano', 'cebolla'])
const lentejas = recipe('lentejas-chorizo', 'Lentejas con verduras', 25, ['lentejas', 'zanahoria', 'chorizo'])
const pizza4 = recipe('pizza-bacon', 'Pizza casera', 20, ['masa de pizza', 'tomate', 'beicon ahumado'])
const costillas = recipe('costillas', 'Costillas a la riojana', 51, ['costillas de cerdo', 'patata', 'sal'])
const pollo = recipe('pollo', 'Pollo a la plancha con calabacín', 20, ['pechuga de pollo', 'calabacín', 'sal', 'aceite de oliva'])
const anchoas = recipe('anchoas', 'Tosta de anchoas', 10, ['pan', 'anchoas en aceite', 'tomate'])
const merluza = recipe('merluza', 'Merluza a la sidra con patatas', 30, ['merluza', 'sidra', 'patata'])
const LEO = ['sin sal', 'sin azúcar', 'sin miel', 'sin embutidos']

describe('«sin embutidos» (PRO-1285)', () => {
  const rules = compileRestrictions(LEO)

  it('any jamón, chorizo or bacon breaks it; fresh pork, chicken «jamoncitos» and plain salt don\'t', () => {
    for (const r of [sandwich, guisantes, lentejas, pizza4]) expect(violatesRestrictions(r, rules)).toBe(true)
    expect(violatesRestrictions(recipe('lomo', 'Lomo a la plancha', 15, ['lomo de cerdo fresco', 'sal']), rules)).toBe(false)
    expect(violatesRestrictions(recipe('jamoncitos', 'Jamoncitos de pollo al horno', 40, ['jamoncitos de pollo', 'sal']), rules)).toBe(false)
    // «Sin sal»: the salt is left out of the ración; what carries it can't be.
    expect(violatesRestrictions(pollo, rules)).toBe(false)
    expect(violatesRestrictions(costillas, rules)).toBe(false)
    expect(violatesRestrictions(anchoas, rules)).toBe(true)
    expect(violatesRestrictions(sandwich, compileRestrictions(['sin sal']))).toBe(true)
  })

  it('«fiambres», «nada de embutido» and «carne procesada» mean the same', () => {
    for (const r of ['fiambres', 'nada de embutido', 'Carne procesada', 'sin embutido']) {
      expect(violatesRestrictions(sandwich, compileRestrictions([r]))).toBe(true)
    }
  })

  it('the dish put instead never has embutido, and takes no longer than the one it replaces', () => {
    const options: MatcherOptions = { meal: 'lunch', season: 'autumn', usedRecipeIds: new Set(), restrictions: [], favoriteRecipeIds: new Set() }
    const pool = [sandwich, guisantes, lentejas, pizza4, costillas, pollo, anchoas]
    for (let i = 0; i < 40; i++) {
      expect(pickReplacement({ pool, preferred: pool, options }, 'main', merluza, rules)?.id).toBe('pollo')
      // Nothing as quick: the slot's own pool (its time cap is `slotPickOptions`'), still nothing forbidden.
      const slow = pickReplacement({ pool: [sandwich, costillas], preferred: [sandwich, costillas], options }, 'main', merluza, rules)
      expect(slow?.id).toBe('costillas')
    }
    expect(pickReplacement({ pool: [sandwich, guisantes], preferred: [], options }, 'main', merluza, rules)).toBeNull()
  })

  it('Tuesday\'s hummus becomes a dish without embutido; with nothing that fits, the warning', async () => {
    const hummus: RecipeDish = { kind: 'recipe', recipeId: 'hummus', recipeName: 'Hummus casero', course: 'main' }
    const days: DayMenu[] = [{}, { lunch: { dishes: [{ ...hummus }] } }, {}, {}, {}, {}, {}]
    const byId = new Map([sandwich, pollo].map((r) => [r.id, r]))
    const options: MatcherOptions = { meal: 'lunch', season: 'autumn', usedRecipeIds: new Set(), restrictions: [], favoriteRecipeIds: new Set() }
    const out = await reviewDays(input({
      days,
      breaks: (id) => id === 'hummus',
      pick: async () => pickReplacement({ pool: [...byId.values()], preferred: [...byId.values()], options }, 'main', undefined, rules),
    }))
    expect((out.days[1].lunch!.dishes[0] as RecipeDish).recipeId).toBe('pollo')
  })
})

describe('the warnings go when the restriction goes, and Mimo reads them (PRO-1285)', () => {
  const conflicted = (): DayMenu[] => {
    const days: DayMenu[] = [{}, {}, {}, {}, {}, {}, {}]
    days[5] = { lunch: { dishes: [{ kind: 'recipe', recipeId: 'espaguetis', recipeName: 'Espaguetis con almejas', restrictionConflict: true }] } }
    return days
  }

  it('Mimo reads «No encaja…» like the card, and «En lugar de …»', () => {
    expect(mealLinesForDay(conflicted()[5])).toEqual(['comida: Espaguetis con almejas [en la app: No encaja con las alergias o la dieta de casa]'])
    const replaced: DayMenu = { lunch: { dishes: [{ kind: 'recipe', recipeId: 'pollo', recipeName: 'Pollo', replaced: { recipeName: 'Hummus casero', reason: 'restrictions' } }] } }
    expect(mealLinesForDay(replaced)[0]).toBe('comida: Pollo [en la app: En lugar de «Hummus casero», que no encaja con vuestras alergias o dieta]')
    const facts = mealLinesWithFacts([{}, {}, {}, {}, {}, conflicted()[5]], 5, new Map([['espaguetis', { totalTime: 25 }]]), 2)
    expect(facts).toEqual(['comida · 2 raciones: Espaguetis con almejas (25 min) [recipeId espaguetis] [en la app: No encaja con las alergias o la dieta de casa]'])
  })

  it('once nothing breaks the dish, the review drops the warning and Mimo stops reading it', async () => {
    const out = await reviewDays(input({ days: conflicted(), breaks: () => false, breaksSaved: () => false }))
    expect(out.changed).toBe(true)
    expect((out.days[5].lunch!.dishes[0] as RecipeDish).restrictionConflict).toBeUndefined()
    expect(mealLinesForDay(out.days[5])).toEqual(['comida: Espaguetis con almejas'])
  })
})
