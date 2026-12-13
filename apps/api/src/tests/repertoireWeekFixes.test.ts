/**
 * Simulación del alta «Lo que ya cocináis» (2026-12-01, 26 hogares, nota
 * media 5,5): the first menu's rules that broke.
 *
 * - A1 · the sign-up's dishes went in by force, after the draw and with no
 *   rule: gazpacho, salmorejo and a tomato salad three December nights in a
 *   row, starters as a whole dinner, the batch broken, the new idea eaten.
 * - A3 · the batch dated before the sign-up, its substitute from anywhere,
 *   leftovers of a dish no longer in the menu.
 * - M3 · the repertoire's share broke the variety: chicken in 7 of 12 dishes,
 *   lentils at lunch and dinner the same day.
 * - M4 · the new idea as a dish of sautéed greens on its own.
 * - M2 · starters and desserts counted for the 90 %.
 */
import { describe, it, expect, vi } from 'vitest'

const tracked = vi.hoisted(() => [] as Array<{ name: string; props: unknown }>)
vi.mock('../services/usageEvents.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/usageEvents.js')>()),
  trackEvent: (name: string, o: { props?: unknown }) => void tracked.push({ name, props: o?.props }),
}))
import type { DayMenu, RecipeDish } from '@ona/shared'
import { applyBatchWeek, dropOrphanLeftovers } from '../services/menuBatchWeek.js'
import { ensureFavoriteShare, fitsWeekVariety, replaceWeakOutsiders, repertoireMainIds, signupPlacement, trackRepertoireServed } from '../services/menuFavoriteShare.js'
import { relaxedFind } from '../services/recipeMatcher.js'
import { courseForSwap, ideaCandidates } from '../services/menuGenerator.js'
import { findForCourse } from '../services/courseAwareMatcher.js'
import type { RecipeWithCourse } from '../services/matchableRecipes.js'

const dish = (recipeId: string, extra: Partial<RecipeDish> = {}): RecipeDish => ({ kind: 'recipe', recipeId, recipeName: recipeId, course: null, ...extra })
const week = (): DayMenu[] => Array.from({ length: 7 }, (_, d) => ({ lunch: { dishes: [dish(`l${d}`)] }, dinner: { dishes: [dish(`d${d}`)] } }))

const recipe = (id: string, name: string, ingredients: string[], extra: Partial<RecipeWithCourse> = {}) =>
  ({
    id,
    name,
    meals: ['lunch', 'dinner'],
    seasons: [],
    tags: [],
    internalTags: [],
    course: 'main',
    ingredients: ingredients.map((n, i) => ({ ingredientId: `${id}-${i}`, ingredientName: n, quantity: 100, unit: 'g' })),
    ...extra,
  }) as unknown as RecipeWithCourse

describe('A3 · the batch never before the sign-up or today', () => {
  // Sign-up on Tuesday 1-dic: Monday is gone (skipped), the batch can't be Sunday 29-nov.
  it('Wednesday’s batch is cooked today (Tuesday), not the Sunday before; it must keep 2 days, not 4', () => {
    const asked: number[] = []
    const out = applyBatchWeek(week(), {
      weekStart: '2026-11-30',
      skippedDays: new Set([0]),
      notBefore: '2026-12-01',
      keeps: (_id, days) => (asked.push(days), true),
    })
    expect(out[2].lunch!.dishes[0]).toMatchObject({ recipeId: 'l2', batchDate: '2026-12-01' })
    expect(out[3].lunch!.dishes[0]).toMatchObject({ recipeId: 'l2', variant: 'leftover' })
    expect(asked.every((d) => d === 2)).toBe(true)
    // Monday was skipped: no batch on it, nor leftovers on Tuesday.
    expect(out[1]).toEqual(week()[1])
  })

  it('a pair whose first day is already past isn’t batched', () => {
    const out = applyBatchWeek(week(), { weekStart: '2026-11-30', notBefore: '2026-12-03' })
    for (const d of [0, 1, 2]) expect(out[d]).toEqual(week()[d])
  })

  it('with no limit (a week ahead), the Sunday before as always', () => {
    const out = applyBatchWeek(week(), { weekStart: '2026-12-07', notBefore: '2026-12-01' })
    expect(out[0].lunch!.dishes[0]).toMatchObject({ batchDate: '2026-12-06' })
  })

  it('leftovers of a dish no longer in its source slot are cooked that day instead', () => {
    const out = applyBatchWeek(week(), { weekStart: '2026-12-07' })
    // Something later swapped Wednesday's dinner (the source of Thursday's leftovers).
    out[2] = { ...out[2], dinner: { dishes: [dish('lentejas')] } }
    const fixed = dropOrphanLeftovers(out)
    const thursday = fixed[3].dinner!.dishes[0] as RecipeDish
    expect(thursday.recipeId).toBe('d2')
    expect(thursday.variant).toBeUndefined()
    expect(thursday.leftoverOf).toBeUndefined()
    // A leftover whose source is still there stays.
    expect((fixed[1].lunch!.dishes[0] as RecipeDish).variant).toBe('leftover')
  })
})

