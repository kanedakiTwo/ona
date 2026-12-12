/**
 * Pure-logic tests for the recipe matcher. The matcher is the single
 * choke-point for every "pick a recipe for this slot" code path (whole-
 * week generation, single-slot regenerate, manual add, leftover clone).
 * Bugs here propagate everywhere, so changes get tests first.
 *
 * TDD note (PR 5): the bannedRecipeIds filter lands here (the pinnedType
 * one left with the «semana tipo», D-182).
 * These tests pin the new contract; the matcher implementation follows.
 */
import { describe, expect, it } from 'vitest'
import {
  findRecipeForSlot,
  matchRecipes,
  type MatcherOptions,
  type RecipeWithIngredients,
} from '../services/recipeMatcher.js'
import { cuisineBiasOf, tasteWeight } from '../services/menuTastes.js'
import { fichaMenuConstraints, withFichaFilters, type ReadableFact } from '../services/profile/reader.js'

// Fixture pool. Every recipe matches the baseline `lunch` + `spring`
// query so each test can vary only the predicate it exercises.
const RECIPES: RecipeWithIngredients[] = [
  {
    id: 'r1',
    name: 'Lentejas con chorizo',
    meals: ['lunch', 'dinner'],
    seasons: ['spring', 'autumn', 'winter'],
    tags: ['legumbres', 'mediterraneo'],
    ingredients: [{ ingredientId: 'i1', ingredientName: 'lentejas', quantity: 200, unit: 'g' }],
  },
  {
    id: 'r2',
    name: 'Crema de calabacín',
    meals: ['lunch', 'dinner'],
    seasons: ['spring', 'summer'],
    tags: ['cremas', 'ligero'],
    ingredients: [{ ingredientId: 'i2', ingredientName: 'calabacín', quantity: 400, unit: 'g' }],
  },
  {
    id: 'r3',
    name: 'Pizza margarita',
    meals: ['lunch', 'dinner'],
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    tags: ['pizza', 'mediterraneo'],
    ingredients: [{ ingredientId: 'i3', ingredientName: 'masa', quantity: 250, unit: 'g' }],
  },
]

const baseOptions: MatcherOptions = {
  meal: 'lunch',
  season: 'spring',
  usedRecipeIds: new Set(),
  restrictions: [],
  favoriteRecipeIds: new Set(),
}

describe('matchRecipes: availableEquipment (user_memories.equipment)', () => {
  const oven = {
    id: 'rx',
    name: 'Pollo al horno',
    meals: ['lunch', 'dinner'],
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    tags: [],
    equipment: ['horno'],
    ingredients: [{ ingredientId: 'i', ingredientName: 'pollo', quantity: 1, unit: 'u' }],
  }
  const stove = { ...oven, id: 'ry', name: 'Estofado', equipment: ['olla express'] }
  const noeq = { ...oven, id: 'rz', name: 'Ensalada', equipment: [] }

  it('excludes recipes whose required equipment is not in the user-owned set', () => {
    const out = matchRecipes([oven, stove, noeq], {
      ...baseOptions,
      availableEquipment: new Set(['horno']), // user has oven, no pressure cooker
    })
    expect(out.map((r) => r.id).sort()).toEqual(['rx', 'rz'])
  })

  it('is accent-insensitive — "Olla Exprés" set matches "olla express" recipe', () => {
    const out = matchRecipes([stove], {
      ...baseOptions,
      availableEquipment: new Set(['olla express']), // already normalised
    })
    expect(out.map((r) => r.id)).toEqual(['ry'])
  })

  it('treats empty/undefined recipe.equipment as no requirement', () => {
    const out = matchRecipes([noeq], { ...baseOptions, availableEquipment: new Set(['horno']) })
    expect(out.map((r) => r.id)).toEqual(['rz'])
  })

  it('absent or empty availableEquipment is a no-op (user hasn\'t completed onboarding)', () => {
    const out = matchRecipes([oven, stove, noeq], baseOptions)
    expect(out.length).toBe(3)
  })
})

