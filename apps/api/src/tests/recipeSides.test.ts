/**
 * PRO-1342 (D-1033) — acompañamientos enlazados al plato (specs/recipes.md,
 * shopping.md). A side (patatas panaderas, arroz blanco) is a recipe tagged
 * `acompañamiento`, linked from a dish in `recipe_bases`:
 *   - the shopping list buys it with the dish, «Para acompañar: …»;
 *   - «Sin acompañamiento» (`household_buy_prefs`, `side:<dish>` → `none`)
 *     takes its ingredients off the list, and only that dish's;
 *   - the menu never picks a side as a dish;
 *   - its minutes add to the dish's time.
 *
 * Run: cd apps/api && npx vitest run src/tests/recipeSides.test.ts
 */
import { describe, expect, it, vi } from 'vitest'
import { isSideRecipe, sideSkipPrefKey, withSideTimes, workTimeLabel, type DayMenu } from '@ona/shared'

vi.mock('../services/recipeVisibility.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/recipeVisibility.js')>()),
  visibleAuthorIds: async (userId: string) => [userId],
  visibleRecipeWhere: () => undefined,
  canViewRecipe: async () => true,
}))

const { generateShoppingList } = await import('../services/shoppingList.js')
const { withoutSkippedSides, loadRecipeSideUses } = await import('../services/recipeSides.js')
const { buildRandomMenu, defaultTemplate } = await import('../services/menuGenerator.js')
type RecipeWithCourse = import('../services/matchableRecipes.js').RecipeWithCourse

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

describe('isSideRecipe', () => {
  it('reads the public or the internal tag', () => {
    expect(isSideRecipe({ tags: ['acompañamiento'] })).toBe(true)
    expect(isSideRecipe({ tags: [], internalTags: ['acompañamiento'] })).toBe(true)
    expect(isSideRecipe({ tags: ['base'] })).toBe(false)
    expect(isSideRecipe({})).toBe(false)
  })
})

describe('withoutSkippedSides', () => {
  const links = [
    { recipeId: 'chuleton', baseRecipeId: 'panaderas', servingsUsed: 4 },
    { recipeId: 'chuleton', baseRecipeId: 'chimichurri', servingsUsed: 2 },
    { recipeId: 'lubina', baseRecipeId: 'panaderas', servingsUsed: 2 },
  ]
  it('drops the side of a dish eaten «Sin acompañamiento», keeps its bases and the other dishes', () => {
    const out = withoutSkippedSides(links, new Set(['panaderas']), new Set(['chuleton']))
    expect(out).toEqual([links[1], links[2]])
    expect(links).toHaveLength(3)
  })
  it('nothing skipped: every link stays', () => {
    expect(withoutSkippedSides(links, new Set(['panaderas']), new Set())).toEqual(links)
  })
})

describe('generateShoppingList with a dish and its side', () => {
  const week = [{ dinner: { dishes: [{ kind: 'recipe', recipeId: 'chuleton' }] } }] as unknown as DayMenu[]
  const line = (recipeId: string, ingredientId: string, ingredientName: string, quantity: number) => ({
    recipeId, recipeIngredientId: `${recipeId}-${ingredientId}`, ingredientId, quantity, unit: 'g', optional: false,
    ingredientName, aisle: 'produce', density: null, unitWeight: null, note: null,
  })
  const links = [{ recipeId: 'chuleton', baseRecipeId: 'panaderas', servingsUsed: 4 }]
  const recipes = [
    { id: 'chuleton', name: 'Chuletón a la plancha', servings: 4, tags: [], internalTags: [] },
    { id: 'panaderas', name: 'Patatas panaderas', servings: 4, tags: ['acompañamiento'], internalTags: [] },
  ]
  const lines = [
    line('chuleton', 'i-chul', 'chuletón de vaca', 1000),
    line('panaderas', 'i-pat', 'patata', 800),
    line('panaderas', 'i-ceb', 'cebolla', 200),
  ]

  it('with the side: its ingredients join the list, «Para acompañar»', async () => {
    // Queries: recipe_bases of the dish, of the side (none), the recipes, the household's «Sin acompañamiento» (none),
    // the ingredient lines, the household's overrides (none).
    const db = makeDb(links, [], recipes, [], lines, [])
    const items = await generateShoppingList(week, 2, db, 'h1')
    const byName = (n: string) => items.find((i) => i.name === n)
    expect(byName('chuletón de vaca')).toMatchObject({ quantity: 500 })
    expect(byName('chuletón de vaca')?.sides).toBeUndefined()
    expect(byName('patata')).toMatchObject({ quantity: 400, unit: 'g', sides: ['Patatas panaderas'] })
    expect(byName('cebolla')).toMatchObject({ quantity: 100, sides: ['Patatas panaderas'] })
    expect(byName('patata')?.bases).toBeUndefined()
  })

  it('«Sin acompañamiento»: the side\'s ingredients are not bought, the dish\'s are', async () => {
    const db = makeDb(links, [], recipes, [{ ruleKey: sideSkipPrefKey('chuleton'), choice: 'none' }], lines, [])
    const items = await generateShoppingList(week, 2, db, 'h1')
    expect(items.map((i) => i.name)).toEqual(['chuletón de vaca'])
    expect(items[0]).toMatchObject({ quantity: 500 })
  })

  it('without a household (Mimo with no session), the side is bought', async () => {
    const db = makeDb(links, [], recipes, lines)
    const items = await generateShoppingList(week, 2, db)
    expect(items.map((i) => i.name).sort()).toEqual(['cebolla', 'chuletón de vaca', 'patata'])
  })
})