describe('M3 · the repertoire never breaks the week’s variety', () => {
  const pollo = (id: string) => recipe(id, `Pollo ${id}`, ['pollo', 'patata'])
  const byId = new Map<string, RecipeWithCourse>()
  for (const r of [pollo('p1'), pollo('p2'), pollo('p3'), recipe('len1', 'Lentejas guisadas', ['lentejas']), recipe('len2', 'Lentejas estofadas', ['lentejas']), recipe('gar', 'Garbanzos con espinacas', ['garbanzos', 'espinacas']), recipe('alu', 'Alubias blancas', ['alubias']), recipe('fab', 'Fabada', ['fabes', 'alubias'])])
    byId.set(r.id, r)
  for (let d = 0; d < 7; d++) for (const m of ['l', 'd']) byId.set(`${m}${d}`, recipe(`${m}${d}`, `Verduras ${m}${d}`, ['calabacín']))

  it('not the same protein at lunch and dinner the same day', () => {
    const days = week()
    days[3].dinner = { dishes: [dish('len1')] }
    expect(fitsWeekVariety(byId.get('gar')!, 4, 'lunch', days, byId)).toBe(true)
    expect(fitsWeekVariety(byId.get('len2')!, 3, 'lunch', days, byId)).toBe(false)
    expect(fitsWeekVariety(byId.get('gar')!, 3, 'lunch', days, byId)).toBe(false)
  })

  it('the same main food at most twice a week (chicken in 7 of 12 dishes, hogar 17)', () => {
    const days = week()
    days[0].lunch = { dishes: [dish('p1')] }
    expect(fitsWeekVariety(byId.get('p2')!, 2, 'lunch', days, byId)).toBe(true)
    days[2].lunch = { dishes: [dish('p2')] }
    expect(fitsWeekVariety(byId.get('p3')!, 5, 'dinner', days, byId)).toBe(false)
    // The slot being changed doesn't count against itself.
    expect(fitsWeekVariety(byId.get('p3')!, 2, 'lunch', days, byId)).toBe(true)
  })

  it('one kind of protein in no more than a third of the week (legumes in 7 of 12, hogar 19)', () => {
    const days = week()
    days[0].lunch = { dishes: [dish('len1')] }
    days[1].lunch = { dishes: [dish('gar')] }
    days[2].lunch = { dishes: [dish('alu')] }
    days[4].lunch = { dishes: [dish('fab')] }
    // 14 dishes → at most 5 of a kind; 4 legumes so far: one more fits, then no more.
    expect(fitsWeekVariety(byId.get('len2')!, 6, 'lunch', days, byId)).toBe(true)
    days[6].lunch = { dishes: [dish('len2')] }
    expect(fitsWeekVariety(recipe('x', 'Hummus', ['garbanzos']), 5, 'dinner', days, byId)).toBe(false)
  })

  it('when the draw already went over, a swap that doesn’t make it worse is fine (hogar 17: 5 meats drawn)', () => {
    const days = week()
    for (const [d, id] of [[0, 'c0'], [1, 'c1'], [2, 'c2'], [3, 'c3'], [4, 'c4']] as const) {
      byId.set(id, recipe(id, `Cerdo ${id}`, ['cerdo']))
      days[d].lunch = { dishes: [dish(id)] }
    }
    // A chicken for a pork: still 5 meats, fine. For a vegetable dish: 6, no.
    expect(fitsWeekVariety(byId.get('p1')!, 4, 'lunch', days, byId)).toBe(true)
    expect(fitsWeekVariety(byId.get('p1')!, 5, 'lunch', days, byId)).toBe(false)
  })
})