describe('matchRecipes: time budget (user_memories.time_available, PRO-138)', () => {
  const base = {
    id: 'q1',
    name: 'Tostada',
    meals: ['breakfast', 'lunch'],
    seasons: ['spring'],
    tags: [],
    ingredients: [],
  }
  const ids = (out: Array<{ id: string }>) => out.map((r) => r.id).sort()

  it('total mode: 20 min of prep but 120 in total does not fit in 30', () => {
    const stew = { ...base, id: 'stew', prepTime: 20, totalTime: 120 }
    expect(matchRecipes([stew], { ...baseOptions, timeBudget: { mode: 'total', minutes: 30 } })).toHaveLength(0)
  })

  it('total mode without totalTime uses prep + cook', () => {
    const a = { ...base, id: 'a', prepTime: 10, cookTime: 15 }
    const b = { ...base, id: 'b', prepTime: 10, cookTime: 40 }
    expect(ids(matchRecipes([a, b], { ...baseOptions, timeBudget: { mode: 'total', minutes: 30 } }))).toEqual(['a'])
  })

  it('work mode: 15 min of work and 200 in total fits in 20', () => {
    const cocido = { ...base, id: 'cocido', prepTime: 20, activeTime: 15, totalTime: 200 }
    expect(ids(matchRecipes([cocido], { ...baseOptions, timeBudget: { mode: 'activo', minutes: 20 } }))).toEqual(['cocido'])
  })

  it('work mode without activeTime uses prepTime', () => {
    const a = { ...base, id: 'a', prepTime: 15, totalTime: 90 }
    const b = { ...base, id: 'b', prepTime: 35, totalTime: 50 }
    expect(ids(matchRecipes([a, b], { ...baseOptions, timeBudget: { mode: 'activo', minutes: 20 } }))).toEqual(['a'])
  })

  it('a recipe without the time the limit is about does not pass on a limited day', () => {
    const none = { ...base, id: 'none' }
    const onlyCook = { ...base, id: 'onlyCook', cookTime: 10 }
    expect(matchRecipes([none], { ...baseOptions, timeBudget: { mode: 'total', minutes: 30 } })).toHaveLength(0)
    expect(matchRecipes([none, onlyCook], { ...baseOptions, timeBudget: { mode: 'activo', minutes: 30 } })).toHaveLength(0)
  })

  it('without a limit every recipe passes, timed or not', () => {
    const recipes = [
      { ...base, id: 'none' },
      { ...base, id: 'slow', prepTime: 30, totalTime: 240 },
    ]
    expect(matchRecipes(recipes, baseOptions)).toHaveLength(2)
    expect(matchRecipes(recipes, { ...baseOptions, timeBudget: null })).toHaveLength(2)
    expect(matchRecipes(recipes, { ...baseOptions, timeBudget: { mode: 'total', minutes: 0 } })).toHaveLength(2)
  })

  it('legacy maxPrepMinutes is a total-time limit', () => {
    const quick = { ...base, id: 'quick', prepTime: 10 }
    const slow = { ...base, id: 'slow', prepTime: 10, totalTime: 90 }
    expect(ids(matchRecipes([quick, slow], { ...baseOptions, maxPrepMinutes: 30 }))).toEqual(['quick'])
    expect(matchRecipes([slow], { ...baseOptions, maxPrepMinutes: 0 })).toHaveLength(1)
    expect(matchRecipes([slow], { ...baseOptions, maxPrepMinutes: -5 })).toHaveLength(1)
  })
})

describe('matchRecipes: dislikes (user_memories)', () => {
  it('excludes recipes whose ingredients contain a disliked name', () => {
    const out = matchRecipes(RECIPES, {
      ...baseOptions,
      dislikes: ['calabacín'],
    })
    expect(out.map((r) => r.id)).not.toContain('r2')
    expect(out.map((r) => r.id).sort()).toEqual(['r1', 'r3'])
  })

  it('is case-insensitive', () => {
    const out = matchRecipes(RECIPES, {
      ...baseOptions,
      dislikes: ['CALABACÍN'],
    })
    expect(out.map((r) => r.id)).not.toContain('r2')
  })

  it('treats empty / absent dislikes as a no-op', () => {
    expect(matchRecipes(RECIPES, { ...baseOptions, dislikes: [] }).length).toBe(3)
    expect(matchRecipes(RECIPES, baseOptions).length).toBe(3)
  })

  it('merges with restrictions — a recipe gets dropped if it hits either set', () => {
    const out = matchRecipes(RECIPES, {
      ...baseOptions,
      restrictions: ['lentejas'],
      dislikes: ['masa'],
    })
    expect(out.map((r) => r.id)).toEqual(['r2'])
  })
})

