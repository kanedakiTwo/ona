/**
 * D-1037 (2026-11-30) · «Lo que ya cocináis»: the deck built from what a
 * household says it cooks (never a recipe it can't eat, whatever the model
 * answers; the default deck for a vague answer), the answers as verdicts
 * (only «A menudo» / «A veces» of these cards are the repertoire), the 90 / 10
 * week (one slot kept for the new idea, the household's own recipes never «para
 * descubrir»), the ways of cooking as a weight, the «diario» tag and the
 * events in /admin/usage.
 */
import { describe, expect, it, vi } from 'vitest'
import { EVERYDAY_RECIPE_TAG, RETIRED_RECIPE_TAG, REPERTOIRE_ANSWER_VERDICT, REPERTOIRE_REASON_KIND, type DayMenu } from '@ona/shared'
import { buildRepertoireDeck, hasAllergenDoubt, isExoticRecipe, isVagueAnswer, mergeFavoriteDishes, splitDishes, REPERTOIRE_DECK_SIZE } from '../services/repertoire.js'
import { extractDishesWithClaude, normalizeSaidDishes } from '../services/tasteAI.js'
import { compileRestrictions, violatesRestrictions } from '../services/dietaryRestrictions.js'
import { findRecipeForSlot, type RecipeWithIngredients } from '../services/recipeMatcher.js'
import { pickForSlot } from '../services/menuSlotPick.js'
import type { TasteRecipe } from '../services/tasteDeck.js'
import { householdHasDiet, repertoireSets } from '../services/tasteStore.js'
import { ensureFavoriteShare, hasRepertoire, repertoireRestsToday, reserveNewIdea, servedShare, NEW_IDEAS_PER_WEEK, REPERTOIRE_SHARE } from '../services/menuFavoriteShare.js'
import { DISCOVERIES_PER_WEEK, everydayPolicy, isDiscovery } from '../services/everydayMenu.js'
import { fitsCookingFormats, tasteWeight, FORMAT_WEIGHT } from '../services/menuTastes.js'
import { EVERYDAY_DROPPED, EVERYDAY_RECIPES, applyEverydayTags, everydayInternalTags, withEverydayTag } from '../services/everydayRecipes.js'
import { CLIENT_USAGE_EVENTS, PASSIVE_USAGE_EVENTS, USAGE_EVENTS, USAGE_SCREENS, clientEventProps, sanitizeProps } from '../services/usageEvents.js'
import { BREAKDOWN_EVENTS, USAGE_DEFINITIONS, buildRepertoireUsage, buildTotals, dayRange } from '../services/usageReport.js'

let n = 0
const r = (name: string, extra: Partial<TasteRecipe> = {}): TasteRecipe => ({
  id: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
  name,
  imageUrl: null,
  prepTime: 15,
  totalTime: 30,
  tags: [],
  equipment: [],
  course: null,
  ingredients: [{ ingredientName: name.split(' ')[0].toLowerCase(), quantity: 200, unit: 'g' }],
  internalTags: [],
  dishTypes: [],
  activeTime: 15,
  meals: ['lunch', 'dinner'],
  exotic: false,
  inSeason: true,
  ...extra,
})

