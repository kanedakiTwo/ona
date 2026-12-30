/**
 * PRO-1341 (D-1033) — bases: «hazla o cómprala» (specs/recipes.md → «Bases»,
 * specs/shopping.md → «Bases»).
 *   - «la compro»: the list buys one line of the product, the dishes summed
 *     (100 g or ml a serving), with «Para: …»; the base's ingredients aren't
 *     bought for it;
 *   - «la hago»: the base's ingredients, once for every dish (PRO-373);
 *   - a «solo casera» base never takes «la compro» (the household's choice,
 *     Cocina's link and the batch file);
 *   - the dish's ficha says how the household does each base; the base's
 *     ficha, the dishes that use it and what a batch makes;
 *   - «Bases y salsas», the fixed collection; Cocina's batch file carries
 *     «empieza», «soloCasera» and «siNoLaHaces».
 *
 * Run: cd apps/api && npx vitest run src/tests/recipeBaseChoice.test.ts
 */
import { describe, expect, it, vi } from 'vitest'
import {
  baseChoicePrefKey,
  baseChoiceProblem,
  baseSlug,
  canBuyBase,
  checkCocinaBatch,
  effectiveBaseChoice,
  formatBaseAmount,
  type DayMenu,
} from '@ona/shared'

vi.mock('../services/recipeVisibility.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/recipeVisibility.js')>()),
  visibleAuthorIds: async (userId: string) => [userId],
  visibleRecipeWhere: () => undefined,
}))

const { generateShoppingList, splitBaseServings } = await import('../services/shoppingList.js')
const { loadRecipeBaseUses, loadBaseInfo } = await import('../services/recipeBases.js')
const { basesCollectionCard, BASES_COLLECTION_SLUG } = await import('../services/catalogCollections.js')
const { draftsFromCocinaJson, importCatalogBatch } = await import('../services/catalogImport.js')
const { USAGE_EVENTS } = await import('../services/usageEvents.js')
const { BREAKDOWN_EVENTS } = await import('../services/usageReport.js')
type CatalogImportDeps = import('../services/catalogImport.js').CatalogImportDeps
type PersistDraftInput = import('../services/catalogImport.js').PersistDraftInput

/** Drizzle-like chain whose awaited queries return `responses` in order. */
function makeDb(...responses: any[]) {
  const queue = [...responses]
  const node: any = new Proxy(
    {},
    {
      get(_, prop) {
        if (prop === 'then') {
          return (resolve: any, reject?: any) =>
            queue.length === 0 ? Promise.reject(new Error('mockDb: queue empty')) : Promise.resolve(queue.shift()).then(resolve, reject)
        }
        return () => node
      },
    },
  )
  return node
}

const TOMATE_FRITO = { ingredientId: 'i-frito', label: 'tomate primero, aceite de oliva, sin azúcar añadido', unit: 'g' as const }

// ─── The rule ───────────────────────────────────────────────────