describe('M2 · only main dishes count for the repertoire’s 90 %', () => {
  it('starters, desserts and sides out; a main or a dish with no course in', () => {
    const pool = [
      recipe('main', 'Tortilla de patatas', ['huevo', 'patata']),
      recipe('none', 'Lentejas', ['lentejas'], { course: null }),
      recipe('starter', 'Gazpacho', ['tomate'], { course: 'starter' }),
      recipe('dessert', 'Flan de huevo casero', ['huevo'], { course: 'dessert' }),
      recipe('side', 'Patatas panaderas', ['patata'], { internalTags: ['acompañamiento'] }),
    ]
    expect([...repertoireMainIds(new Set(['main', 'none', 'starter', 'dessert', 'side', 'gone']), pool)].sort()).toEqual(['main', 'none'])
  })
})

describe('M4 · the new idea is a proper main dish, never greens on their own', () => {
  it('a dish with protein first; greens only when nothing else is there', () => {
    const acelgas = recipe('acelgas', 'Acelgas rehogadas', ['acelgas', 'ajo'], { internalTags: ['diario'] })
    const bonito = recipe('bonito', 'Bonito encebollado', ['bonito', 'cebolla'], { internalTags: ['diario'] })
    const tortilla = recipe('tortilla', 'Tortilla de patatas', ['huevo', 'patata'], { internalTags: ['diario'] })
    const starter = recipe('ensaladilla', 'Ensaladilla rusa', ['atún', 'patata'], { internalTags: ['diario'], course: 'starter' })
    const ideas = ideaCandidates([acelgas, bonito, tortilla, starter], new Set(['tortilla']), new Set())
    expect(ideas.map((r) => r.id)).toEqual(['bonito'])
    expect(ideaCandidates([acelgas], new Set(), new Set()).map((r) => r.id)).toEqual(['acelgas'])
  })
})

describe('A1 · the sign-up’s dishes never by force', () => {
  const said = [
    { dish: 'gazpacho', recipe: { id: 'gaz', name: 'Gazpacho' } },
    { dish: 'tortilla de patatas', recipe: { id: 'tor', name: 'Tortilla de patatas' } },
    { dish: 'filloas', recipe: null },
  ]
  it('a household with a repertoire: nothing forced (its 90 % brings them with the rules)', () => {
    expect(signupPlacement(said, true)).toEqual({ recipeIds: [], notes: [] })
  })
  it('without one: the recipes go through the generator’s rules; a dish with no recipe stays a note', () => {
    expect(signupPlacement(said, false)).toEqual({ recipeIds: ['gaz', 'tor'], notes: [said[2]] })
  })
})

describe('A1 · repertoire_menu measures the menu as it is saved', () => {
  it('the share of the saved days (the meals already gone don’t count); nothing without a repertoire', () => {
    tracked.length = 0
    const days = week()
    days[0] = {} // the sign-up day's meals already gone
    days[1].lunch = { dishes: [dish('lentejas')] }
    trackRepertoireServed('u1', days, new Set(['lentejas', 'tortilla']))
    expect(tracked).toEqual([{ name: 'repertoire_menu', props: { share: 1 / 12, dishes: 12, repertoire: 2 } }])
    trackRepertoireServed('u1', days, undefined)
    expect(tracked).toHaveLength(1)
  })
})