const lentejas = r('Lentejas estofadas', { dishTypes: ['legumbres'], internalTags: [EVERYDAY_RECIPE_TAG] })
const tortilla = r('Tortilla de patatas', { dishTypes: ['huevos'], internalTags: [EVERYDAY_RECIPE_TAG] })
const gambas = r('Gambas al ajillo', { dishTypes: ['pescado'] })
const garbanzos = r('Garbanzos con espinacas', { dishTypes: ['legumbres'], internalTags: [EVERYDAY_RECIPE_TAG] })
const alubias = r('Alubias con verduras', { dishTypes: ['legumbres'] })
const revuelto = r('Revuelto de calabacín', { dishTypes: ['huevos'], internalTags: [EVERYDAY_RECIPE_TAG] })
const gazpacho = r('Gazpacho', { dishTypes: ['cremas-sopas'], internalTags: [EVERYDAY_RECIPE_TAG], inSeason: false })
const curry = r('Curry de garbanzos', { dishTypes: ['legumbres'], exotic: true })
const flan = r('Flan de huevo', { course: 'dessert' })
const fillers = Array.from({ length: 30 }, (_, i) => r(`Pollo guisado ${i}`, { dishTypes: ['pollo'], internalTags: i % 2 ? [EVERYDAY_RECIPE_TAG] : [] }))
const catalog = [lentejas, tortilla, gambas, garbanzos, alubias, revuelto, gazpacho, curry, flan, ...fillers]
// A shellfish allergy: the prawns are out.
const allowedIds = new Set(catalog.filter((x) => x !== gambas).map((x) => x.id))
const noModel = { extract: async () => null, pick: async () => null }