describe('matchRecipes: bannedRecipeIds', () => {
  it('excludes recipes whose ids appear in bannedRecipeIds', () => {
    const out = matchRecipes(RECIPES, {
      ...baseOptions,
      bannedRecipeIds: new Set(['r2']),
    })
    const ids = out.map((r) => r.id)
    expect(ids).not.toContain('r2')
    // The other two stay in the pool (they pass every other predicate).
    expect(ids).toEqual(expect.arrayContaining(['r1', 'r3']))
  })

  it('treats an empty bannedRecipeIds set as a no-op', () => {
    const out = matchRecipes(RECIPES, {
      ...baseOptions,
      bannedRecipeIds: new Set(),
    })
    expect(out.map((r) => r.id).sort()).toEqual(['r1', 'r2', 'r3'])
  })

  it('treats an absent bannedRecipeIds field as a no-op (backwards compat)', () => {
    // Existing call sites in menuGenerator + menus.ts pass MatcherOptions
    // without this field. The new filter must be opt-in.
    const out = matchRecipes(RECIPES, baseOptions)
    expect(out.map((r) => r.id).sort()).toEqual(['r1', 'r2', 'r3'])
  })

  it('bans win over favorites — a banned favorite is still excluded', () => {
    const out = matchRecipes(RECIPES, {
      ...baseOptions,
      favoriteRecipeIds: new Set(['r2']),
      bannedRecipeIds: new Set(['r2']),
    })
    expect(out.map((r) => r.id)).not.toContain('r2')
  })
})

describe('matchRecipes: allergies and diets (2026-10-07 regression)', () => {
  // r1 has chorizo (meat) in its name only — its ingredient is lentejas — so
  // the diet check must come from ingredients. r4 carries a gluten tag on
  // the recipe; r5 only on the ingredient's catalogue entry.
  const POOL: RecipeWithIngredients[] = [
    ...RECIPES,
    {
      id: 'r4',
      name: 'Espaguetis al pesto',
      meals: ['lunch'],
      seasons: ['spring'],
      tags: [],
      allergens: ['gluten', 'frutos_secos'],
      ingredients: [{ ingredientId: 'i4', ingredientName: 'espaguetis', quantity: 200, unit: 'g' }],
    },
    {
      id: 'r5',
      name: 'Pollo al curry',
      meals: ['lunch'],
      seasons: ['spring'],
      tags: [],
      ingredients: [
        { ingredientId: 'i5', ingredientName: 'pechuga de pollo', quantity: 300, unit: 'g' },
        { ingredientId: 'i6', ingredientName: 'curry en polvo', quantity: 5, unit: 'g', allergenTags: ['mostaza'] },
      ],
    },
  ]
  const ids = (restrictions: string[]) =>
    matchRecipes(POOL, { ...baseOptions, restrictions }).map((r) => r.id).sort()

  it('"sin gluten" drops recipes with gluten (recipe union or ingredient name)', () => {
    // r3's untagged "masa" (dough) counts as gluten since PRO-61's prudent
    // rules: any dough/flour that doesn't name a gluten-free base.
    expect(ids(['sin gluten'])).toEqual(['r1', 'r2', 'r5'])
  })

  it('"frutos secos" and "mostaza" use the allergen tags', () => {
    expect(ids(['frutos secos'])).not.toContain('r4')
    expect(ids(['mostaza'])).not.toContain('r5')
  })

  it('"vegetariano" drops meat by ingredient', () => {
    expect(ids(['vegetariano'])).not.toContain('r5')
    expect(ids(['vegetariano'])).toContain('r2')
  })
})