describe('la hago o la compro: the rule', () => {
  const buyable = { homeMadeOnly: false, hasProduct: true }
  const sofrito = { homeMadeOnly: true, hasProduct: true }

  it('the household\'s choice wins over Cocina\'s; without either, «la hago»', () => {
    expect(effectiveBaseChoice({ household: 'make', startsWith: 'buy', base: buyable })).toBe('make')
    expect(effectiveBaseChoice({ household: null, startsWith: 'buy', base: buyable })).toBe('buy')
    expect(effectiveBaseChoice({ household: null, startsWith: null, base: buyable })).toBe('make')
    expect(effectiveBaseChoice({ household: 'otra', startsWith: 'buy', base: buyable })).toBe('buy')
  })

  it('a «solo casera» base never takes «la compro»: not from the household, not from Cocina', () => {
    expect(canBuyBase(sofrito)).toBe(false)
    expect(baseChoiceProblem(sofrito, 'buy')).toBe('solo_casera')
    expect(baseChoiceProblem(sofrito, 'make')).toBeNull()
    expect(effectiveBaseChoice({ household: 'buy', startsWith: 'buy', base: sofrito })).toBe('make')
  })

  it('a base without «Si no la haces» only takes «la hago»; an unknown word is no choice', () => {
    expect(baseChoiceProblem({ homeMadeOnly: false, hasProduct: false }, 'buy')).toBe('sin_producto')
    expect(baseChoiceProblem(buyable, 'buy')).toBeNull()
    expect(baseChoiceProblem(buyable, 'comprada')).toBe('eleccion')
    expect(effectiveBaseChoice({ household: 'buy', base: { homeMadeOnly: false, hasProduct: false } })).toBe('make')
  })

  it('the choice is saved per household and base; the event names the base by a short slug', () => {
    expect(baseChoicePrefKey('b-1')).toBe('base:b-1')
    expect(baseSlug('Salsa de tomate')).toBe('salsa-de-tomate')
    expect(baseSlug('Caldo de pescado o fumet casero de la casa')).toMatch(/^[a-z0-9-]{1,32}$/)
    expect(USAGE_EVENTS).toContain('base_choice_set')
    expect(BREAKDOWN_EVENTS).toContain('base_choice_set')
  })

  it('amounts read as the ficha says them', () => {
    expect(formatBaseAmount(400, 'g')).toBe('400 g')
    expect(formatBaseAmount(1300, 'g')).toBe('1,3 kg')
    expect(formatBaseAmount(1500, 'ml')).toBe('1,5 l')
  })
})

// ─── Shopping list ──────────────────────────────────────────────

describe('splitBaseServings', () => {
  it('«la compro» sums the servings of every dish and doesn\'t cook the base (nor its own bases)', () => {
    const out = splitBaseServings(
      new Map([['albondigas', 4], ['arroz', 2]]),
      [
        { recipeId: 'albondigas', baseRecipeId: 'salsa', servingsUsed: 4, choice: 'buy' },
        { recipeId: 'arroz', baseRecipeId: 'salsa', servingsUsed: 6, choice: 'buy' },
        { recipeId: 'salsa', baseRecipeId: 'sofrito', servingsUsed: 2 },
      ],
      new Map([['albondigas', 4], ['arroz', 4], ['salsa', 10], ['sofrito', 4]]),
    )
    expect(out.bought.get('salsa')).toEqual({ servings: 7, dishIds: ['albondigas', 'arroz'] })
    expect(out.diners.has('salsa')).toBe(false)
    expect(out.diners.has('sofrito')).toBe(false)
  })
})