describe('the deck', () => {
  it('never shows a recipe the household cannot eat, whatever the model reads or picks', async () => {
    const seen: string[][] = []
    const deck = await buildRepertoireDeck({
      text: 'gambas al ajillo, lentejas',
      catalog,
      allowedIds,
      // The model «reads» the prawns and «picks» them back, by id and by every number.
      extract: async () => [{ said: 'gambas al ajillo', dish: 'gambas al ajillo' }, { said: 'lentejas', dish: 'lentejas' }],
      pick: async (input) => {
        seen.push(input.candidates.map((c) => c.id))
        return [gambas.id, ...input.candidates.map((c) => c.id)]
      },
    })
    const ids = deck.cards.map((c) => c.recipeId)
    expect(ids).not.toContain(gambas.id)
    expect(seen.flat()).not.toContain(gambas.id)
    expect(ids.every((id) => allowedIds.has(id))).toBe(true)
    expect(deck.recognizedDishes).not.toContain('gambas al ajillo')
    // Not a wish either: the catalogue has it, the household can't eat it.
    expect(deck.unmatched).toEqual([])
  })

  it('a dish the model read with no recipe is a wish, unless its name breaks a rule', async () => {
    const extract = async () => ['lentejas', 'tortilla de patatas', 'nécoras', 'paella'].map((d) => ({ said: d, dish: d }))
    const deck = await buildRepertoireDeck({ text: 'lentejas y nécoras', catalog, allowedIds, dishBreaks: (d) => d.includes('nécoras'), extract, pick: async () => null })
    expect(deck.recognizedDishes).toEqual(['lentejas', 'tortilla de patatas', 'paella'])
    expect(deck.unmatched).toEqual(['paella'])
  })

  it('a plain answer with health in it: nothing about it is kept, the model reads it', async () => {
    const extract = vi.fn(async () => [] as Array<{ said: string; dish: string }>)
    const deck = await buildRepertoireDeck({ text: 'mi pareja es celíaca y diabética', catalog, allowedIds, extract, pick: async () => null })
    expect(extract).toHaveBeenCalledOnce()
    expect(deck.recognizedDishes).toEqual([])
    expect(deck.unmatched).toEqual([])
    expect(deck.fallback).toBe(true)
  })

  it('matches without the model first: exact names are «named» with what they said, close ones go next', async () => {
    const extract = vi.fn(async () => null)
    const deck = await buildRepertoireDeck({ text: 'Pues tortilla de patatas, lentejas y fideuá de mi abuela', catalog, allowedIds, extract, pick: async () => null })
    expect(extract).not.toHaveBeenCalled()
    expect(deck.cards[0]).toMatchObject({ recipeId: tortilla.id, named: true, saidAs: expect.stringContaining('tortilla de patatas') })
    // «lentejas» is every word of «Lentejas estofadas», not its name: a card, not «named».
    expect(deck.cards[1]).toMatchObject({ recipeId: lentejas.id, named: false, saidAs: null })
    expect(deck.exactRecipeNames).toEqual(['Tortilla de patatas'])
    // A piece with no recipe from the plain split isn't a dish for sure (never a wish).
    expect(deck.unmatched).toEqual([])
    expect(deck.recognizedDishes).toEqual(['tortilla de patatas', 'lentejas'])
    expect(deck.fallback).toBe(false)
    expect(deck.cards).toHaveLength(REPERTOIRE_DECK_SIZE)
  })

  it('the model reads the answer only when the plain match understood fewer than 2', async () => {
    const extract = vi.fn(async () => [{ said: 'las lentejas de mi madre', dish: 'lentejas' }, { said: 'tortilla', dish: 'tortilla de patatas' }])
    const deck = await buildRepertoireDeck({ text: 'las lentejas de mi madre los domingos con la tortilla que hace mi suegra', catalog, allowedIds, extract, pick: async () => null })
    expect(extract).toHaveBeenCalledOnce()
    expect(deck.extractedBy).toBe('ai')
    expect(deck.cards.slice(0, 2).map((c) => c.recipeId).sort()).toEqual([lentejas.id, tortilla.id].sort())
  })

  it('the similar ones: same type and «de diario» first, in season, never exotic nor a dessert', async () => {
    const deck = await buildRepertoireDeck({ text: 'lentejas estofadas, revuelto de calabacín', catalog, allowedIds, ...noModel })
    const ids = deck.cards.map((c) => c.recipeId)
    expect(ids.slice(0, 2)).toEqual([lentejas.id, revuelto.id])
    expect(ids).toContain(garbanzos.id)
    for (const out of [gazpacho, curry, flan]) expect(ids).not.toContain(out.id)
    expect(deck.source).toBe('variety')
  })

  it('a vague or empty answer gives the default deck without calling the model', async () => {
    for (const text of ['De todo un poco', '', 'lo normal.']) {
      const extract = vi.fn(async () => null)
      const deck = await buildRepertoireDeck({ text, catalog, allowedIds, extract, pick: async () => null })
      expect(isVagueAnswer(text)).toBe(true)
      expect(extract).not.toHaveBeenCalled()
      expect(deck.fallback).toBe(true)
      expect(deck.cards.length).toBeGreaterThan(10)
      expect(deck.cards.every((c) => !c.named && allowedIds.has(c.recipeId))).toBe(true)
      expect(deck.cards.map((c) => c.recipeId)).not.toContain(gazpacho.id)
    }
  })

  it('fewer than 2 dishes understood is the default deck too (the named one first)', async () => {
    const deck = await buildRepertoireDeck({ text: 'tortilla de patatas', catalog, allowedIds, ...noModel })
    expect(deck.fallback).toBe(true)
    expect(deck.cards[0]).toMatchObject({ recipeId: tortilla.id, named: true })
  })

  it('split and read: short dish names only, never the whole text', () => {
    expect(splitDishes('Solemos hacer lentejas, pollo al horno y merluza a la plancha.').map((d) => d.dish)).toEqual(['lentejas', 'pollo al horno', 'merluza a la plancha'])
    expect(splitDishes('mi pareja es celíaca y no tiene tiempo para cocinar entre semana nunca jamás')).toEqual([{ said: 'mi pareja es celíaca', dish: 'mi pareja es celíaca' }])
    expect(normalizeSaidDishes({ dishes: [{ said: 'las de mi madre', dish: 'Lentejas' }, { dish: 'lentejas' }, 'x', { dish: 'a'.repeat(80) }] })).toEqual([{ said: 'las de mi madre', dish: 'lentejas' }])
  })

  it('the model call: dishes from its JSON; null when it fails (plain split instead)', async () => {
    const create = vi.fn(async () => ({ content: [{ type: 'text', text: '{"dishes":[{"said":"pollo al horno","dish":"pollo al horno"}]}' }], usage: { input_tokens: 1, output_tokens: 1 } }) as any)
    expect(await extractDishesWithClaude('pollo al horno los domingos', { create })).toEqual([{ said: 'pollo al horno', dish: 'pollo al horno' }])
    expect(await extractDishesWithClaude('x', { create: async () => { throw new Error('down') } })).toBeNull()
  })

  it('exotic: Ottolenghi, Adrià and far cuisines; Spanish and Italian are home', () => {
    expect(isExoticRecipe({ catalogSource: { book: 'Jerusalem', credit: 'Inspirada en una receta de Yotam Ottolenghi' } })).toBe(true)
    expect(isExoticRecipe({ catalogSource: { credit: 'Ferran Adrià, La comida de la familia' } })).toBe(true)
    expect(isExoticRecipe({ internalTags: ['cocina:india'] })).toBe(true)
    expect(isExoticRecipe({ internalTags: ['cocina:española'] })).toBe(false)
    expect(isExoticRecipe({ internalTags: ['cocina:italiana'] })).toBe(false)
    expect(isExoticRecipe({})).toBe(false)
  })

  it('allergens in doubt are out only for households with an allergy or a diet', () => {
    expect(hasAllergenDoubt({ internalTags: ['alergenos:duda'] })).toBe(true)
    expect(hasAllergenDoubt({ internalTags: ['diario'] })).toBe(false)
    expect(householdHasDiet([{ restrictions: [], memory: { dislikes: { value: ['cilantro'] } } }])).toBe(false)
    expect(householdHasDiet([{ restrictions: [], memory: null }, { restrictions: ['Sin gluten'], memory: null }])).toBe(true)
  })

  it('favourite dishes: merged without repeats, the newest 30', () => {
    expect(mergeFavoriteDishes(['Lentejas estofadas'], ['lentejas estofadas', 'Tortilla de patatas'])).toEqual(['Lentejas estofadas', 'Tortilla de patatas'])
    expect(mergeFavoriteDishes(Array.from({ length: 30 }, (_, i) => `Plato ${i}`), ['Nuevo'])).toHaveLength(30)
  })
})