// PRO-1201: the ficha's cuisines and the cook's level weigh the draw.
describe('findRecipeForSlot: cuisines and cooking level of the ficha (PRO-1201)', () => {
  const dish = (id: string, cuisine: string | null, difficulty: string = 'medium'): RecipeWithIngredients => ({
    id,
    name: id,
    meals: ['lunch'],
    seasons: ['spring'],
    tags: [],
    internalTags: cuisine ? [`cocina:${cuisine}`] : [],
    difficulty,
    ingredients: [{ ingredientId: `i-${id}`, ingredientName: `ingrediente ${id}`, quantity: 100, unit: 'g' }],
  })
  const japonesa = dish('japonesa', 'japonesa')
  const espanola = dish('espanola', 'espanola')
  const mexicana = dish('mexicana', 'mexicana')
  const dificil = dish('dificil', 'espanola', 'hard')
  const facil = dish('facil', 'espanola', 'easy')

  const draws = (pool: RecipeWithIngredients[], tastes?: MatcherOptions['tastes'], n = 1000) => {
    const count: Record<string, number> = {}
    for (let i = 0; i < n; i++) {
      const r = findRecipeForSlot(pool, { ...baseOptions, tastes })!
      count[r.id] = (count[r.id] ?? 0) + 1
    }
    return (id: string) => count[id] ?? 0
  }

  it('«asiática: 20»: a Japanese recipe comes out much less than a Spanish one', () => {
    const got = draws([japonesa, espanola], { cuisineBias: { asiatica: 20 } })
    expect(got('japonesa')).toBeGreaterThan(0)
    expect(got('japonesa') * 3).toBeLessThan(got('espanola'))
  })

  it('«mexicana: 90»: a Mexican recipe comes out more; Spanish stays neutral', () => {
    const got = draws([mexicana, espanola], { cuisineBias: { mexicana: 90 } })
    expect(got('mexicana')).toBeGreaterThan(got('espanola') * 1.2)
  })

  it('«easy»: a hard recipe almost never; «medium» a little less; «advanced» as before', () => {
    expect(draws([dificil, facil], { cookingSkill: 'easy' })('dificil')).toBeLessThan(150)
    expect(tasteWeight(dificil, { cookingSkill: 'medium' })).toBe(0.7)
    expect(tasteWeight(dificil, { cookingSkill: 'advanced' })).toBe(1)
    expect(tasteWeight(facil, { cookingSkill: 'easy' })).toBe(1)
  })

  it('without a ficha (or a cuisine it doesn\'t name, or a recipe without one) the weight is as today', () => {
    expect(tasteWeight(japonesa, undefined)).toBe(1)
    expect(tasteWeight(japonesa, {})).toBe(1)
    expect(tasteWeight(espanola, { cuisineBias: { asiatica: 90 } })).toBe(1)
    expect(tasteWeight(dish('propia', null), { cuisineBias: { asiatica: 10 }, cookingSkill: 'easy' })).toBe(1)
    const got = draws([japonesa, espanola])
    expect(Math.abs(got('japonesa') - got('espanola'))).toBeLessThan(150)
  })

  it('a family covers its cuisines and a named cuisine wins over its family', () => {
    expect(tasteWeight(japonesa, { cuisineBias: { asiatica: 90 } })).toBe(1.5)
    expect(tasteWeight(japonesa, { cuisineBias: { asiatica: 90, japonesa: 10 } })).toBe(0.15)
    expect(tasteWeight(dish('asia', 'asiatica'), { cuisineBias: { japonesa: 85 } })).toBe(1.5)
    expect(tasteWeight(espanola, { cuisineBias: { mediterranea: 30 } })).toBe(0.15)
    expect(cuisineBiasOf({ 'Oriente Medio': 120, Española: '50', mala: 'x' })).toEqual({ 'oriente-medio': 100, espanola: 50 })
  })
})