describe('generateShoppingList: «la compro» and «la hago»', () => {
  const dish = (recipeId: string) => ({ dishes: [{ kind: 'recipe', recipeId }] })
  const week = [{ lunch: dish('albondigas') }, { dinner: dish('arroz') }] as unknown as DayMenu[]
  const line = (recipeId: string, ingredientId: string, ingredientName: string, quantity: number) => ({
    recipeId, recipeIngredientId: `${recipeId}-${ingredientId}`, ingredientId, quantity, unit: 'g', optional: false,
    ingredientName, aisle: 'produce', density: null, unitWeight: null, note: null,
  })
  const links = (startsWith: string | null) => [
    { recipeId: 'albondigas', baseRecipeId: 'salsa', servingsUsed: 4, startsWith },
    { recipeId: 'arroz', baseRecipeId: 'salsa', servingsUsed: 3, startsWith },
  ]
  const recipeRows = [
    { id: 'albondigas', name: 'Albóndigas', servings: 4, baseBought: null, baseHomeMadeOnly: false },
    { id: 'arroz', name: 'Arroz a la cubana', servings: 4, baseBought: null, baseHomeMadeOnly: false },
    { id: 'salsa', name: 'Salsa de tomate', servings: 13, baseBought: TOMATE_FRITO, baseHomeMadeOnly: false },
  ]
  const ingredientRows = [
    line('albondigas', 'i-carne', 'carne picada', 500),
    line('arroz', 'i-arroz', 'arroz', 320),
    line('salsa', 'i-tomate', 'tomate triturado', 1600),
    line('salsa', 'i-cebolla', 'cebolla', 260),
  ]
  const product = [{ id: 'i-frito', name: 'Tomate frito', aisle: 'despensa', density: null, unitWeight: null }]

  it('«la compro» (Cocina\'s start): one line of the product, summed, with «Para: …»; none of the base\'s ingredients', async () => {
    // Queries: links, links of the bases, recipes, ingredient lines, the product.
    const db = makeDb(links('buy'), [], recipeRows, ingredientRows, product)
    const items = await generateShoppingList(week, 4, db)
    const frito = items.filter((i) => i.name === 'tomate frito')
    // 4 servings (albóndigas for 4 of 4) + 3 (arroz for 4 of 4) = 7 × 100 g.
    expect(frito).toHaveLength(1)
    expect(frito[0]).toMatchObject({ quantity: 700, unit: 'g', forDishes: ['Albóndigas', 'Arroz a la cubana'] })
    expect(frito[0].bases).toBeUndefined()
    expect(items.map((i) => i.name)).not.toContain('tomate triturado')
    expect(items.map((i) => i.name)).not.toContain('cebolla')
    expect(items.map((i) => i.name)).toEqual(expect.arrayContaining(['carne picada', 'arroz']))
  })

  it('the household\'s «la compro» wins over Cocina\'s «la hago»', async () => {
    // Queries: links, links of the bases, recipes, the household's choices, ingredient lines, recipe notes, the product.
    const db = makeDb(links('make'), [], recipeRows, [{ ruleKey: 'base:salsa', choice: 'buy' }], ingredientRows, [], product)
    const items = await generateShoppingList(week, 4, db, 'h-1')
    expect(items.find((i) => i.name === 'tomate frito')).toMatchObject({ quantity: 700, forDishes: ['Albóndigas', 'Arroz a la cubana'] })
    expect(items.map((i) => i.name)).not.toContain('tomate triturado')
  })

  it('«la hago»: the base\'s ingredients once for both dishes, no product line', async () => {
    const db = makeDb(links('make'), [], recipeRows, ingredientRows)
    const items = await generateShoppingList(week, 4, db)
    // 7 of the 13 servings of the batch: 1600 × 7/13 ≈ 862 → 900 g, once.
    const tomate = items.filter((i) => i.name === 'tomate triturado')
    expect(tomate).toHaveLength(1)
    expect(tomate[0]).toMatchObject({ quantity: 900, bases: ['Salsa de tomate'] })
    expect(items.filter((i) => i.name === 'cebolla')).toHaveLength(1)
    expect(items.map((i) => i.name)).not.toContain('tomate frito')
  })

  it('a «solo casera» base is made even when the link and the household say «la compro»', async () => {
    const homeMade = recipeRows.map((r) => (r.id === 'salsa' ? { ...r, baseHomeMadeOnly: true } : r))
    const db = makeDb(links('buy'), [], homeMade, ingredientRows)
    const items = await generateShoppingList(week, 4, db, null)
    expect(items.map((i) => i.name)).toContain('tomate triturado')
    expect(items.map((i) => i.name)).not.toContain('tomate frito')
  })
})

// ─── Fichas ─────────────────────────────────────────────────────

describe('the dish\'s ficha: how the household does each base', () => {
  const row = (over: Record<string, unknown> = {}) => ({
    id: 'salsa', name: 'Salsa de tomate', authorId: null, status: 'published', servings: 4, startsWith: 'buy',
    activeTime: 10, prepTime: 15, baseBought: TOMATE_FRITO, baseHomeMadeOnly: false, ...over,
  })

  it('Cocina\'s «la compro», the minutes making it adds, the grams and what to look for on the label', async () => {
    // Queries: the links, the product names (no household: no choices).
    const [b] = await loadRecipeBaseUses('d1', { userId: 'u-1' }, makeDb([row()], [{ id: 'i-frito', name: 'Tomate frito' }]))
    expect(b).toMatchObject({
      choice: 'buy', chosen: false, canBuy: true, homeMadeOnly: false, makeMinutes: 10, amount: 400, unit: 'g',
      bought: { name: 'Tomate frito', label: TOMATE_FRITO.label },
    })
  })

  it('the household\'s choice wins and says it chose', async () => {
    const [b] = await loadRecipeBaseUses('d1', { userId: 'u-1', householdId: 'h-1' }, makeDb([row()], [{ id: 'i-frito', name: 'Tomate frito' }], [{ ruleKey: 'base:salsa', choice: 'make' }]))
    expect(b).toMatchObject({ choice: 'make', chosen: true })
  })

  it('a «solo casera» base: «la hago», no buttons, nothing to buy', async () => {
    const [b] = await loadRecipeBaseUses('d1', { userId: 'u-1' }, makeDb([row({ name: 'Sofrito oscuro', baseHomeMadeOnly: true })], [{ id: 'i-frito', name: 'Tomate frito' }]))
    expect(b).toMatchObject({ choice: 'make', canBuy: false, homeMadeOnly: true, bought: null })
  })
})