describe('the default deck goes through the same filters', () => {
  it('a fixed card of TASTE_STARTER_DECK that is exotic, over 90 min or out of season drops; «de diario» fills in', async () => {
    const ramen = r('Ramen casero', { exotic: true })
    const cocido = r('Cocido madrileño', { totalTime: 180, internalTags: [EVERYDAY_RECIPE_TAG] })
    const coliflor = r('Coliflor gratinada', { inSeason: false, internalTags: [EVERYDAY_RECIPE_TAG] })
    const lentejasFixed = r('Lentejas estofadas', { internalTags: [EVERYDAY_RECIPE_TAG] })
    const everyday = Array.from({ length: 30 }, (_, i) => r(`Merluza en salsa ${i}`, { internalTags: [EVERYDAY_RECIPE_TAG] }))
    const all = [ramen, cocido, coliflor, lentejasFixed, ...everyday]
    const deck = await buildRepertoireDeck({ text: 'de todo', catalog: all, allowedIds: new Set(all.map((x) => x.id)), ...noModel })
    const ids = deck.cards.map((c) => c.recipeId)
    expect(deck.fallback).toBe(true)
    expect(ids[0]).toBe(lentejasFixed.id)
    for (const out of [ramen, cocido, coliflor]) expect(ids).not.toContain(out.id)
    expect(ids).toHaveLength(REPERTOIRE_DECK_SIZE)
  })
})

