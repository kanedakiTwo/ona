/**
 * «Lo que ya cocináis», second round (2026-12-01): the household's mark
 * («Lo cocináis», «Lo cocinamos en casa» on a recipe), Perfil changing an
 * answer without dropping it from the repertoire, the week type's slots
 * trying the repertoire first, «¿Añadimos más platos…?» (when it is asked
 * again, and never a recipe already answered) and whether the lines taken
 * off the shopping list come from a repertoire dish.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EVERYDAY_RECIPE_TAG, REPERTOIRE_REASON_KIND, REPERTOIRE_SOURCES, repertoireAnswerOf, type DayMenu, type DayTemplate } from '@ona/shared'
import { repertoireAskAgain, repertoireMarkOf, repertoireSets, REPERTOIRE_ASK_AGAIN_DAYS, REPERTOIRE_MIN_DISHES_TO_WAIT } from '../services/tasteStore.js'
import { buildRepertoireDeck, unansweredAllowed } from '../services/repertoire.js'
import { buildRandomMenu } from '../services/menuGenerator.js'
import { repertoireRestsToday } from '../services/menuFavoriteShare.js'
import { lineFromRepertoire, lineWeeks, menuRecipeIds } from '../services/shoppingRepertoire.js'
import { buildRepertoireUsage, USAGE_DEFINITIONS } from '../services/usageReport.js'
import { routeUsageEvents, sanitizeProps } from '../services/usageEvents.js'
import type { TasteRecipe } from '../services/tasteDeck.js'
import type { RecipeWithCourse } from '../services/matchableRecipes.js'

const reason = (answer: string) => ({ kind: REPERTOIRE_REASON_KIND, answer })

describe('the mark «Lo cocináis»', () => {
  it('often or sometimes of anyone in the household; a «No para mí» or an old «Me encanta» is no mark', () => {
    const sets = repertoireSets([
      { recipeId: 'a', verdict: 'love', reason: reason('often') },
      { recipeId: 'b', verdict: 'love', reason: reason('sometimes') },
      { recipeId: 'b', verdict: 'love', reason: reason('often') },
      { recipeId: 'c', verdict: 'love', reason: null },
      { recipeId: 'd', verdict: 'love', reason: reason('sometimes') },
      { recipeId: 'd', verdict: 'nope', reason: { kind: 'dish' } },
      { recipeId: 'e', verdict: 'like', reason: reason('want') },
    ])
    expect(repertoireMarkOf(sets, 'a')).toBe('often')
    // Two members: «A menudo» wins over «A veces».
    expect(repertoireMarkOf(sets, 'b')).toBe('often')
    expect(repertoireMarkOf(sets, 'c')).toBeNull()
    expect(repertoireMarkOf(sets, 'd')).toBeNull()
    expect(repertoireMarkOf(sets, 'e')).toBeNull()
  })

  it('the recipe and Perfil answer with their own sources', () => {
    expect(REPERTOIRE_SOURCES).toEqual(expect.arrayContaining(['alta', 'menu', 'mas', 'receta', 'perfil']))
  })
})

describe('Perfil changes an answer without dropping it from the repertoire', () => {
  it('reads the answer kept on the verdict; a plain verdict has none', () => {
    expect(repertoireAnswerOf(reason('often'))).toBe('often')
    expect(repertoireAnswerOf(reason('notForUs'))).toBe('notForUs')
    expect(repertoireAnswerOf({ kind: 'long' })).toBeNull()
    expect(repertoireAnswerOf({ kind: REPERTOIRE_REASON_KIND, answer: 'whatever' })).toBeNull()
    expect(repertoireAnswerOf(null)).toBeNull()
  })

  it('«A menudo» → «A veces» stays in the repertoire; → «Me apetece» leaves it; a plain «Me encanta» (the old select) would have', () => {
    const before = repertoireSets([{ recipeId: 'a', verdict: 'love', reason: reason('often') }])
    expect([...before.often]).toEqual(['a'])
    const sometimes = repertoireSets([{ recipeId: 'a', verdict: 'love', reason: reason('sometimes') }])
    expect([...sometimes.all]).toEqual(['a'])
    const want = repertoireSets([{ recipeId: 'a', verdict: 'like', reason: reason('want') }])
    expect([...want.all]).toEqual([])
    expect([...want.want]).toEqual(['a'])
    // What the old select did: `POST /taste` drops the reason → out of the repertoire.
    expect([...repertoireSets([{ recipeId: 'a', verdict: 'love', reason: null }]).all]).toEqual([])
  })
})

describe('«¿Añadimos más platos de los que cocináis?»', () => {
  const at = (iso: string) => new Date(iso)
  const base = { done: true, menusSince: 0, dismissedAt: null }

  it('never before «Lo que ya cocináis» was done', () => {
    expect(repertoireAskAgain({ ...base, done: false, now: at('2026-12-20T10:00:00Z'), repertoireSize: 0, lastAt: null })).toBe(false)
  })

  it('with fewer than 4 dishes: from the day after the last answer (Madrid)', () => {
    expect(REPERTOIRE_MIN_DISHES_TO_WAIT).toBe(4)
    const lastAt = at('2026-12-01T08:00:00Z')
    expect(repertoireAskAgain({ ...base, now: at('2026-12-01T20:00:00Z'), repertoireSize: 3, lastAt })).toBe(false)
    expect(repertoireAskAgain({ ...base, now: at('2026-12-02T07:00:00Z'), repertoireSize: 3, lastAt })).toBe(true)
    // 23:30 in Madrid and 00:30 the next day: already the day after.
    expect(repertoireAskAgain({ ...base, now: at('2026-12-01T23:30:00Z'), repertoireSize: 0, lastAt: at('2026-12-01T22:30:00Z') })).toBe(true)
  })

  it('with 4 or more: 21 days since the last answer AND 2 menus generated since', () => {
    const lastAt = at('2026-12-01T10:00:00Z')
    const day21 = at('2026-12-22T10:00:00Z')
    expect(REPERTOIRE_ASK_AGAIN_DAYS).toBe(21)
    expect(repertoireAskAgain({ ...base, now: at('2026-12-21T10:00:00Z'), repertoireSize: 8, lastAt, menusSince: 5 })).toBe(false)
    expect(repertoireAskAgain({ ...base, now: day21, repertoireSize: 8, lastAt, menusSince: 1 })).toBe(false)
    expect(repertoireAskAgain({ ...base, now: day21, repertoireSize: 8, lastAt, menusSince: 2 })).toBe(true)
  })

  it('«Ahora no» puts it off 21 days', () => {
    const lastAt = at('2026-11-01T10:00:00Z')
    const dismissedAt = at('2026-12-01T10:00:00Z')
    expect(repertoireAskAgain({ ...base, now: at('2026-12-10T10:00:00Z'), repertoireSize: 2, lastAt, dismissedAt })).toBe(false)
    expect(repertoireAskAgain({ ...base, now: at('2026-12-22T10:00:00Z'), repertoireSize: 2, lastAt, dismissedAt })).toBe(true)
  })

  it('done with no date at all (an intake before the stamps): offered', () => {
    expect(repertoireAskAgain({ ...base, now: at('2026-12-01T10:00:00Z'), repertoireSize: 10, lastAt: null })).toBe(true)
  })
})

let n = 0
const card = (name: string, extra: Partial<TasteRecipe> = {}): TasteRecipe => ({
  id: `00000000-0000-4000-9000-${String(++n).padStart(12, '0')}`,
  name,
  imageUrl: null,
  prepTime: 15,
  totalTime: 30,
  tags: [],
  equipment: [],
  course: null,
  ingredients: [{ ingredientName: name.split(' ')[0].toLowerCase(), quantity: 200, unit: 'g' }],
  internalTags: [EVERYDAY_RECIPE_TAG],
  dishTypes: [],
  activeTime: 15,
  meals: ['lunch', 'dinner'],
  exotic: false,
  inSeason: true,
  ...extra,
})

describe('the deck again never asks a recipe already answered', () => {
  const lentejas = card('Lentejas estofadas', { dishTypes: ['legumbres'] })
  const tortilla = card('Tortilla de patatas', { dishTypes: ['huevos'] })
  const rest = Array.from({ length: 40 }, (_, i) => card(`Pollo guisado ${i}`, { dishTypes: ['pollo'] }))
  const catalog = [lentejas, tortilla, ...rest]
  const allowedIds = new Set(catalog.map((r) => r.id))
  // Any answer (often, sometimes, want, notForUs), a mark by hand or «Afina tu menú».
  const answered = new Set([lentejas.id, tortilla.id, ...rest.slice(0, 10).map((r) => r.id)])
  const noModel = { extract: async () => null, pick: async () => null }

  it('the default deck (no open question) leaves every answered one out', async () => {
    const deck = await buildRepertoireDeck({ text: '', catalog, allowedIds: unansweredAllowed(allowedIds, answered), ...noModel })
    expect(deck.cards.length).toBeGreaterThan(10)
    expect(deck.cards.some((c) => answered.has(c.recipeId))).toBe(false)
  })

  it('a dish they name again that was already answered is not a card either', async () => {
    const deck = await buildRepertoireDeck({ text: 'lentejas estofadas, tortilla de patatas', catalog, allowedIds: unansweredAllowed(allowedIds, answered), ...noModel })
    expect(deck.cards.map((c) => c.recipeId)).not.toContain(lentejas.id)
    expect(deck.cards.map((c) => c.recipeId)).not.toContain(tortilla.id)
  })

  it('what the household can’t eat stays out too', () => {
    const allowed = new Set(['a', 'b', 'c'])
    expect([...unansweredAllowed(allowed, new Set(['b', 'z']))]).toEqual(['a', 'c'])
  })
})

function recipe(id: string, dishTypes: string[] = []): RecipeWithCourse {
  return {
    id,
    name: `Receta ${id}`,
    authorId: null,
    meals: ['lunch', 'dinner'],
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    frequency: null,
    tags: [],
    allergens: [],
    course: 'main',
    dishTypes,
    ingredients: [{ ingredientId: `i-${id}`, ingredientName: 'cebolla', quantity: 100, unit: 'g', allergenTags: [] }],
  } as RecipeWithCourse
}

describe('the week type’s slots try the repertoire first', () => {
  afterEach(() => vi.restoreAllMocks())
  const WEDNESDAY = 2
  const MONDAY = 0
  const legumes = ['leg-a', 'leg-b', 'leg-c', 'leg-d', 'leg-e', 'leg-f'].map((id) => recipe(id, ['legumbres']))
  const fillers = Array.from({ length: 20 }, (_, i) => recipe(`f${i}`, ['pollo']))
  const pool = [...legumes, ...fillers]
  const template: DayTemplate[] = Array.from({ length: 7 }, (_, d) => (d === MONDAY || d === WEDNESDAY ? { lunch: true } : {})) as DayTemplate[]
  const wednesdayLegume = { [`${WEDNESDAY}:lunch`]: [{ kind: 'type' as const, type: 'legumbres' }] }
  // Positional on purpose: new parameters always go last (callers pass `caprichos` in its place).
  const draw = (specs: Record<string, Array<{ kind: 'type'; type: string }>>, weekTypeRepertoire?: Parameters<typeof buildRandomMenu>[26]) =>
    buildRandomMenu(template, pool, 'autumn', [], new Set(), {}, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
      undefined, undefined, undefined, undefined, specs, undefined, undefined, undefined, undefined, undefined, undefined, undefined, weekTypeRepertoire).days
  const slotIds = (days: DayMenu[], d: number) => (days[d]?.lunch?.dishes ?? []).map((x) => (x.kind === 'recipe' ? x.recipeId : null))

  it('«legumbre el miércoles» takes one of the household’s legumes, still marked as the week type’s', () => {
    const ids = new Set(['leg-b', 'leg-e', 'f3'])
    for (let i = 0; i < 40; i++) {
      const days = draw(wednesdayLegume, { ids })
      const [id] = slotIds(days, WEDNESDAY)
      expect(['leg-b', 'leg-e']).toContain(id)
      expect((days[WEDNESDAY]!.lunch!.dishes[0] as { fromWeekType?: unknown }).fromWeekType).toEqual({ type: 'legumbres' })
    }
  })

  it('never one that rests that day (last week’s same day, an «A veces» of last week)', () => {
    const ids = new Set(['leg-b', 'leg-e'])
    const lastWeek = [new Set<string>(), new Set<string>(), new Set(['leg-b'])]
    const rests = (id: string, dayIndex: number) => repertoireRestsToday(id, dayIndex, lastWeek, new Set())
    for (let i = 0; i < 30; i++) expect(slotIds(draw(wednesdayLegume, { ids, rests }), WEDNESDAY)).toEqual(['leg-e'])
  })

  it('none of the repertoire fits: drawn as before among that type', () => {
    const ids = new Set(['leg-b'])
    const rests = () => true
    const seen = new Set<string>()
    for (let i = 0; i < 60; i++) {
      const [id] = slotIds(draw(wednesdayLegume, { ids, rests }), WEDNESDAY)
      expect(id).toMatch(/^leg-/)
      seen.add(id!)
    }
    expect(seen.has('leg-b')).toBe(true)
    expect(seen.size).toBeGreaterThan(2)
  })

  it('a repertoire dish already in the week is not repeated: the next slot of that type draws another', () => {
    const ids = new Set(['leg-c'])
    const both = { ...wednesdayLegume, [`${MONDAY}:lunch`]: [{ kind: 'type' as const, type: 'legumbres' }] }
    for (let i = 0; i < 30; i++) {
      const days = draw(both, { ids })
      const picked = [...slotIds(days, MONDAY), ...slotIds(days, WEDNESDAY)]
      // The household's legume in one slot, another legume in the other.
      expect(picked.filter((id) => id === 'leg-c')).toHaveLength(1)
      expect(picked.every((id) => /^leg-/.test(id ?? ''))).toBe(true)
    }
  })

  it('without it, the draw is the same as before', () => {
    let seed = 7
    const seeded = () => {
      seed = (seed * 16807) % 2147483647
      return seed / 2147483647
    }
    vi.spyOn(Math, 'random').mockImplementation(seeded)
    const before = draw(wednesdayLegume)
    seed = 7
    const after = draw(wednesdayLegume, undefined)
    expect(after).toEqual(before)
  })
})

describe('lines taken off the list from a repertoire dish', () => {
  const week: DayMenu[] = [
    { lunch: { dishes: [{ kind: 'recipe', recipeId: 'lentejas', recipeName: 'Lentejas' }] } },
    { dinner: { dishes: [{ kind: 'recipe', recipeId: 'curry', recipeName: 'Curry' }, { kind: 'note', text: 'Fruta' }] } },
  ]

  it('the weeks’ recipes, and whether a repertoire one asks for the line’s ingredient (or one merged into it)', () => {
    const ids = menuRecipeIds([week])
    expect([...ids].sort()).toEqual(['curry', 'lentejas'])
    const rows = [
      { recipeId: 'lentejas', ingredientId: 'zanahoria' },
      { recipeId: 'curry', ingredientId: 'cilantro' },
      { recipeId: 'otra', ingredientId: 'puerro' },
    ]
    const repertoire = new Set(['lentejas', 'otra'])
    expect(lineFromRepertoire(['zanahoria'], ids, repertoire, rows)).toBe(true)
    expect(lineFromRepertoire(['cilantro'], ids, repertoire, rows)).toBe(false)
    // A repertoire recipe that isn't in these weeks doesn't count.
    expect(lineFromRepertoire(['puerro'], ids, repertoire, rows)).toBe(false)
    expect(lineFromRepertoire(['cebolla', 'zanahoria'], ids, repertoire, rows)).toBe(true)
  })

  it('the weeks a line covers: its own, else the list’s range', () => {
    expect(lineWeeks({ weeks: { '2026-11-30': 2, '2026-12-07': 1 } }, { from: null, to: null })).toEqual(['2026-11-30', '2026-12-07'])
    expect(lineWeeks({}, { from: '2026-12-02', to: '2026-12-13' })).toEqual(['2026-11-30', '2026-12-07'])
    expect(lineWeeks({}, { from: null, to: '2026-12-13' })).toEqual([])
  })

  it('«No lo compro» is still shopping_line_edited skip; fromRepertoire passes as a boolean', () => {
    const evs = routeUsageEvents({ method: 'PUT', path: '/shopping-list/l1/item/i1/edit', body: { skipped: true }, headers: {} } as any)
    expect(evs).toEqual([expect.objectContaining({ name: 'shopping_line_edited', props: { action: 'skip' } })])
    expect(sanitizeProps({ action: 'skip', fromRepertoire: true })).toEqual({ action: 'skip', fromRepertoire: true })
  })

  it('/admin/usage counts the lines taken off: from a repertoire dish, other dishes, before it was measured', () => {
    const usage = buildRepertoireUsage([], [
      { fromRepertoire: 'true', count: 4 },
      { fromRepertoire: 'false', count: 9 },
      { fromRepertoire: null, count: 2 },
    ])
    expect(usage.skippedLines).toEqual({ repertoire: 4, other: 9, unknown: 2 })
    expect(USAGE_DEFINITIONS.repertoire).toContain('skippedLines')
  })
})