describe('a repertoire recipe with no course can take a drawn main’s place (hogar 1: «Macarrones de casa»)', () => {
  it('a main is looked for as a single dish; a starter or dessert stays itself', () => {
    expect(courseForSwap('main')).toBeNull()
    expect(courseForSwap(null)).toBeNull()
    expect(courseForSwap(undefined)).toBeNull()
    expect(courseForSwap('starter')).toBe('starter')
    expect(courseForSwap('dessert')).toBe('dessert')
    const macarrones = recipe('mac', 'Macarrones de casa', ['macarrones', 'tomate'], { course: null })
    const opts = { meal: 'lunch' as const, season: 'winter' as const, usedRecipeIds: new Set<string>(), restrictions: [], favoriteRecipeIds: new Set<string>() }
    expect(findForCourse([macarrones], 'main', opts)).toBeUndefined()
    expect(findForCourse([macarrones], courseForSwap('main'), opts)).toBe(macarrones)
  })
})

describe('M4 · what is left from outside the repertoire is never greens on their own (hogar 1: «Acelgas rehogadas»)', () => {
  const weak = (d: RecipeDish) => d.recipeId.startsWith('verdura')
  const greensWeek = () => {
    const days = week()
    days[2].dinner = { dishes: [dish('verdura-acelgas')] }
    days[4].lunch = { dishes: [dish('verdura-judias')] }
    return days
  }
  const chosen = new Set(Array.from({ length: 11 }, (_, i) => `rep${i}`))
  const pickRep = (_d: number, _m: string, _x: RecipeDish, _days: DayMenu[], used: ReadonlySet<string>) => {
    const next = [...chosen].find((id) => !used.has(id))
    return next ? dish(next) : null
  }

  it('the share swaps the dishes without protein first', () => {
    for (let seed = 0; seed < 10; seed++) {
      const { days } = ensureFavoriteShare(greensWeek(), { share: 0.5, chosen, pick: pickRep, weak, random: () => (seed * 0.097) % 1 })
      const ids = days.flatMap((d) => Object.values(d).flatMap((s) => (s?.dishes ?? []).map((x) => (x as RecipeDish).recipeId)))
      expect(ids.some((id) => id.startsWith('verdura'))).toBe(false)
    }
  })

  it('a dish from outside without protein becomes an idea with protein; one with protein stays', () => {
    const days = greensWeek()
    const { days: out, swapped } = replaceWeakOutsiders(days, {
      chosen,
      weak,
      pick: (_d, _m, _x, _days, used) => (used.has('bonito') ? dish('tortilla') : dish('bonito')),
    })
    expect(swapped).toBe(2)
    expect((out[2].dinner!.dishes[0] as RecipeDish).recipeId).toBe('bonito')
    expect((out[4].lunch!.dishes[0] as RecipeDish).recipeId).toBe('tortilla')
    expect(out[0]).toEqual(days[0])
    // Nothing better: left as it is.
    expect(replaceWeakOutsiders(greensWeek(), { chosen, weak, pick: () => null }).swapped).toBe(0)
  })
})

describe('time is loosened step by step: double first, then none (hogar 11b: a 140-minute dish on a Friday)', () => {
  it('a 50-minute dish within double a 30-minute limit wins before the limit goes', () => {
    const seen: Array<number | null> = []
    relaxedFind({ meal: 'dinner', season: 'winter', usedRecipeIds: new Set(), restrictions: [], favoriteRecipeIds: new Set(), timeBudget: { mode: 'total', minutes: 30 } }, (o) => {
      seen.push(o.timeBudget?.minutes ?? null)
      return o.timeBudget?.minutes === 60 ? 'found' : undefined
    })
    expect(seen).toEqual([30, 60])
  })
})