describe('recipes with allergens in doubt, for a household with an allergy or a diet', () => {
  const doubt = { id: 'doubt', name: 'Croquetas de la abuela', meals: ['lunch', 'dinner'], seasons: [], tags: [], internalTags: ['alergenos:duda'], allergens: [], course: 'main', ingredients: [{ ingredientName: 'patata', quantity: 200, unit: 'g', allergenTags: [] }] } as unknown as RecipeWithIngredients & { course: 'main' }
  const sure = { ...doubt, id: 'sure', name: 'Merluza a la plancha', internalTags: [] } as typeof doubt
  const options = (restrictions: string[], dislikes: string[] = []) => ({ meal: 'lunch' as const, season: 'autumn' as const, usedRecipeIds: new Set<string>(), restrictions, dislikes, favoriteRecipeIds: new Set<string>() })

  it('the restriction check refuses them with any allergy or diet; taste vetoes alone don’t', () => {
    expect(violatesRestrictions(doubt, compileRestrictions(['sin gluten']))).toBe(true)
    expect(violatesRestrictions(doubt, compileRestrictions(['Vegetariano']))).toBe(true)
    expect(violatesRestrictions(sure, compileRestrictions(['sin gluten']))).toBe(false)
    expect(violatesRestrictions(doubt, compileRestrictions([], ['cilantro']))).toBe(false)
    expect(violatesRestrictions(doubt, compileRestrictions([]))).toBe(false)
  })

  it('the matcher every pick goes through (weekly menu, «Cambiar», Mimo’s swap, autopilot) never returns one', () => {
    for (let i = 0; i < 20; i++) expect(findRecipeForSlot([doubt, sure], options(['sin gluten']))?.id).toBe('sure')
    expect(findRecipeForSlot([doubt], options(['alergia al huevo']))).toBeUndefined()
    expect(pickForSlot({ pool: [doubt] as any, options: options(['sin lactosa']) }, null)).toBeUndefined()
    expect(findRecipeForSlot([doubt], options([]))?.id).toBe('doubt')
  })
})

describe('answers → verdicts', () => {
  it('«A menudo», «A veces» and «En finde» are love, the two «No, pero…» like, «No es para nosotros» nope', () => {
    expect(REPERTOIRE_ANSWER_VERDICT).toEqual({ often: 'love', sometimes: 'love', weekend: 'love', want: 'like', wantSometimes: 'like', notForUs: 'nope' })
  })

  it('the repertoire is only what was answered on these cards; anyone’s nope wins; an old «Me encanta» is not', () => {
    const reason = (answer: string) => ({ kind: REPERTOIRE_REASON_KIND, answer })
    const sets = repertoireSets([
      { recipeId: 'a', verdict: 'love', reason: reason('often') },
      { recipeId: 'b', verdict: 'love', reason: reason('sometimes') },
      { recipeId: 'c', verdict: 'like', reason: reason('want') },
      { recipeId: 'd', verdict: 'love', reason: null },
      { recipeId: 'e', verdict: 'love', reason: reason('often') },
      { recipeId: 'e', verdict: 'nope', reason: reason('notForUs') },
    ])
    expect([...sets.all].sort()).toEqual(['a', 'b'])
    expect([...sets.often]).toEqual(['a'])
    expect([...sets.sometimes]).toEqual(['b'])
    expect([...sets.want]).toEqual(['c'])
  })
})

const dish = (recipeId: string) => ({ kind: 'recipe' as const, recipeId, recipeName: recipeId, course: 'main' as const })
const weekOf = (ids: string[]): DayMenu[] => Array.from({ length: 7 }, (_, d) => ({ lunch: { dishes: [dish(ids[d * 2])] }, dinner: { dishes: [dish(ids[d * 2 + 1])] } }))
const idsOf = (days: DayMenu[]) => days.flatMap((d) => Object.values(d).flatMap((s) => (s?.dishes ?? []).map((x) => (x as any).recipeId as string)))