describe('the base\'s ficha: «la usan N platos», a batch, «Si no la haces»', () => {
  it('lists the published dishes by name (not drafts, not retired) and what a batch makes', async () => {
    const dishes = [
      { id: 'd2', name: 'Arroz a la cubana', authorId: null, status: 'published', internalTags: [] },
      { id: 'd3', name: 'Borrador', authorId: null, status: 'draft', internalTags: [] },
      { id: 'd4', name: 'Retirada', authorId: null, status: 'published', internalTags: ['retirada'] },
      { id: 'd1', name: 'Albóndigas', authorId: null, status: 'published', internalTags: [] },
    ]
    const info = await loadBaseInfo(
      { id: 'salsa', servings: 13, baseBought: TOMATE_FRITO, baseHomeMadeOnly: false },
      { userId: null },
      makeDb(dishes, [{ id: 'i-frito', name: 'Tomate frito' }]),
    )
    expect(info.usedBy.map((d) => d.name)).toEqual(['Albóndigas', 'Arroz a la cubana'])
    expect(info).toMatchObject({ batchAmount: 1300, unit: 'g', batchServings: 13, homeMadeOnly: false, bought: { name: 'Tomate frito' } })
  })

  it('a «solo casera» base has no «Si no la haces»', async () => {
    const info = await loadBaseInfo({ id: 's', servings: 4, baseBought: null, baseHomeMadeOnly: true }, { userId: null }, makeDb([]))
    expect(info).toMatchObject({ usedBy: [], homeMadeOnly: true, bought: null, batchAmount: 400 })
  })
})

// ─── Collection ─────────────────────────────────────────────────

describe('«Bases y salsas»', () => {
  it('a fixed collection of the catalogue\'s bases; none, no card', () => {
    expect(basesCollectionCard([])).toBeNull()
    expect(basesCollectionCard([{ id: 'a', imageUrl: null }, { id: 'b', imageUrl: 'x.jpg' }])).toEqual({
      slug: BASES_COLLECTION_SLUG, title: 'Bases y salsas', subtitle: 'Hazlas en tanda o cómpralas hechas', season: null, recipeCount: 2, imageUrl: 'x.jpg',
    })
  })
})

// ─── Cocina's batch file ────────────────────────────────────────

const ING = [{ name: 'tomate triturado', qty: 1600, unit: 'g' }]