<<<<<<< 05f20f46a380d8cc00436bed0526937cb1d02e59
// PRO-1419 (Familia Ruiz, 2026-12-09): a dish the household told Mimo it
// doesn't want is saved as an affinity −2 of kind `dish` and never comes back.
describe('findRecipeForSlot: a dish the household rejected (PRO-1419)', () => {
  const dish = (id: string, name: string, ingredientName: string): RecipeWithIngredients => ({
    id,
    name,
    meals: ['lunch'],
    seasons: ['spring'],
    tags: [],
    ingredients: [{ ingredientId: `i-${id}`, ingredientName, quantity: 100, unit: 'g' }],
  })
  const vegetal = dish('vegetal', 'Pasta boloñesa vegetal', 'soja texturizada')
  const conCarne = dish('carne', 'Macarrones con tomate y carne picada', 'carne picada')
  const tortilla = dish('tortilla', 'Tortilla de patatas', 'patata')
  const rejected = (value: unknown): ReadableFact => ({
    id: 'f1', subjectUserId: null, subjectPersonId: null, type: 'affinity', value,
    origin: 'user', confidence: 1, validUntil: null, sourceMemoryId: null, status: 'active',
  })
  const filtersFor = (value: unknown) =>
    withFichaFilters({ dislikes: [], availableEquipment: undefined }, fichaMenuConstraints({ householdId: 'h1', portrait: null, persons: [], facts: [rejected(value)] }))

  it('1.000 draws (week, autopilot, «Aleatorio» share this pick): the rejected dish never comes out', () => {
    const filters = filtersFor({ kind: 'dish', target: 'Pasta boloñesa vegetal', score: -2 })
    expect(filters.dislikes).toEqual(['pasta boloñesa vegetal'])
    const count: Record<string, number> = {}
    for (let i = 0; i < 1000; i++) {
      const r = findRecipeForSlot([vegetal, conCarne, tortilla], { ...baseOptions, ...filters })!
      count[r.id] = (count[r.id] ?? 0) + 1
    }
    expect(count.vegetal ?? 0).toBe(0)
    // Only that dish: another pasta and the rest still come out.
    expect(count.carne).toBeGreaterThan(0)
    expect(count.tortilla).toBeGreaterThan(0)
  })

  it('also when Mimo saved it as an ingredient, or with another kind; a style, a −1 or a positive leave it in', () => {
    expect(filtersFor({ kind: 'ingredient', target: 'Pasta boloñesa vegetal', score: -2 }).dislikes).toEqual(['pasta boloñesa vegetal'])
    expect(filtersFor({ kind: 'recipe', target: 'Pasta boloñesa vegetal', score: -2 }).dislikes).toEqual(['pasta boloñesa vegetal'])
    expect(filtersFor({ kind: 'dish', target: 'Pasta boloñesa vegetal', score: -1 }).dislikes).toEqual([])
    expect(filtersFor({ kind: 'dish', target: 'Pasta boloñesa vegetal', score: 2 }).dislikes).toEqual([])
    const out = matchRecipes([vegetal, conCarne], { ...baseOptions, ...filtersFor({ kind: 'dish', target: 'Pasta boloñesa vegetal', score: -1 }) })
    expect(out.map((r) => r.id).sort()).toEqual(['carne', 'vegetal'])
=======
describe('matchRecipes: a recipe without season is every season (PRO-1114)', () => {
  const noSeason: RecipeWithIngredients = {
    ...RECIPES[0],
    id: 'rs',
    name: 'Tortilla',
    seasons: [],
    seasonFit: {},
  }

  it('an empty season fit map passes in any season', () => {
    for (const season of ['spring', 'summer', 'autumn', 'winter'] as const) {
      expect(matchRecipes([noSeason], { ...baseOptions, season }).map((r) => r.id)).toEqual(['rs'])
    }
  })

  it('a fit map with seasons still filters the others out', () => {
    const summer = { ...noSeason, seasons: ['summer'], seasonFit: { summer: 'perfect' as const } }
    expect(matchRecipes([summer], { ...baseOptions, season: 'winter' })).toEqual([])
>>>>>>> b9c4f2f1a1e7f10a37f9c5542c4814f047443abe
  })
})