describe('the 90 / 10 week', () => {
  const drawn = Array.from({ length: 14 }, (_, i) => `x${i}`)
  const pickFrom = (pool: string[]) => (_d: number, _m: string, _dish: unknown, _days: DayMenu[], used: ReadonlySet<string>) => {
    const id = pool.find((p) => !used.has(p))
    return id ? dish(id) : null
  }

  it('fills up to 90 % from the repertoire and keeps one slot for the new idea', () => {
    const repertoire = new Set(Array.from({ length: 20 }, (_, i) => `r${i}`))
    const { days } = ensureFavoriteShare(weekOf(drawn), { share: REPERTOIRE_SHARE, chosen: repertoire, pick: pickFrom([...repertoire]), reserve: NEW_IDEAS_PER_WEEK, random: () => 0.5 })
    const ids = idsOf(days)
    expect(ids.filter((id) => repertoire.has(id))).toHaveLength(13)
    expect(new Set(ids).size).toBe(14)
    expect(servedShare(days, repertoire)).toEqual({ share: 13 / 14, dishes: 14 })
  })

  it('a short repertoire takes what there is, never repeating a dish', () => {
    const repertoire = new Set(['r0', 'r1', 'r2', 'r3', 'r4'])
    const { days } = ensureFavoriteShare(weekOf(drawn), { share: REPERTOIRE_SHARE, chosen: repertoire, pick: pickFrom([...repertoire]), reserve: 1 })
    const ids = idsOf(days)
    expect(ids.filter((id) => repertoire.has(id))).toHaveLength(5)
    expect(new Set(ids).size).toBe(14)
  })

  it('the new idea is a slot of its own: a week all repertoire gets one swapped for an idea', () => {
    const repertoire = new Set(Array.from({ length: 14 }, (_, i) => `r${i}`))
    const { days, swapped } = reserveNewIdea(weekOf([...repertoire]), { count: 1, chosen: repertoire, pick: pickFrom(['idea']) })
    expect(swapped).toBe(1)
    expect(idsOf(days).filter((id) => !repertoire.has(id))).toEqual(['idea'])
    // Already one outside: nothing to do.
    const mixed = weekOf([...[...repertoire].slice(0, 13), 'x'])
    expect(reserveNewIdea(mixed, { count: 1, chosen: repertoire, pick: pickFrom(['idea']) }).swapped).toBe(0)
  })

  it('enough repertoire from 4 recipes; the share is 0.9', () => {
    expect(REPERTOIRE_SHARE).toBe(0.9)
    expect(hasRepertoire(3)).toBe(false)
    expect(hasRepertoire(4)).toBe(true)
  })

  it('not on last week’s same day; an «A veces» every other week at most', () => {
    const lastWeek = [new Set(['often1']), new Set(['some1'])]
    const sometimes = new Set(['some1'])
    expect(repertoireRestsToday('often1', 0, lastWeek, sometimes)).toBe(true)
    expect(repertoireRestsToday('often1', 3, lastWeek, sometimes)).toBe(false)
    expect(repertoireRestsToday('some1', 4, lastWeek, sometimes)).toBe(true)
    expect(repertoireRestsToday('some2', 4, lastWeek, sometimes)).toBe(false)
  })

  it('own recipes never count as «para descubrir»; with a repertoire, no dish from outside `diario`', () => {
    const recipes = [
      { id: 'd1', internalTags: [EVERYDAY_RECIPE_TAG] },
      { id: 'mine', authorId: 'u-1' },
      { id: 'blog' },
    ]
    const policy = everydayPolicy(recipes, false)!
    expect(isDiscovery(policy, 'mine')).toBe(false)
    expect(isDiscovery(policy, 'blog')).toBe(true)
    expect(policy.discoveries).toBe(DISCOVERIES_PER_WEEK)
    expect(DISCOVERIES_PER_WEEK).toBe(1)
    expect(everydayPolicy(recipes, false, [], { repertoire: true })!.discoveries).toBe(0)
  })
})

describe('ways of cooking', () => {
  it('a recipe of a way they picked weighs ×1.5; the oven by equipment or name', () => {
    expect(fitsCookingFormats({ dishTypes: ['legumbres'] }, ['legumbre'])).toBe(true)
    expect(fitsCookingFormats({ dishTypes: ['pasta'] }, ['legumbre'])).toBe(false)
    expect(fitsCookingFormats({ name: 'Pollo al horno', dishTypes: ['pollo'] }, ['horno'])).toBe(true)
    expect(fitsCookingFormats({ name: 'Merluza', equipment: ['Horno'] }, ['horno'])).toBe(true)
    expect(fitsCookingFormats({ dishTypes: ['ensaladas'] }, ['cena_fria'])).toBe(true)
    expect(tasteWeight({ dishTypes: ['huevos'] }, { formats: ['huevos'] })).toBe(FORMAT_WEIGHT)
    expect(tasteWeight({ dishTypes: ['huevos'] }, { formats: [] })).toBe(1)
  })
})