describe('loadRecipeSideUses', () => {
  const row = (id: string, name: string, tags: string[], extra: Record<string, unknown> = {}) => ({
    id, name, authorId: null, status: 'published', tags, internalTags: [], prepTime: null, cookTime: null, activeTime: null, totalTime: null, servings: 4, ...extra,
  })

  it('only the linked recipes tagged `acompañamiento`, with the household\'s «Sin acompañamiento»', async () => {
    const db = makeDb(
      [row('p', 'Patatas panaderas', ['acompañamiento'], { activeTime: 10, totalTime: 45 }), row('s', 'Sofrito', ['base'])],
      [{ ruleKey: sideSkipPrefKey('dish'), choice: 'none' }],
    )
    const sides = await loadRecipeSideUses('dish', { userId: 'u1', householdId: 'h1' }, db)
    expect(sides).toEqual([
      { id: 'p', name: 'Patatas panaderas', servings: 4, prepTime: null, cookTime: null, activeTime: 10, totalTime: 45, skipped: true },
    ])
  })

  it('no household: never skipped; no sides: none', async () => {
    const withSide = await loadRecipeSideUses('dish', { userId: null }, makeDb([row('p', 'Arroz blanco', ['acompañamiento'])]))
    expect(withSide[0]).toMatchObject({ name: 'Arroz blanco', skipped: false })
    expect(await loadRecipeSideUses('dish', { userId: null }, makeDb([row('s', 'Sofrito', ['base'])]))).toEqual([])
  })
})

describe('withSideTimes', () => {
  it('adds the side\'s hands-on and total minutes to the dish', () => {
    const dish = { activeTime: 15, totalTime: 20 }
    const timed = withSideTimes(dish, [{ activeTime: 10, totalTime: 45, skipped: false }])
    expect(timed).toMatchObject({ activeTime: 25, totalTime: 65 })
    expect(workTimeLabel(timed)).toMatch(/^Preparación 25 min · .*1 h 5 min en total$/)
  })
  it('a side taken off adds nothing', () => {
    const dish = { activeTime: 15, totalTime: 20 }
    expect(withSideTimes(dish, [{ activeTime: 10, totalTime: 45, skipped: true }])).toBe(dish)
    expect(withSideTimes(dish, undefined)).toBe(dish)
  })
  it('falls back to prep + cook when a recipe has no total', () => {
    const timed = withSideTimes({ prepTime: 10, cookTime: 10 }, [{ prepTime: 5, cookTime: 30 }])
    expect(timed).toMatchObject({ prepTime: 15, cookTime: 40, activeTime: 15, totalTime: 55 })
  })
})

describe('the menu never picks a side as a dish', () => {
  const recipe = (id: string, name: string, ings: string[], tags: string[] = []): RecipeWithCourse => ({
    id,
    name,
    meals: ['lunch', 'dinner'],
    seasons: [],
    frequency: null,
    tags,
    allergens: [],
    course: null,
    ingredients: ings.map((n, j) => ({ ingredientId: `${id}-${j}`, ingredientName: n, quantity: 100, unit: 'g', allergenTags: [] })),
  } as unknown as RecipeWithCourse)

  it('buildRandomMenu: over many weeks, no slot ever holds a side', () => {
    const pool = [
      recipe('s1', 'Patatas panaderas', ['patata', 'cebolla'], ['acompañamiento']),
      recipe('s2', 'Arroz blanco', ['arroz'], ['acompañamiento']),
      recipe('d1', 'Lentejas estofadas', ['lentejas', 'zanahoria']),
      recipe('d2', 'Pollo al ajillo', ['pollo', 'ajo']),
      recipe('d3', 'Merluza en salsa verde', ['merluza', 'perejil']),
      recipe('d4', 'Tortilla de patatas', ['huevos', 'patata']),
    ]
    const picked = new Set<string>()
    for (let i = 0; i < 30; i++) {
      const { days } = buildRandomMenu(defaultTemplate(), pool, 'autumn', [], new Set(), {})
      for (const d of days) for (const slot of Object.values(d)) for (const dish of (slot as any)?.dishes ?? []) if (dish.recipeId) picked.add(dish.recipeId)
    }
    expect(picked.size).toBeGreaterThan(0)
    expect([...picked].filter((id) => id.startsWith('s'))).toEqual([])
  })
})