describe('the batch file: «empieza», «soloCasera», «siNoLaHaces»', () => {
  it('accepts them and carries them to the drafts', () => {
    // PRO-1312: a batch without `reescrita: true` is refused.
    const file = { reescrita: true, recipes: [
      { name: 'Salsa de tomate', tags: ['base'], ingredients: ING, steps: ['Cocer.'], siNoLaHaces: { producto: 'tomate frito', etiqueta: 'tomate primero' } },
      { name: 'Sofrito oscuro', tags: ['base'], soloCasera: true, ingredients: ING, steps: ['Pochar.'] },
      { name: 'Albóndigas', ingredients: ING, steps: ['Guisar.'], bases: [{ name: 'Salsa de tomate', servings: 4, empieza: 'la compro' }, { name: 'Sofrito oscuro', servings: 1, empieza: 'la hago' }] },
    ] }
    expect(checkCocinaBatch(file).ok).toBe(true)
    const [salsa, sofrito, albondigas] = draftsFromCocinaJson(file, { origin: 'cocina' })
    expect(salsa.bought).toEqual({ product: 'tomate frito', label: 'tomate primero', unit: 'g' })
    expect(sofrito.homeMadeOnly).toBe(true)
    expect(albondigas.bases).toEqual([{ name: 'Salsa de tomate', servings: 4, startsWith: 'buy' }, { name: 'Sofrito oscuro', servings: 1, startsWith: 'make' }])
  })

  it('a «solo casera» base takes neither «Si no la haces» nor a «la compro» link', () => {
    const bad = checkCocinaBatch({ reescrita: true, recipes: [
      { name: 'Sofrito oscuro', soloCasera: true, siNoLaHaces: { producto: 'sofrito' }, ingredients: ING, steps: ['Pochar.'] },
      { name: 'Arroz negro', ingredients: ING, steps: ['Cocer.'], bases: [{ name: 'Sofrito oscuro', servings: 1, empieza: 'la compro' }] },
    ] })
    expect(bad.ok).toBe(false)
    const problems = !bad.ok ? bad.problems.join('\n') : ''
    expect(problems).toContain('solo casera')
    expect(problems).toContain('«Sofrito oscuro» es «solo casera»: empieza en «la hago»')
  })

  it('an unknown «empieza» is said in words', () => {
    const bad = checkCocinaBatch({ reescrita: true, recipes: [{ name: 'Albóndigas', ingredients: ING, steps: ['Guisar.'], bases: [{ name: 'Salsa', servings: 4, empieza: 'comprada' }] }] })
    expect(bad.ok).toBe(false)
    expect(!bad.ok ? bad.problems.join('\n') : '').toContain('empieza')
  })

  it('the import saves «Si no la haces» as a catalogue product and the link\'s start; an unknown product rejects the base', async () => {
    const saved: PersistDraftInput[] = []
    const deps: CatalogImportDeps = {
      catalogNames: async () => [],
      rewrite: async () => ({
        steps: [{ text: 'Paso de la casa.', ingredientRefs: [0] }], meals: ['lunch'], seasons: ['autumn'], course: 'main', dishType: null, protein: null,
        techniques: [], cuisine: null, activeTime: 10, totalTime: 40, difficulty: 'easy', allergenDoubt: false,
      }),
      matchIngredients: async (_n, ings) => ings.map((i, k) => ({ ingredientId: `ing-${k}`, name: i.name, quantity: i.quantity, unit: i.unit as any })),
      findIngredientIds: async (names) => names.map((n) => (n === 'tomate frito' ? 'i-frito' : null)),
      persistDraft: async (input) => {
        saved.push(input)
        return { ok: true, recipeId: `new-${saved.length}` }
      },
      findCatalogRecipe: async () => null,
    }
    const drafts = draftsFromCocinaJson(
      [
        { name: 'Salsa de tomate', tags: ['base'], ingredients: ING, steps: ['Cocer.'], siNoLaHaces: { producto: 'tomate frito', etiqueta: 'tomate primero' } },
        { name: 'Caldo de pollo', tags: ['base'], ingredients: ING, steps: ['Cocer.'], siNoLaHaces: { producto: 'caldo raro', unidad: 'ml' } },
        { name: 'Albóndigas', ingredients: ING, steps: ['Guisar.'], bases: [{ name: 'Salsa de tomate', servings: 4, empieza: 'la compro' }] },
      ],
      { origin: 'cocina' },
    )
    const out = await importCatalogBatch(drafts, 't', deps)
    expect(out.map((o) => o.status)).toEqual(['draft', 'rejected', 'draft'])
    expect(out[1]).toMatchObject({ reason: 'ingredientes', detail: 'sin ingrediente en el catálogo: caldo raro («Si no la haces»)' })
    expect(saved[0].baseBought).toEqual({ ingredientId: 'i-frito', label: 'tomate primero', unit: 'g' })
    expect(saved[1].bases).toEqual([{ baseRecipeId: 'new-1', servingsUsed: 4, startsWith: 'buy' }])
  })
})