describe('the «diario» tag', () => {
  it('Cocina’s 139 recipes (close of 2026-11-30), added once, by id or by name', () => {
    expect(EVERYDAY_RECIPES).toHaveLength(139)
    expect(new Set(EVERYDAY_RECIPES.map(([, id]) => id)).size).toBe(139)
    const [name, id] = EVERYDAY_RECIPES[0]
    expect(withEverydayTag({ id, name: 'otro nombre', internalTags: ['tipo:x'] })).toEqual(['tipo:x', EVERYDAY_RECIPE_TAG])
    expect(withEverydayTag({ id: 'staging-id', name: name.toUpperCase(), internalTags: null })).toEqual([EVERYDAY_RECIPE_TAG])
    expect(withEverydayTag({ id, name, internalTags: [EVERYDAY_RECIPE_TAG] })).toBeNull()
    expect(withEverydayTag({ id: 'x', name: 'Khachapuri', internalTags: [] })).toBeNull()
    expect(EVERYDAY_RECIPES).toContainEqual(['Cintas a la carbonara', '07a66de1-628f-4137-99be-b571dd31e0f6'])
  })

  it('the 9 «Bajas» are not in the list, by id or by name', () => {
    expect(EVERYDAY_DROPPED).toHaveLength(9)
    const ids = new Set(EVERYDAY_RECIPES.map(([, id]) => id))
    const names = new Set(EVERYDAY_RECIPES.map(([n]) => n.toLowerCase()))
    for (const [n, id] of EVERYDAY_DROPPED) {
      expect(ids.has(id), n).toBe(false)
      expect(names.has(n.toLowerCase()), n).toBe(false)
    }
  })

  it('«Crema de champiñones» is dropped, «Crema de champiñones de la Yaya» stays', () => {
    expect(everydayInternalTags({ id: 'staging-1', name: 'Crema de champiñones', internalTags: [EVERYDAY_RECIPE_TAG] })).toEqual([])
    expect(everydayInternalTags({ id: 'staging-2', name: 'Crema de champiñones de la Yaya', internalTags: [] })).toEqual([EVERYDAY_RECIPE_TAG])
    expect(everydayInternalTags({ id: 'efc636de-d0b0-4f3e-adbd-55e8143dd39b', name: 'Crema de champiñones de la Yaya', internalTags: [EVERYDAY_RECIPE_TAG] })).toBeNull()
  })

  it('at boot, the 9 «Bajas» lose `diario` even if they had it, the boloñesa vegetal is retired, and a second boot changes nothing', async () => {
    const rows = [
      ...EVERYDAY_DROPPED.map(([name, id]) => ({ id, name, internalTags: ['tipo:x', EVERYDAY_RECIPE_TAG] as string[] | null })),
      { id: '07a66de1-628f-4137-99be-b571dd31e0f6', name: 'Cintas a la carbonara', internalTags: null as string[] | null },
    ]
    const sets: Array<{ internalTags: string[] }> = []
    const db: any = {
      select: () => ({ from: () => ({ where: async () => rows }) }),
      update: () => ({
        set: (v: { internalTags: string[] }) => ({
          where: async () => {
            sets.push(v)
          },
        }),
      }),
    }
    const first = await applyEverydayTags(db, () => {})
    expect(first).toMatchObject({ tagged: 1, untagged: 9, retired: 1 })
    // the db mock doesn't persist: apply the sets in order to the rows
    rows.forEach((r, i) => (r.internalTags = sets[i].internalTags))
    for (const [n, id] of EVERYDAY_DROPPED) {
      const tags = rows.find((r) => r.id === id)!.internalTags!
      expect(tags, n).not.toContain(EVERYDAY_RECIPE_TAG)
      expect(tags, n).toContain('tipo:x')
      expect(tags.includes(RETIRED_RECIPE_TAG), n).toBe(id === '6bdde1e1-4b7a-4daf-a519-72e683b0f007')
    }
    expect(rows.at(-1)!.internalTags).toEqual([EVERYDAY_RECIPE_TAG])
    sets.length = 0
    expect(await applyEverydayTags(db, () => {})).toMatchObject({ tagged: 0, untagged: 0, retired: 0 })
    expect(sets).toHaveLength(0)
  })
})

describe('/admin/usage', () => {
  it('the events exist, their props are broken down and counted', () => {
    for (const name of ['repertoire_intake', 'repertoire_answer', 'repertoire_formats', 'repertoire_said', 'repertoire_menu']) expect(USAGE_EVENTS).toContain(name)
    for (const name of ['repertoire_intake', 'repertoire_answer', 'repertoire_formats', 'repertoire_said']) {
      expect(BREAKDOWN_EVENTS).toContain(name)
      expect(USAGE_DEFINITIONS.breakdown).toContain(name)
    }
    expect(PASSIVE_USAGE_EVENTS.has('repertoire_menu')).toBe(true)
    expect(sanitizeProps({ source: 'alta', named: 3, recognized: 4, fallback: false, ms: 1234 })).toEqual({ source: 'alta', named: 3, recognized: 4, fallback: false, ms: 1234 })
    const totals = buildTotals({
      days: dayRange('2026-11-30', '2026-12-01'),
      today: '2026-12-01',
      counts: [
        { day: '2026-11-30', name: 'repertoire_intake', channel: 'web', count: 2 },
        { day: '2026-12-01', name: 'repertoire_answer', channel: 'web', count: 30 },
      ],
      householdDays: [
        { householdId: 'h1', day: '2026-11-30', name: 'repertoire_intake', channel: 'web' },
        { householdId: 'h2', day: '2026-11-30', name: 'repertoire_intake', channel: 'web' },
      ],
    })
    expect(totals.events.repertoire_intake).toBe(2)
    expect(totals.events.repertoire_answer).toBe(30)
    expect(totals.householdsByEvent.repertoire_intake).toBe(2)
  })

  it('the served share and the averages', () => {
    expect(buildRepertoireUsage([
      { name: 'repertoire_intake', count: 3, share: null, seconds: null, ms: 2400.4 },
      { name: 'repertoire_said', count: 4, share: null, seconds: 21.6, ms: null },
      { name: 'repertoire_menu', count: 5, share: 0.8666, seconds: null, ms: null },
    ])).toEqual({ intakes: 3, intakeMs: 2400, said: 4, saidSeconds: 22, answers: 0, weeks: 5, servedShare: 0.87, skippedLines: { repertoire: 0, other: 0, unknown: 0 } })
    expect(USAGE_DEFINITIONS.repertoire).toContain('servedShare')
  })

  it('repertoire_said from the web: closed values only, and /repertorio is a screen', () => {
    expect(CLIENT_USAGE_EVENTS).toContain('repertoire_said')
    expect(USAGE_SCREENS).toContain('repertorio')
    expect(clientEventProps('repertoire_said', { source: 'menu', action: 'siguiente', seconds: 42.4, voice: true, empty: false, text: 'lentejas' })).toEqual({
      name: 'repertoire_said',
      props: { source: 'menu', action: 'siguiente', seconds: 42, voice: true, empty: false },
    })
    expect(clientEventProps('repertoire_said', { source: 'otro', action: 'siguiente' })).toBeNull()
    expect(clientEventProps('screen_viewed', { screen: 'repertorio' })).toEqual({ name: 'screen_viewed', props: { screen: 'repertorio' } })
  })
})
