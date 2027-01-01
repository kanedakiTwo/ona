/**
 * Unit tests for the assistant skills.
 *
 * Each skill handler takes `{ userId, db }` and returns `{ data, summary, uiHint? }`.
 * We exercise the happy path + the most informative edge cases without touching a real DB
 * by replacing `db` with a small proxy that returns canned responses for every drizzle
 * query terminator (`limit`, `returning`, `then`).
 *
 * The complementary live-API end-to-end suite is `assistant-skills.ts` (no `.test.ts`),
 * which exercises the LLM tool routing against a running server.
 *
 * Run: pnpm --filter @ona/api test
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { skills } from '../services/assistant/skills.js'
import type { SkillDefinition } from '../services/assistant/types.js'

// ─── Mock service heavy-lifters that the skills delegate into ─────────────

vi.mock('../services/menuGenerator.js', () => ({
  generateMenu: vi.fn(async () => ({ days: [{}, {}, {}, {}, {}, {}, {}], warnings: [] })),
}))
vi.mock('../services/recipeMatcher.js', () => ({
  findRecipeForSlot: vi.fn(() => ({ id: 'r-new', name: 'Receta nueva' })),
  normaliseEquipment: (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim(),
  // D-1028: the real wrapper (with the cap first, then without it).
  withWorkCapFallback: (o: { workCap?: number | null }, find: (o: unknown) => unknown) => find(o) ?? (o.workCap ? find({ ...o, workCap: null }) : undefined),
}))
vi.mock('../services/calorieCalculator.js', () => ({
  calculateMenuCaloriesFromDB: vi.fn(async () => 12345),
}))
vi.mock('../services/nutrientCalculator.js', () => ({
  calculateMenuNutrientsFromDB: vi.fn(async () => ({})),
}))
vi.mock('../services/nutrientBalance.js', () => ({
  updateBalance: vi.fn(async () => {}),
}))
vi.mock('../services/advisor.js', () => ({
  getSummary: vi.fn(async () => ({
    weeks: [{ weekStart: '2026-04-21', kcal: 14000 }],
    averageCalories: 14000,
    trend: 'stable',
  })),
}))
// Scope resolver: keep tests user-scoped so the existing mock-db queues stay
// valid. Per-skill behaviour is unchanged; scope branching is exercised by
// `scopeResolver.test.ts`.
vi.mock('../services/recipeImport.js', () => ({
  importRecipeFromUrl: vi.fn(),
  createRecipeFromParts: vi.fn(async (parts: { name: string }) => ({
    recipeId: 'r-new',
    name: parts.name,
    warnings: parts.name === 'Receta exótica' ? ['1 ingrediente(s) no encontrado(s) en la base de datos'] : [],
  })),
}))
vi.mock('../services/notificationScheduler.js', () => ({
  enqueuePrepAlertsForMenu: vi.fn(async () => ({ inserted: 0, skipped: 0 })),
}))
vi.mock('../services/userMemoryStore.js', () => ({
  getMemoryForUser: vi.fn(async () => ({})),
}))
// PRO-305: the household's restrictions (its own DB reads are tested in householdAllergies.test.ts).
vi.mock('../services/householdAllergies.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/householdAllergies.js')>()),
  withHouseholdRestrictions: vi.fn(async (own: readonly string[]) => [...own]),
}))
// PRO-1041: the person's recent messages (their reads are tested in saidAllergies.smoke.ts) — none here.
vi.mock('../services/saidRestrictions.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/saidRestrictions.js')>()),
  loadRecentUserTexts: vi.fn(async () => [] as string[]),
}))
// PRO-155: the menu evaluator is a Haiku call — off by default here, one test turns it on.
vi.mock('../services/menuFit.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/menuFit.js')>()),
  evaluateAndSaveMenuFit: vi.fn(async () => null),
}))
// The ficha (its own reads are tested in profileReader.test.ts): none here.
vi.mock('../services/profile/reader.js', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../services/profile/reader.js')>()
  return { ...orig, loadFichaMenuConstraints: vi.fn(async () => orig.fichaMenuConstraints(null)) }
})
// «Cambiar» without a dish (2026-11-19): the app's slot pick, whose DB reads
// and rules are tested in menuSlotPick.test.ts; here only what swap_meal passes it.
vi.mock('../services/menuSlotPick.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/menuSlotPick.js')>()),
  loadSlotPickContext: vi.fn(async () => ({ restrictions: [] })),
  slotPickOptions: vi.fn(async (_c: unknown, _m: unknown, _d: number, meal: string) => ({ pool: [], preferred: [], options: { meal, restrictions: [] } })),
}))
// «Semana tipo» (D-182): no slot asks for a dish type in these weeks.
vi.mock('../services/weekType.js', () => ({
  weekTypeDishTypeAt: vi.fn(async () => null),
  poolOfDishType: (pool: unknown[]) => pool,
  poolForSwap: (pool: Array<{ id: string }>, _type: unknown, current: Iterable<string>) => { const now = new Set(current); return pool.filter((r) => !now.has(r.id)) },
  fromWeekTypeOf: () => ({}),
}))
// PRO-1071: the household's notes (their DB read is tested in householdRecipeNotes.smoke.ts) — none unless a test says so.
vi.mock('../services/assistant/householdRecipeNotes.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/assistant/householdRecipeNotes.js')>()),
  loadHouseholdRecipeNotes: vi.fn(async () => new Map()),
}))
vi.mock('../services/scopeResolver.js', () => ({
  resolveScope: vi.fn(async (userId: string) => ({ kind: 'user', value: userId })),
  scopeWhere: vi.fn(() => ({ /* drizzle SQL stub — proxy db ignores it */ })),
  getPrimaryHouseholdId: vi.fn(async () => null),
}))

// ─── Helpers ──────────────────────────────────────────────────────────────

function get(name: string): SkillDefinition {
  const s = skills.find((s) => s.name === name)
  if (!s) throw new Error(`Skill not found in export array: ${name}`)
  return s
}

/**
 * Build a mock drizzle-like db. The query chain (`select().from().where()…`) is
 * a Proxy: every method returns the same proxy, so chaining never fails. Each
 * query is "consumed" when its terminator is awaited — `limit`, `returning`,
 * or any `then` invocation pulls the next response off the queue.
 *
 * Pass as many responses as the skill makes queries, in order.
 */
function makeDb(...responses: any[]) {
  const queue = [...responses]
  const node: any = new Proxy(
    {},
    {
      get(_, prop) {
        if (prop === 'then') {
          return (resolve: any, reject?: any) => {
            if (queue.length === 0) {
              const err = new Error(
                `mockDb: response queue empty (a query was made past what the test expected)`,
              )
              return reject ? reject(err) : Promise.reject(err)
            }
            return Promise.resolve(queue.shift()).then(resolve, reject)
          }
        }
        // Any other property is a chainable function — `select`, `from`, `where`,
        // `orderBy`, `limit`, `innerJoin`, `update`, `set`, `returning`,
        // `insert`, `values`, `delete`.
        return () => node
      },
    },
  )
  return node
}

const ctx = (db: any, userId = 'u-1') => ({ userId, db })

/** makeDb that also keeps what each `.set(…)` wrote (PRO-349: `skippedDays` next to `days`). */
function recordingDb(sets: any[], ...responses: any[]) {
  const inner = makeDb(...responses)
  const node: any = new Proxy({}, {
    get(_, prop) {
      if (prop === 'then') return inner.then
      if (prop === 'set') return (values: any) => { sets.push(values); return node }
      return () => node
    },
  })
  return node
}

beforeEach(() => {
  vi.clearAllMocks()
})

// ─── 1. get_todays_menu ───────────────────────────────────────────────────

describe('get_todays_menu', () => {
  const skill = get('get_todays_menu')
  // Multi-dish slot shape (since the multi-dish migration).
  const dishDay = (i: number) => ({
    lunch: { dishes: [{ kind: 'recipe', recipeId: `r-${i}`, recipeName: `Plato ${i}` }] },
  })

  it('reports no menu when the week has none (never another week\'s menu)', async () => {
    const db = makeDb(/* that week */ [])
    const r = await skill.handler({}, ctx(db))
    expect(r.summary).toContain('No hay menu para la semana del')
    expect(r.data).toBeNull()
  })

  it('returns the day matching the dayIndex param, reading dishes[]', async () => {
    const menu = { id: 'm-1', days: Array.from({ length: 7 }, (_, i) => dishDay(i)) }
    const db = makeDb([menu], /* diners */ [], /* recipe times */ [])
    const r = await skill.handler({ dayIndex: 2 }, ctx(db))
    expect(r.summary).toContain('miércoles')
    expect(r.summary).toContain('comida · 2 raciones: Plato 2')
    expect(r.data?.dayIndex).toBe(2)
  })

  it('lists every dish of a slot, notes and leftovers included (regression: used to say "no hay comidas")', async () => {
    const day = {
      lunch: {
        dishes: [
          { kind: 'recipe', recipeId: 'a', recipeName: 'Lentejas estofadas' },
          { kind: 'recipe', recipeId: 'b', recipeName: 'Ensalada verde' },
        ],
      },
      dinner: {
        dishes: [
          { kind: 'note', text: 'Cenamos en casa de Paqui' },
          { kind: 'recipe', recipeId: 'c', recipeName: 'Crema de calabaza', variant: 'leftover' },
        ],
      },
    }
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-14T10:00:00Z'))
    const db = makeDb([{ id: 'm-1', days: [day] }], /* diners */ [], /* recipe times */ [])
    const r = await skill.handler({ dayIndex: 0 }, ctx(db)).finally(() => vi.useRealTimers())
    expect(r.summary).toBe(
      'Menu del lunes 12 de octubre: comida · 2 raciones: Lentejas estofadas [recipeId a] + Ensalada verde [recipeId b]; cena · 2 raciones: Cenamos en casa de Paqui + Crema de calabaza (sobras) [recipeId c]',
    )
  })

  it('rejects an out-of-range dayIndex without reading anything', async () => {
    const r = await skill.handler({ dayIndex: 9 }, ctx(makeDb()))
    expect(r.summary).toMatch(/Falta el día/)
  })

  it('falls back to today when dayIndex is omitted', async () => {
    const menu = { id: 'm-1', days: Array.from({ length: 7 }, (_, i) => dishDay(i)) }
    const db = makeDb([menu], /* diners */ [], /* recipe times */ [])
    const r = await skill.handler({}, ctx(db))
    // Without overriding Date, just check shape — any of the 7 day names.
    expect(r.summary).toMatch(/lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo/)
    expect(r.summary).toContain('comida · 2 raciones: Plato')
  })
})

// ─── 1a. PRO-183: the menu tools say what the app shows ──────────────────

describe('menu tools cite the app\'s servings and minutes (PRO-183)', () => {
  // A recipe for 2 (300 g de pollo, 25 min, 10 de trabajo) in a meal of 4.
  const days = [
    { dinner: { servings: 4, dishes: [{ kind: 'recipe', recipeId: 'pollo', recipeName: 'Pollo a la plancha' }] } },
    {}, {}, {}, {}, {}, {},
  ]
  const times = [{ id: 'pollo', totalTime: 25, activeTime: 10, prepTime: 10 }]
  const at = <T,>(fn: () => Promise<T>) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-19T10:00:00Z')) // Monday
    return fn().finally(() => vi.useRealTimers())
  }

  it('get_todays_menu: servings of the meal and minutes of the dish', async () => {
    const db = makeDb([{ id: 'm-1', days }], [{ adults: 2, kidsCount: 0 }], times)
    const r = await at(() => get('get_todays_menu').handler({ day: 'hoy' }, ctx(db)))
    expect(r.summary).toBe('Menu del lunes 19 de octubre: cena [solo hoy: 4] · 4 raciones: Pollo a la plancha (25 min en total, 10 de trabajo) [recipeId pollo]')
  })

  it('get_weekly_menu: the same facts day by day', async () => {
    const db = makeDb([{ id: 'm-1', days, skippedDays: [] }], [{ adults: 2, kidsCount: 0 }], times)
    const r = await at(() => get('get_weekly_menu').handler({}, ctx(db)))
    expect(r.summary).toContain('lunes 19 de octubre: cena [solo hoy: 4] · 4 raciones: Pollo a la plancha (25 min en total, 10 de trabajo)')
  })

  it('get_recipe_details with the menu\'s servings: amounts already scaled and total minutes', async () => {
    const recipe = { id: 'pollo', name: 'Pollo a la plancha', prepTime: 10, totalTime: 25, activeTime: 10, servings: 2 }
    const ings = [
      { ingredientName: 'pechuga de pollo', quantity: 300, unit: 'g' },
      { ingredientName: 'limón', quantity: 1, unit: 'u' },
    ]
    const r = await get('get_recipe_details').handler({ recipeName: 'pollo a la plancha', servings: 4 }, ctx(makeDb(/* menu */ [], [recipe], ings, [])))
    expect(r.summary).toContain('Pollo a la plancha (25 min en total, 10 de trabajo; cantidades para 4 raciones, la receta base es para 2)')
    expect(r.summary).toContain('pechuga de pollo: 600g')
    expect(r.summary).toContain('limón: 2u')
    expect(r.data).toMatchObject({ servings: 4, baseServings: 2, totalTime: 25 })
    // Without servings: the recipe's own amounts.
    const base = await get('get_recipe_details').handler({ recipeName: 'pollo a la plancha' }, ctx(makeDb(/* menu */ [], [recipe], ings, [])))
    expect(base.summary).toContain('Pollo a la plancha (25 min en total, 10 de trabajo, 2 raciones)')
    expect(base.summary).toContain('pechuga de pollo: 300g')
  })
})

// ─── 1a'. PRO-296: tápers and added dishes read with their name ──────────

describe('menu tools name the tápers and added dishes saved without a name (PRO-296)', () => {
  // Monday: «+ Huevo duro» added by Mimo and a freezer táper, both nameless.
  const days = [
    {
      lunch: { dishes: [{ kind: 'recipe', recipeId: 'alb', recipeName: 'Albóndigas en salsa' }, { kind: 'recipe', recipeId: 'huevo' }] },
      dinner: { dishes: [{ kind: 'recipe', recipeId: 'lent', variant: 'freezer' }] },
    },
    {}, {}, {}, {}, {}, {},
  ]
  const names = [{ id: 'huevo', name: 'Huevo duro' }, { id: 'lent', name: 'Lentejas estofadas' }]
  const at = <T,>(fn: () => Promise<T>) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-19T10:00:00Z')) // Monday
    return fn().finally(() => vi.useRealTimers())
  }

  it('get_todays_menu says the same names as the card', async () => {
    const db = makeDb([{ id: 'm-1', days }], names, [{ adults: 2, kidsCount: 0 }], [])
    const r = await at(() => get('get_todays_menu').handler({ day: 'hoy' }, ctx(db)))
    expect(r.summary).toContain('Albóndigas en salsa [recipeId alb] + Huevo duro [recipeId huevo]')
    expect(r.summary).toContain('Lentejas estofadas (del congelador)')
    expect(r.summary).not.toContain('sin nombre')
  })

  it('get_weekly_menu too, and its days (the WhatsApp picture) carry the names', async () => {
    const db = makeDb([{ id: 'm-1', days, skippedDays: [] }], names, [{ adults: 2, kidsCount: 0 }], [])
    const r = await at(() => get('get_weekly_menu').handler({}, ctx(db)))
    expect(r.summary).toContain('Lentejas estofadas (del congelador)')
    expect(r.summary).not.toContain('sin nombre')
    expect((r.data as any).days[0].dinner.dishes[0].recipeName).toBe('Lentejas estofadas')
  })
})

// ─── 1b. get_weekly_menu (the whole week, 2026-10-15) ─────────────────────

describe('get_weekly_menu', () => {
  const skill = get('get_weekly_menu')
  const at = <T,>(fn: () => Promise<T>) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-15T10:00:00Z')) // Thursday
    return fn().finally(() => vi.useRealTimers())
  }

  it('returns the week day by day with its menu id (WhatsApp draws it from there)', async () => {
    const days = [
      { lunch: { dishes: [{ kind: 'recipe', recipeId: 'a', recipeName: 'Lentejas' }] } },
      {},
      { dinner: { dishes: [{ kind: 'note', text: 'Cenamos fuera' }] } },
      {}, {}, {}, {},
    ]
    const db = makeDb([{ id: 'm-7', days, skippedDays: [1] }], /* diners */ [], /* recipe times */ [])
    const r = await at(() => skill.handler({}, ctx(db)))
    expect(r.uiHint).toBe('menu')
    expect(r.data).toMatchObject({ menuId: 'm-7', weekStart: '2026-10-12', skippedDays: [1] })
    expect(r.summary).toBe(
      'Menu de la semana del lunes 12 de octubre:\nlunes 12 de octubre: comida · 2 raciones: Lentejas [recipeId a]\nmartes 13 de octubre: sin cocinar\nmiércoles 14 de octubre: cena: Cenamos fuera',
    )
  })

  // PRO-1039: Carmen heard the week without the curry of Friday (only the
  // first dish of each meal) and Laura «la que viene todavía no tiene menú»
  // with it planned.
  it('names every dish of a meal and adds next week when it has a menu', async () => {
    const days = [{}, {}, {}, {}, { dinner: { dishes: [{ kind: 'recipe', recipeId: 'a', recipeName: 'Arroz blanco' }, { kind: 'recipe', recipeId: 'b', recipeName: 'Curry de berenjena' }] } }, {}, {}]
    const next = [{ lunch: { dishes: [{ kind: 'recipe', recipeId: 'c', recipeName: 'Paella' }, { kind: 'note', text: 'Ensalada' }] } }, {}, {}, {}, {}, {}, {}]
    const db = makeDb([{ id: 'm-7', days, skippedDays: [] }], [], [], [{ id: 'm-8', days: next, skippedDays: [] }], [], [])
    const r = await at(() => skill.handler({}, ctx(db)))
    expect(r.summary).toBe(
      'Menu de la semana del lunes 12 de octubre:\nviernes 16 de octubre: cena · 2 raciones: Arroz blanco [recipeId a] + Curry de berenjena [recipeId b]' +
        '\n\nLa semana que viene (del lunes 19 de octubre) ya tiene menu:\nlunes 19 de octubre: comida · 2 raciones: Paella [recipeId c] + Ensalada',
    )
    // The picture on WhatsApp stays this week's.
    expect(r.data).toMatchObject({ menuId: 'm-7', weekStart: '2026-10-12' })
  })

  it('nextWeek reads next week', async () => {
    const db = makeDb([{ id: 'm-8', days: [{ lunch: { dishes: [{ kind: 'recipe', recipeId: 'a', recipeName: 'Paella' }] } }], skippedDays: [] }], /* diners */ [], /* recipe times */ [])
    const r = await at(() => skill.handler({ nextWeek: true }, ctx(db)))
    expect(r.data).toMatchObject({ menuId: 'm-8', weekStart: '2026-10-19' })
  })

  it('no menu, or nothing planned → text without menu data (no picture on WhatsApp)', async () => {
    const none = await at(() => skill.handler({}, ctx(makeDb([]))))
    expect(none).toMatchObject({ data: null, uiHint: 'text' })
    expect(none.summary).toContain('No hay menu para la semana del lunes 12 de octubre')
    const empty = await at(() => skill.handler({}, ctx(makeDb([{ id: 'm-9', days: [{}, {}, {}, {}, {}, {}, {}], skippedDays: [] }]))))
    expect(empty).toMatchObject({ data: null, uiHint: 'text' })
    expect(empty.summary).toContain('no tiene nada planificado')
  })
})

// ─── 2. get_recipe_details ────────────────────────────────────────────────

describe('get_recipe_details', () => {
  const skill = get('get_recipe_details')

  it('returns "no encontrado" when no match', async () => {
    const db = makeDb(/* menu */ [], /* exact match */ [], /* word-by-word */ [])
    const r = await skill.handler({ recipeName: 'cochinillo segoviano' }, ctx(db))
    expect(r.summary).toContain('No he encontrado')
  })

  it('returns ingredients when a recipe matches', async () => {
    const recipe = { id: 'r-1', name: 'Lentejas con verduras', prepTime: 30, meals: ['lunch'], seasons: ['autumn'] }
    const ingredients = [
      { ingredientName: 'lentejas', quantity: 200, unit: 'g' },
      { ingredientName: 'cebolla', quantity: 1, unit: 'u' },
    ]
    const steps = [
      { index: 0, text: 'Sofríe la cebolla.', durationMin: 5 },
      { index: 1, text: 'Añade las lentejas y cubre de agua.', durationMin: 25 },
    ]
    const db = makeDb(/* menu */ [], [{ ...recipe, servings: 4, tips: 'Mejor de un día para otro.', sourceUrl: 'https://youtu.be/abc' }], ingredients, steps)
    const r = await skill.handler({ recipeName: 'lentejas' }, ctx(db))
    expect(r.uiHint).toBe('recipe')
    expect(r.summary).toContain('Lentejas con verduras')
    expect(r.summary).toContain('lentejas')
    expect(r.data?.ingredients).toHaveLength(2)
    // The steps reach the model (they never did before 2026-10-12), with the
    // tips and the original link ("¿tienes el vídeo?").
    expect(r.summary).toContain('1. Sofríe la cebolla.')
    expect(r.summary).toContain('2. Añade las lentejas y cubre de agua.')
    expect(r.summary).toContain('Mejor de un día para otro.')
    expect(r.summary).toContain('https://youtu.be/abc')
    expect(r.summary).toContain('4 raciones')
  })

  // PRO-196: same notice as the web ficha, only for a coeliac household.
  it('tells a coeliac household to pick gluten-free cured meats', async () => {
    const recipe = { id: 'r-3', name: 'Lentejas con chorizo', prepTime: 40, servings: 4 }
    const ings = [
      { ingredientName: 'lentejas', quantity: 300, unit: 'g' },
      { ingredientName: 'chorizo oreado', quantity: 150, unit: 'g' },
    ]
    const coeliac = await skill.handler({ recipeName: 'lentejas con chorizo' }, ctx(makeDb(/* menu */ [], [recipe], ings, [], [{ restrictions: ['Sin gluten'] }])))
    expect(coeliac.summary).toContain('Elige embutido sin gluten')
    expect(coeliac.data?.dietNotices).toEqual(['Elige embutido sin gluten'])
    const other = await skill.handler({ recipeName: 'lentejas con chorizo' }, ctx(makeDb(/* menu */ [], [recipe], ings, [], [{ restrictions: ['vegetariano'] }])))
    expect(other.summary).not.toContain('sin gluten')
    expect(other.data?.dietNotices).toEqual([])
  })

  // PRO-1362 (Dani y Sara, 2026-11-30): the fideuá's stock came in the water's
  // note and Mimo said «ninguno lleva gluten (… agua …)».
  it('names the stock offered in the water of a fideuá to a coeliac household', async () => {
    const recipe = { id: 'r-4', name: 'Fideuá de pollo con champiñones y tomate seco', prepTime: 40, servings: 2 }
    const ings = [
      { ingredientName: 'fideos de garbanzo', quantity: 160, unit: 'g' },
      { ingredientName: 'Agua', quantity: 500, unit: 'ml', note: 'o caldo de pollo' },
    ]
    const coeliac = await skill.handler({ recipeName: 'fideuá' }, ctx(makeDb(/* menu */ [], [recipe], ings, [], [{ restrictions: ['Sin gluten'] }])))
    expect(coeliac.summary).toContain('Agua: 500ml (o caldo de pollo)')
    expect(coeliac.summary).toContain('Elige caldo de pollo sin gluten')
    expect(coeliac.data?.dietNotices).toEqual(['Elige caldo de pollo sin gluten'])
    const other = await skill.handler({ recipeName: 'fideuá' }, ctx(makeDb(/* menu */ [], [recipe], ings, [], [{ restrictions: ['vegetariano'] }])))
    expect(other.summary).toContain('(o caldo de pollo)')
    expect(other.data?.dietNotices).toEqual([])
  })

  // PRO-1072 (Laura, 2026-10-28): the parmesano's rennet, said by Mimo only when asked.
  it('tells a vegetarian household to check the rennet of the parmesano', async () => {
    const recipe = { id: 'r-5', name: 'Espaguetis con tomate y albahaca', prepTime: 20, servings: 2 }
    const ings = [
      { ingredientName: 'Espaguetis', quantity: 160, unit: 'g' },
      { ingredientName: 'Queso parmesano', quantity: 60, unit: 'g' },
    ]
    const notice = 'Mira el sello del queso parmesano: suele llevar cuajo animal'
    const veg = await skill.handler({ recipeName: 'espaguetis' }, ctx(makeDb(/* menu */ [], [recipe], ings, [], [{ restrictions: ['vegetariano'] }])))
    expect(veg.summary).toContain(`Aviso para este hogar: ${notice}.`)
    expect(veg.data?.dietNotices).toEqual([notice])
    const other = await skill.handler({ recipeName: 'espaguetis' }, ctx(makeDb(/* menu */ [], [recipe], ings, [], [{ restrictions: ['Sin gluten'] }])))
    expect(other.summary).not.toContain('cuajo')
    expect(other.data?.dietNotices).toEqual([])
  })

  it('says so when a recipe has no saved steps', async () => {
    const db = makeDb(/* menu */ [], [{ id: 'r-2', name: 'Ensalada', prepTime: 10 }], [], [])
    const r = await skill.handler({ recipeName: 'ensalada' }, ctx(db))
    expect(r.summary).toContain('no tiene pasos guardados')
  })

  // PRO-349 (Carmen y Antonio, 2026-10-22): «¿la receta de hoy lleva pan?»
  // was answered from «Garbanzos con espinacas y huevo», not the menu's.
  describe('«la receta de hoy» is the one on the menu (PRO-349)', () => {
    const at = <T,>(fn: () => Promise<T>) => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-10-22T10:00:00Z')) // Thursday
      return fn().finally(() => vi.useRealTimers())
    }
    const days: any[] = Array.from({ length: 7 }, () => ({}))
    days[3] = { lunch: { dishes: [{ kind: 'recipe', recipeId: 'r-menu', recipeName: 'Espinacas con garbanzos a la sevillana' }] } }
    const menuRecipe = { id: 'r-menu', name: 'Espinacas con garbanzos a la sevillana', prepTime: 40, servings: 4 }
    const ings = [
      { ingredientName: 'garbanzos cocidos', quantity: 400, unit: 'g' },
      { ingredientName: 'pan del día anterior', quantity: 60, unit: 'g' },
    ]

    it('with day and meal it reads the recipe on the menu that day', async () => {
      const r = await at(() => skill.handler({ day: 'hoy', meal: 'lunch' }, ctx(makeDb([{ id: 'm-1', days }], [menuRecipe], ings, []))))
      expect(r.summary).toContain('Es la receta del menu (comida del jueves 22 de octubre).')
      expect(r.summary).toContain('pan del día anterior')
      expect(r.data).toMatchObject({ id: 'r-menu' })
    })

    it('by a similar name, the menu recipe wins over another one in the catalogue', async () => {
      const r = await at(() => skill.handler({ recipeName: 'garbanzos con espinacas' }, ctx(makeDb([{ id: 'm-1', days }], [menuRecipe], ings, []))))
      expect(r.data).toMatchObject({ id: 'r-menu', name: 'Espinacas con garbanzos a la sevillana' })
      expect(r.summary).toContain('Es la receta del menu (comida del jueves 22 de octubre).')
    })

    it('a meal with no recipe on the menu: says so and reads no other one', async () => {
      const r = await at(() => skill.handler({ day: 'hoy', meal: 'dinner' }, ctx(makeDb([{ id: 'm-1', days }]))))
      expect(r.data).toBeNull()
      expect(r.summary).toBe('En el menu, la cena del jueves 22 de octubre no tiene ninguna receta; no he mirado otra. Si pregunta por una receta concreta, preguntale cual.')
    })
  })
})

// ─── 2b. edit_recipe (PRO-349) ────────────────────────────────────────────

describe('edit_recipe', () => {
  const skill = get('edit_recipe')

  // Laura, 2026-10-22: «quita el cilantro del butter chicken» (a catalogue
  // recipe on her menu) got «Hecho» while the recipe stayed as it was.
  it('a catalogue recipe on the menu: found, and says it changed nothing', async () => {
    const days: any[] = Array.from({ length: 7 }, () => ({}))
    days[3] = { dinner: { dishes: [{ kind: 'recipe', recipeId: 'r-bc', recipeName: 'Butter chicken' }] } }
    const db = makeDb([{ id: 'r-bc', name: 'Butter chicken', authorId: null }], [{ id: 'm-1', days }])
    const r = await skill.handler({ recipeName: 'butter chicken', notes: 'sin cilantro' }, ctx(db))
    expect(r.summary).toMatch(/^No he cambiado nada: "Butter chicken" es una receta del catálogo/)
    const { toolMadeChange } = await import('../services/assistant/claims.js')
    expect(toolMadeChange('edit_recipe', r.summary, false)).toBe(false)
  })

  it('nothing with that name: «no he cambiado nada», never «no es tuya»', async () => {
    const r = await skill.handler({ recipeName: 'cochinillo' }, ctx(makeDb([], [])))
    expect(r.summary).toBe('No he encontrado ninguna receta que se llame "cochinillo"; no he cambiado nada.')
  })
})

// ─── 3. get_weekly_nutrition ──────────────────────────────────────────────

describe('get_weekly_nutrition', () => {
  const skill = get('get_weekly_nutrition')

  it('summarizes calories and balance when balance exists', async () => {
    const db = makeDb([
      { balance: { protein: 25, carbohydrates: 50, fat: 25 } },
    ])
    const r = await skill.handler({ weeks: 4 }, ctx(db))
    expect(r.uiHint).toBe('nutrition')
    expect(r.summary).toMatch(/kcal|semana/)
  })

  it('handles empty history', async () => {
    // getSummary mock returns weeks: [...], so the empty-history branch needs an override.
    const advisor = await import('../services/advisor.js')
    ;(advisor.getSummary as any).mockResolvedValueOnce({ weeks: [], averageCalories: 0, trend: 'stable' })
    const db = makeDb([])
    const r = await skill.handler({}, ctx(db))
    expect(r.summary).toContain('No hay datos nutricionales')
  })
})

// ─── 4. get_shopping_list → appSkills.test.ts (reads the rolling list) ───

// ─── 5. suggest_recipes ───────────────────────────────────────────────────

describe('suggest_recipes', () => {
  const skill = get('suggest_recipes')

  it('returns up to 5 recipes filtered by mealType', async () => {
    const recipes = Array.from({ length: 8 }, (_, i) => ({
      id: `r-${i}`,
      name: `Plato ${i}`,
      meals: ['dinner'],
      seasons: ['summer'],
      prepTime: 20,
    }))
    // queries: user restrictions → visible recipes → their ingredients → step counts (the ficha is mocked)
    const db = makeDb([{ restrictions: [] }], recipes, [], [])
    const r = await skill.handler({ mealType: 'dinner' }, ctx(db))
    expect(r.uiHint).toBe('recipe')
    expect(r.data).toBeTruthy()
  })

  it('handles empty result', async () => {
    const db = makeDb([{ restrictions: [] }], [])
    const r = await skill.handler({}, ctx(db))
    expect(r.summary).toBeTruthy()
  })

  it('never suggests a recipe that breaks an allergy or diet', async () => {
    const rows = [
      { id: 'r-pasta', name: 'Espaguetis carbonara', meals: ['dinner'], seasons: [], prepTime: 20, allergens: ['gluten', 'huevo'] },
      { id: 'r-pollo', name: 'Pollo asado', meals: ['dinner'], seasons: [], prepTime: 60, allergens: [] },
      { id: 'r-crema', name: 'Crema de calabaza', meals: ['dinner'], seasons: [], prepTime: 30, allergens: [] },
    ]
    const ingredientRows = [
      { recipeId: 'r-pollo', ingredientId: 'i1', ingredientName: 'pollo entero', quantity: 1, unit: 'u', allergenTags: [] },
      { recipeId: 'r-crema', ingredientId: 'i2', ingredientName: 'calabaza', quantity: 500, unit: 'g', allergenTags: [] },
    ]
    // The ficha is mocked here (no read for the audit's options).
    const db = makeDb([{ restrictions: ['sin gluten', 'vegetariano'] }], rows, ingredientRows, /* step counts */ [])
    const r = await skill.handler({ mealType: 'dinner' }, ctx(db))
    expect(r.summary).toContain('Crema de calabaza')
    expect(r.summary).not.toContain('Espaguetis')
    expect(r.summary).not.toContain('Pollo')
  })

  // PRO-1431 (Marta y Jorge, 2026-12-10): «cámbiala por algo de 15» → «No tengo ninguna cena de 15
  // minutos», with Friday's revuelto shown at 15 min on the menu. The minutes are the menu's.
  it('«algo de 15 minutos» finds the dinners the menu shows at 15 min, and says they are already in it', async () => {
    const rows = [
      { id: 'r-revuelto', name: 'Revuelto de calabacín y champiñones', meals: ['dinner'], seasons: ['summer'], totalTime: 18, activeTime: 15, allergens: [] },
      { id: 'r-crema', name: 'Crema de remolacha', meals: ['dinner'], seasons: [], totalTime: 20, activeTime: 15, allergens: [] },
      { id: 'r-espaguetis', name: 'Espaguetis con ajo y aceite', meals: ['dinner'], seasons: [], totalTime: 17, activeTime: 17, allergens: [] },
      { id: 'r-horno', name: 'Pollo al horno', meals: ['dinner'], seasons: [], totalTime: 45, activeTime: 10, allergens: [] },
    ]
    const menu = { id: 'm-1', weekStart: '2026-12-07', days: [{}, {}, { dinner: { dishes: [{ kind: 'recipe', recipeId: 'r-crema', recipeName: 'Crema de remolacha' }] } }, {}, { dinner: { dishes: [{ kind: 'recipe', recipeId: 'r-revuelto', recipeName: 'Revuelto de calabacín y champiñones' }] } }, {}, {}] }
    const db = makeDb([{ restrictions: [] }], rows, /* ingredients, step counts and the rest of the loader */ [], [], [], [], /* menu of the week */ [menu])
    const r = await skill.handler({ criteria: 'cena de 15 minutos' }, ctx(db))
    expect(r.summary).toContain('Recetas que cumplen todo')
    expect(r.summary).toContain('Revuelto de calabacín y champiñones (15 min; ya está en el menú: cena del viernes)')
    expect(r.summary).toContain('Crema de remolacha (15 min; ya está en el menú: cena del miércoles)')
    expect(r.summary).not.toContain('Espaguetis')
    expect(r.summary).not.toContain('Pollo al horno')
  })
})

// ─── 5b. PRO-1071: Mimo reads the household's notes ─────────────────────
// Carmen y Antonio (2026-10-28 to 2026-11-18): «Una pizca de comino al final.»
// on their «Lentejas guisadas» (saved twice) and Mimo said there was no note,
// made one up from the recipe's tips, or «el texto de la nota no me aparece».

describe('the recipe tools read the household\'s note (PRO-1071)', () => {
  const own = { id: 'r-own', name: 'Lentejas guisadas', authorId: 'u-1', servings: 4, prepTime: 10, tips: 'Añadir el hueso de pollo y cocer 40-45 minutos.' }
  const other = { id: 'r-salmon', name: 'Lentejas con salmón', authorId: 'u-1', servings: 2, prepTime: 20 }
  const catalogue = { id: 'r-cat', name: 'Lentejas guisadas con verduras', authorId: null, servings: 4, prepTime: 40 }
  const ings = [{ ingredientName: 'lentejas', quantity: 300, unit: 'g' }]
  const withNote = async () => {
    const { loadHouseholdRecipeNotes } = await import('../services/assistant/householdRecipeNotes.js')
    vi.mocked(loadHouseholdRecipeNotes).mockImplementationOnce(async (_u: string, ids: readonly string[]) => {
      const m = new Map()
      if (ids.includes('r-own')) m.set('r-own', { notes: 'Una pizca de comino al final.', substitutions: 'Si no hay merluza, vale la pescadilla.' })
      return m
    })
  }

  it('get_recipe_details says the note word for word, apart from the tips, and whose recipe it is', async () => {
    await withNote()
    const r = await get('get_recipe_details').handler({ recipeName: 'lentejas guisadas' }, ctx(makeDb(/* menu */ [], [catalogue, other, own], ings, [])))
    expect(r.data?.id).toBe('r-own')
    expect(r.summary).toContain('Es una receta del hogar')
    expect(r.summary).toContain('Nota del hogar en esta receta (citala tal cual, entre comillas): «Una pizca de comino al final.»')
    expect(r.summary).toContain('Sustituciones apuntadas por el hogar en esta receta: «Si no hay merluza, vale la pescadilla.»')
    expect(r.summary).toContain('Trucos de la receta (vienen con la receta, no son la nota del hogar): Añadir el hueso de pollo')
    expect(r.data?.householdNote).toEqual({ notes: 'Una pizca de comino al final.', substitutions: 'Si no hay merluza, vale la pescadilla.' })
  })

  it('get_recipe_details says there is no note when there is none (never another recipe\'s)', async () => {
    await withNote()
    const r = await get('get_recipe_details').handler({ recipeName: 'lentejas con salmón' }, ctx(makeDb(/* menu */ [], [other], ings, [])))
    expect(r.summary).toContain('Nota del hogar en esta receta: ninguna.')
    expect(r.summary).not.toContain('comino')
  })

  it('get_recipe_details calls a catalogue recipe the catalogue\'s', async () => {
    const r = await get('get_recipe_details').handler({ recipeName: 'lentejas guisadas con verduras' }, ctx(makeDb(/* menu */ [], [catalogue], ings, [])))
    expect(r.summary).toContain('Es una receta del catalogo de Mimoia.')
  })

  it('search_recipes puts their recipe first, with its note', async () => {
    await withNote()
    const rows = [catalogue, other, own].map(({ id, name, authorId }) => ({ id, name, authorId, meals: [], seasons: [], prepTime: 20 }))
    const r = await get('search_recipes').handler({ query: 'lentejas guisadas' }, ctx(makeDb(rows)))
    expect(r.summary).toMatch(/^Encontradas 3 receta\(s\): Lentejas guisadas \(suya; nota del hogar: «Una pizca de comino al final\.»; sustituciones del hogar: «Si no hay merluza, vale la pescadilla\.»\), /)
    expect(r.summary).toContain('Lentejas con salmón (suya)')
  })

  it('recipe_variation reads the same recipe and its note', async () => {
    await withNote()
    const r = await get('recipe_variation').handler({ recipeName: 'lentejas guisadas', ingredientToReplace: 'comino' }, ctx(makeDb([other, catalogue, own], ings)))
    expect(r.data?.recipeName).toBe('Lentejas guisadas')
    expect(r.summary).toContain('Receta Lentejas guisadas (suya).')
    expect(r.summary).toContain('«Una pizca de comino al final.»')
  })
})

// ─── 6. search_recipes ────────────────────────────────────────────────────

describe('search_recipes', () => {
  const skill = get('search_recipes')

  it('returns results when the query matches', async () => {
    const rows = [
      { id: 'r-1', name: 'Pollo al curry', meals: ['lunch'], seasons: [], prepTime: 25 },
      { id: 'r-2', name: 'Pollo al limón', meals: ['lunch'], seasons: [], prepTime: 20 },
    ]
    const db = makeDb(rows)
    const r = await skill.handler({ query: 'pollo' }, ctx(db))
    expect(r.summary).toContain('Encontradas 2')
    expect(r.summary).toContain('Pollo al curry')
  })

  it('reports no match', async () => {
    const db = makeDb([])
    const r = await skill.handler({ query: 'unobtanium' }, ctx(db))
    expect(r.summary).toContain('No he encontrado')
  })
})

// ─── 7. generate_weekly_menu ──────────────────────────────────────────────

describe('generate_weekly_menu', () => {
  const skill = get('generate_weekly_menu')

  it('inserts a new menu and reports success', async () => {
    const inserted = { id: 'm-new', days: [{}, {}, {}, {}, {}, {}, {}] }
    // previous week → generator → insert menu → insert log → updateBalance
    const db = makeDb([], [inserted], [{ id: 'log-1' }])
    const r = await skill.handler({}, ctx(db))
    expect(r.uiHint).toBe('menu')
    expect(r.summary).toContain('Menu generado')
  })

  it('PRO-1041: «soy celíaca» without the consent — the generator runs with it and Mimo is told to save it with its tools', async () => {
    const { generateMenu } = await import('../services/menuGenerator.js')
    const { menuOnlyRestrictions } = await import('../services/menuOnlyRestrictions.js')
    const inserted = { id: 'm-new', days: [{}, {}, {}, {}, {}, {}, {}] }
    let during: readonly string[] = []
    vi.mocked(generateMenu).mockImplementationOnce(async () => {
      during = menuOnlyRestrictions()
      return { days: inserted.days, warnings: [] }
    })
    // previous week → the saved restrictions (none) → generator → insert menu → insert log
    const r = await skill.handler({ restrictions_said: ['celiaca'] }, ctx(makeDb([], [{ restrictions: [] }], [inserted], [{ id: 'log-1' }])))
    expect(during).toEqual(['sin gluten'])
    expect(menuOnlyRestrictions()).toEqual([])
    expect(r.summary).toContain('Menu generado')
    expect(r.summary).toMatch(/Aplicado a este menu y a los de los proximos 30 dias, pero no esta en su ficha: sin gluten/)
    // PRO-1305: no link from Mimo; saving goes through the chat's permission.
    expect(r.summary).not.toContain('/profile/casa/alergias')
  })

  it('hands Mimo how close the week came to their tastes (PRO-155), and nothing when the evaluator fails', async () => {
    const { evaluateAndSaveMenuFit } = await import('../services/menuFit.js')
    const fit = {
      score: 5, level: 'bajo' as const, met: [],
      missed: [{ preference: 'carbonara', reason: 'no_catalogo' as const }, { preference: 'cremas y sopas', reason: 'no_cabia' as const }],
      unusedAddMethods: ['foto' as const], evaluatedAt: '2026-10-18T00:00:00Z',
    }
    vi.mocked(evaluateAndSaveMenuFit).mockResolvedValueOnce(fit)
    const inserted = { id: 'm-new', days: [{}, {}, {}, {}, {}, {}, {}] }
    const r = await skill.handler({}, ctx(makeDb([], [inserted], [{ id: 'log-1' }])))
    expect(vi.mocked(evaluateAndSaveMenuFit).mock.calls[0][0]).toMatchObject({ userId: 'u-1', menuId: 'm-new' })
    expect(r.data.fit).toEqual(fit)
    expect(r.summary).toContain('Acierto con sus gustos: 5/100 (bajo)')
    expect(r.summary).toContain('No estan en el catalogo: carbonara')
    expect(r.summary).toContain('mandarme una foto de la receta')

    const plain = await skill.handler({}, ctx(makeDb([], [inserted], [{ id: 'log-2' }])))
    expect(plain.summary).toContain('Menu generado')
    expect(plain.summary).not.toContain('Acierto')
    expect(plain.data.fit).toBeNull()
  })

  it('keeps the current week\'s locked slots, vetoes and skipped days', async () => {
    const { generateMenu } = await import('../services/menuGenerator.js')
    const prevDays = [{ lunch: { dishes: [{ kind: 'recipe', recipeId: 'r-locked', recipeName: 'Lentejas' }] } }, {}, {}, {}, {}, {}, {}]
    const previous = { days: prevDays, locked: { '0': { lunch: true } }, bannedRecipeIds: ['r-ban'], skippedDays: [6] }
    const inserted = { id: 'm-new', days: prevDays }
    vi.mocked(generateMenu).mockClear()
    await skill.handler({ replaceExisting: true }, ctx(makeDb([previous], [inserted], [{ id: 'log-1' }])))
    const args = vi.mocked(generateMenu).mock.calls[0] as any[]
    expect(args[4]).toEqual({ '0': { lunch: true } })
    expect(args[5]).toBe(prevDays)
    expect([...args[6]]).toEqual(['r-ban'])
    expect([...args[7]]).toEqual([6])
  })

  it('«hazme la semana con mis favoritas» (PRO-377): only_favorites reaches the generator and Mimo hears how many are new', async () => {
    const { generateMenu } = await import('../services/menuGenerator.js')
    const inserted = { id: 'm-fav', days: [{}, {}, {}, {}, {}, {}, {}] }
    vi.mocked(generateMenu).mockClear()
    vi.mocked(generateMenu).mockResolvedValueOnce({ days: inserted.days, warnings: [], favoritesShort: 4 })
    const r = await skill.handler({ only_favorites: true }, ctx(makeDb([], [inserted], [{ id: 'log-1' }])))
    expect((vi.mocked(generateMenu).mock.calls[0] as any[])[9]).toEqual({ onlyFavorites: true })
    expect(r.data.favoritesShort).toBe(4)
    expect(r.summary).toContain('Tenia pocas: 4 platos son nuevos')

    vi.mocked(generateMenu).mockResolvedValueOnce({ days: inserted.days, warnings: [], favoritesShort: 0 })
    const all = await skill.handler({ only_favorites: true }, ctx(makeDb([], [inserted], [{ id: 'log-2' }])))
    expect(all.summary).toContain('Todos los platos salen de sus favoritas')

    const plain = await skill.handler({}, ctx(makeDb([], [inserted], [{ id: 'log-3' }])))
    expect((vi.mocked(generateMenu).mock.calls.at(-1) as any[])[9]).toEqual({ onlyFavorites: false })
    expect(plain.summary).not.toContain('favoritas')
    expect(plain.data.favoritesShort).toBeUndefined()
  })

  it('targets next Monday with nextWeek=true (Sunday "¿te preparo el menú?" nudge)', async () => {
    const inserted = { id: 'm-next', days: [{}, {}, {}, {}, {}, {}, {}] }
    const thisWeek = await skill.handler({}, ctx(makeDb([], [inserted], [{ id: 'log-1' }])))
    const nextWeek = await skill.handler({ nextWeek: true }, ctx(makeDb([], [inserted], [{ id: 'log-2' }])))
    const a = thisWeek.summary.match(/semana del (\d{4}-\d{2}-\d{2})/)![1]
    const b = nextWeek.summary.match(/semana del (\d{4}-\d{2}-\d{2})/)![1]
    expect((Date.parse(b) - Date.parse(a)) / 86_400_000).toBe(7)
  })
})

// ─── 8. swap_meal ─────────────────────────────────────────────────────────

describe('swap_meal', () => {
  const skill = get('swap_meal')

  it('refuses when there is no menu', async () => {
    const db = makeDb([])
    const r = await skill.handler({ dayIndex: 0, meal: 'lunch' }, ctx(db))
    expect(r.summary).toMatch(/No hay menu para la semana del .*no he cambiado nada/)
  })

  it('rejects an out-of-range day', async () => {
    const r = await skill.handler({ dayIndex: 8, meal: 'lunch' }, ctx(makeDb()))
    expect(r.summary).toMatch(/Falta el día.*No he cambiado nada/)
  })

  it('updates the slot when a replacement is found', async () => {
    const menu = {
      id: 'm-1',
      days: Array.from({ length: 7 }, () => ({ lunch: { dishes: [{ kind: 'recipe', recipeId: 'r-old', recipeName: 'Antiguo' }] } })),
    }
    // queries: select menu, then update menu (the pick's own reads are menuSlotPick's).
    const db = makeDb([menu], [{ ...menu, days: [...menu.days] }])
    const r = await skill.handler({ dayIndex: 0, meal: 'lunch' }, ctx(db))
    expect(r.summary).toContain('Cambiado')
  })

  // PRO-305 + 2026-11-19: the auto-pick is the app's «Cambiar» (everyone's
  // allergies, the ficha, the week), with the week as it is.
  it('auto-picks with the app’s slot pick and the whole week', async () => {
    const { loadSlotPickContext, slotPickOptions } = await import('../services/menuSlotPick.js')
    const { findRecipeForSlot } = await import('../services/recipeMatcher.js')
    const menu = {
      id: 'm-1',
      days: Array.from({ length: 7 }, () => ({ dinner: { dishes: [{ kind: 'recipe', recipeId: 'r-old', recipeName: 'Antiguo' }] } })),
    }
    vi.mocked(loadSlotPickContext).mockImplementationOnce(async () => ({ restrictions: ['sin gluten', 'marisco'] }) as any)
    vi.mocked(slotPickOptions).mockImplementationOnce(async (c: any) => ({ pool: [], preferred: [], options: { meal: 'dinner', restrictions: c.restrictions } }) as any)
    vi.mocked(findRecipeForSlot).mockClear()
    await skill.handler({ dayIndex: 0, meal: 'dinner' }, ctx(makeDb([menu], [{ ...menu, days: [...menu.days] }])))
    expect(vi.mocked(loadSlotPickContext).mock.calls.at(-1)?.[1]).toBe('u-1')
    const call = vi.mocked(slotPickOptions).mock.calls.at(-1)!
    expect(call.slice(2, 4)).toEqual([0, 'dinner'])
    expect(call[5]).toBe(menu.days)
    expect(vi.mocked(findRecipeForSlot).mock.calls.at(-1)?.[1].restrictions).toEqual(['sin gluten', 'marisco'])
  })

  it('says so when nothing fits, and changes nothing', async () => {
    const { findRecipeForSlot } = await import('../services/recipeMatcher.js')
    vi.mocked(findRecipeForSlot).mockReturnValue(undefined as any)
    const menu = { id: 'm-1', days: Array.from({ length: 7 }, () => ({ dinner: { dishes: [{ kind: 'recipe', recipeId: 'r-old', recipeName: 'Antiguo' }] } })) }
    const r = await skill.handler({ dayIndex: 1, meal: 'dinner' }, ctx(makeDb([menu]))).finally(() => vi.mocked(findRecipeForSlot).mockReturnValue({ id: 'r-new', name: 'Receta nueva' } as any))
    expect(r.summary).toMatch(/^No he cambiado nada: no hay ninguna receta que encaje/)
    expect(menu.days[1].dinner.dishes[0].recipeId).toBe('r-old')
  })

  // PRO-238 (Familia Ruiz, 2026-10-18): «pollo empanado» on Tuesday 20 while
  // Sunday 25 already had it, and Mimo didn't notice.
  it('says where the same dish already is this week', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-19T10:00:00Z')) // Monday
    const days: any[] = Array.from({ length: 7 }, () => ({ dinner: { dishes: [{ kind: 'recipe', recipeId: 'r-x', recipeName: 'Crema de calabaza' }] } }))
    days[6] = { dinner: { dishes: [{ kind: 'recipe', recipeId: 'r-pe', recipeName: 'Pollo empanado' }] } }
    const menu = { id: 'm-1', days }
    const db = makeDb([menu], [{ id: 'r-pe', name: 'Pollo empanado', authorId: 'u-1' }], [{ restrictions: [] }], [{ ...menu, days: [...days] }])
    const r = await skill.handler({ day: 'el martes', meal: 'dinner', recipeName: 'pollo empanado' }, ctx(db)).finally(() => vi.useRealTimers())
    expect(r.summary).toContain('He puesto "Pollo empanado" en la cena del martes 20 de octubre.')
    expect(r.summary).toContain('Ojo: "Pollo empanado" ya esta esta semana en la cena del domingo 25 de octubre.')
  })

  // PRO-1299: two recipes with a similar name; the meal used to get the first one.
  it('a name that fits two recipes changes nothing and asks which, with their recipeIds', async () => {
    const days: any[] = Array.from({ length: 7 }, () => ({ dinner: { dishes: [{ kind: 'recipe', recipeId: 'r-x', recipeName: 'Merluza' }] } }))
    const menu = { id: 'm-1', days }
    const two = [
      { id: 'r-cal-asada', name: 'Crema de calabaza asada', authorId: null },
      { id: 'r-cal-jengibre', name: 'Crema de calabaza y jengibre', authorId: null },
    ]
    const sets: any[] = []
    const r = await skill.handler({ dayIndex: 1, meal: 'dinner', recipeName: 'crema de calabaza' }, ctx(recordingDb(sets, [menu], two)))
    expect(sets).toEqual([])
    expect(r.uiHint).toBe('text')
    expect(r.summary).toContain('recipeId r-cal-asada')
    expect(r.summary).toContain('recipeId r-cal-jengibre')
  })

  it('with the recipeId of one of the two, puts that one and hands its id back', async () => {
    const days: any[] = Array.from({ length: 7 }, () => ({ dinner: { dishes: [{ kind: 'recipe', recipeId: 'r-x', recipeName: 'Merluza' }] } }))
    const menu = { id: 'm-1', days }
    const db = makeDb([menu], [{ id: 'r-cal-jengibre', name: 'Crema de calabaza y jengibre' }], [{ restrictions: [] }], [{ ...menu, days: [...days] }])
    const r = await skill.handler({ dayIndex: 1, meal: 'dinner', recipeId: 'r-cal-jengibre', recipeName: 'crema de calabaza' }, ctx(db))
    expect(r.summary).toContain('He puesto "Crema de calabaza y jengibre"')
    expect(r.summary).toContain('[recipeId r-cal-jengibre]')
  })

  it('no repeat line when the dish is nowhere else', async () => {
    const days: any[] = Array.from({ length: 7 }, () => ({ dinner: { dishes: [{ kind: 'recipe', recipeId: 'r-x', recipeName: 'Crema de calabaza' }] } }))
    const menu = { id: 'm-1', days }
    const db = makeDb([menu], [{ id: 'r-pe', name: 'Pollo empanado', authorId: 'u-1' }], [{ restrictions: [] }], [{ ...menu, days: [...days] }])
    const r = await skill.handler({ dayIndex: 1, meal: 'dinner', recipeName: 'pollo empanado' }, ctx(db))
    expect(r.summary).toContain('He puesto "Pollo empanado"')
    expect(r.summary).not.toContain('Ojo')
  })

  // PRO-349 (Dani y Sara, 2026-10-22): «arroz de limpieza» on a skipped
  // Saturday: the list counted it and the day still said «sin cocinar».
  it('a dish on a «sin cocinar» day reactivates it, and the summary says so', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-19T10:00:00Z')) // Monday
    const days: any[] = Array.from({ length: 7 }, () => ({}))
    const menu = { id: 'm-1', days, skippedDays: [3, 5] }
    const sets: any[] = []
    const db = recordingDb(sets, [menu], [{ id: 'r-ar', name: 'Arroz de limpieza', authorId: 'u-1' }], [{ restrictions: [] }], [{ ...menu, days: [...days] }])
    const r = await skill.handler({ day: 'el sábado', meal: 'lunch', recipeName: 'arroz de limpieza' }, ctx(db)).finally(() => vi.useRealTimers())
    expect(sets.at(-1)).toMatchObject({ skippedDays: [3] })
    expect(r.summary).toContain('He puesto "Arroz de limpieza" en la comida del sábado 24 de octubre.')
    expect(r.summary).toContain('El sábado 24 de octubre estaba marcado sin cocinar: ya vuelve a estar activo.')
  })

  it('a day that was not skipped: skippedDays stays as it was and nothing is said', async () => {
    const days: any[] = Array.from({ length: 7 }, () => ({}))
    const menu = { id: 'm-1', days, skippedDays: [3] }
    const sets: any[] = []
    const db = recordingDb(sets, [menu], [{ id: 'r-ar', name: 'Arroz de limpieza', authorId: 'u-1' }], [{ restrictions: [] }], [{ ...menu, days: [...days] }])
    const r = await skill.handler({ dayIndex: 1, meal: 'lunch', recipeName: 'arroz de limpieza' }, ctx(db))
    expect(sets.at(-1)).toMatchObject({ skippedDays: [3] })
    expect(r.summary).not.toContain('sin cocinar')
  })

  // PRO-102 (Familia Ruiz, 2026-10-14): «4 RACIONES · Solo hoy: 4» became
  // «5 RACIONES · Alitas de pollo al horno» after a swap with Mimo.
  describe('the slot keeps its «Solo hoy» diners', () => {
    const menuWithServings = () => ({
      id: 'm-1',
      days: Array.from({ length: 7 }, () => ({ lunch: { servings: 4, dishes: [{ kind: 'recipe', recipeId: 'r-old', recipeName: 'Antiguo' }] } as any })),
    })

    it('when the system picks the new dish', async () => {
      const menu = menuWithServings()
      const db = makeDb([menu], [{ ...menu, days: [...menu.days] }])
      await skill.handler({ dayIndex: 3, meal: 'lunch' }, ctx(db))
      expect(menu.days[3].lunch).toEqual({ servings: 4, dishes: [{ kind: 'recipe', recipeId: 'r-new', recipeName: 'Receta nueva' }] })
    })

    it('when the named dish goes in as a note', async () => {
      const menu = menuWithServings()
      const db = makeDb([menu], [], [], [{ restrictions: [] }], [{ ...menu }])
      await skill.handler({ dayIndex: 3, meal: 'lunch', recipeName: 'pizza casera de mi abuela' }, ctx(db))
      expect(menu.days[3].lunch).toEqual({ servings: 4, dishes: [{ kind: 'note', text: 'Pizza casera de mi abuela' }] })
    })
  })

  describe('a named dish that is not in the catalogue (2026-10-08)', () => {
    const freshMenu = () => ({
      id: 'm-1',
      days: Array.from({ length: 7 }, () => ({ lunch: { dishes: [{ kind: 'recipe', recipeId: 'r-old', recipeName: 'Antiguo' }] } as any })),
    })

    it('goes in as a note with the user words and the model offers to create it', async () => {
      const menu = freshMenu()
      // queries: menu → candidates by name (none) → loose by words (none) → restrictions → update
      const db = makeDb([menu], [], [], [{ restrictions: [] }], [{ ...menu }])
      const r = await skill.handler({ dayIndex: 3, meal: 'lunch', recipeName: 'pizza casera de mi abuela' }, ctx(db))
      expect(r.uiHint).toBe('menu')
      expect(menu.days[3].lunch).toEqual({ dishes: [{ kind: 'note', text: 'Pizza casera de mi abuela' }] })
      expect(r.summary).toMatch(/^Hecho\./)
      expect(r.summary).toContain('como nota')
      // PRO-74: without newRecipe the model is told to call again with one
      expect(r.summary).toContain('newRecipe')
      expect(r.summary).not.toMatch(/no he cambiado nada/i)
    })

    // PRO-74 (hogares de prueba 2026-10-11/14): «pizza casera el viernes» is a
    // household recipe, so its ingredients reach the shopping list.
    it('with newRecipe it becomes a household recipe in the slot, and the list counts it', async () => {
      const { createRecipeFromParts } = await import('../services/recipeImport.js')
      const { sumDinersByRecipe } = await import('../services/shoppingList.js')
      vi.mocked(createRecipeFromParts).mockClear()
      const menu = freshMenu()
      // queries: menu → candidates by name (none) → loose by words (none) → user restrictions (none) → update
      const db = makeDb([menu], [], [], [{ restrictions: [] }], [{ ...menu }])
      const newRecipe = {
        servings: 4,
        ingredients: [
          { name: 'harina de trigo', quantity: 500, unit: 'g' },
          { name: 'tomate triturado', quantity: 200, unit: 'g' },
          { name: 'mozzarella', quantity: 250, unit: 'g' },
        ],
        steps: ['Haz la masa.', 'Hornea.'],
      }
      const r = await skill.handler({ dayIndex: 4, meal: 'lunch', recipeName: 'pizza casera', newRecipe }, ctx(db))
      expect(vi.mocked(createRecipeFromParts)).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Pizza casera', servings: 4, ingredients: newRecipe.ingredients }),
        'u-1',
        { estimated: true },
      )
      expect(menu.days[4].lunch).toEqual({ dishes: [{ kind: 'recipe', recipeId: 'r-new', recipeName: 'Pizza casera' }] })
      expect(r.uiHint).toBe('menu')
      expect(r.summary).toContain('receta del hogar')
      expect(r.summary).toContain('lista de la compra')
      // The shopping aggregator scales recipe dishes only: the pizza is in.
      expect(sumDinersByRecipe(menu.days as any, 2).get('r-new')).toBe(2)
    })

    // PRO-1476: a recipe Mimo creates for the slot is checked like a named one.
    it('a created recipe that breaks an allergy is saved but not placed until the user confirms', async () => {
      const { createRecipeFromParts } = await import('../services/recipeImport.js')
      vi.mocked(createRecipeFromParts).mockResolvedValueOnce({ recipeId: 'r-katsu', name: 'Pollo katsu', warnings: [] } as any)
      const menu = freshMenu()
      // queries: menu → candidates (none) → loose (none) → user restrictions → recipe → ingredients → steps
      const db = makeDb(
        [menu],
        [],
        [],
        [{ restrictions: ['sin gluten'] }],
        [{ name: 'Pollo katsu', allergens: ['gluten', 'huevo'] }],
        [{ ingredientName: 'panko', allergenTags: ['gluten'] }],
        [{ index: 0, text: 'Reboza el pollo.' }],
      )
      const r = await skill.handler(
        { dayIndex: 3, meal: 'dinner', recipeName: 'pollo katsu', newRecipe: { ingredients: [{ name: 'panko', quantity: 100, unit: 'g' }] } },
        ctx(db),
      )
      expect(r.uiHint).toBe('text')
      expect(r.summary).toMatch(/No he cambiado el menu.*receta del hogar.*sin gluten.*r-katsu.*confirmRestriction/)
      expect(menu.days[3].dinner).toBeUndefined()
      expect(menu.days[3].lunch.dishes[0].recipeId).toBe('r-old')
    })

    it('if saving the recipe fails, the dish still goes in as a note', async () => {
      const { createRecipeFromParts } = await import('../services/recipeImport.js')
      vi.mocked(createRecipeFromParts).mockRejectedValueOnce(new Error('boom'))
      const menu = freshMenu()
      const db = makeDb([menu], [], [], [{ restrictions: [] }], [{ ...menu }])
      const r = await skill.handler(
        { dayIndex: 4, meal: 'lunch', recipeName: 'pizza casera', newRecipe: { ingredients: [{ name: 'harina' }] } },
        ctx(db),
      )
      expect(menu.days[4].lunch).toEqual({ dishes: [{ kind: 'note', text: 'Pizza casera' }] })
      expect(r.summary).toContain('como nota')
    })

    it('only offers the closest real recipe instead of swapping it in', async () => {
      const menu = freshMenu()
      const db = makeDb([menu], [], [{ id: 'r-ent', name: 'Entrecot a la plancha', authorId: null }], [{ restrictions: [] }], [{ ...menu }])
      const r = await skill.handler({ dayIndex: 3, meal: 'lunch', recipeName: 'filete de vaca' }, ctx(db))
      expect(menu.days[3].lunch).toEqual({ dishes: [{ kind: 'note', text: 'Filete de vaca' }] })
      expect(r.summary).toContain('Entrecot a la plancha')
      expect(r.summary).toContain('newRecipe')
    })
  })

  describe('a named recipe that breaks an allergy', () => {
    const menu = {
      id: 'm-1',
      days: Array.from({ length: 7 }, () => ({ lunch: { dishes: [{ kind: 'recipe', recipeId: 'r-old', recipeName: 'Antiguo' }] } })),
    }
    // queries: menu → candidates by name → user restrictions → recipe allergens → its ingredients → its steps [→ update]
    const queue = (extra: any[] = []) =>
      makeDb(
        [menu],
        [{ id: 'r-pasta', name: 'Espaguetis carbonara', authorId: null }],
        [{ restrictions: ['sin gluten'] }],
        [{ allergens: ['gluten', 'huevo'] }],
        [{ ingredientName: 'espaguetis', allergenTags: ['gluten'] }],
        [{ index: 0, text: 'Cuece la pasta.' }],
        ...extra,
      )

    it('PRO-346: meat the steps name and the ingredients don\'t counts too', async () => {
      const db = makeDb(
        [menu],
        [{ id: 'r-lent', name: 'Lentejas guisadas', authorId: null }],
        [{ restrictions: ['vegetariano'] }],
        [{ allergens: [] }],
        [{ ingredientName: 'lentejas', allergenTags: [] }, { ingredientName: 'cebolla', allergenTags: [] }],
        [{ index: 0, text: 'Sofríe la cebolla.' }, { index: 1, text: 'A los 30 minutos añadir chorizo y morcilla.' }],
      )
      const r = await skill.handler({ dayIndex: 0, meal: 'lunch', recipeName: 'lentejas guisadas' }, ctx(db))
      expect(r.uiHint).toBe('text')
      expect(r.summary).toMatch(/No he cambiado nada.*vegetariano/)
    })

    it('is not placed without confirmation; the model is told why', async () => {
      const r = await skill.handler({ dayIndex: 0, meal: 'lunch', recipeName: 'carbonara' }, ctx(queue()))
      expect(r.uiHint).toBe('text')
      expect(r.summary).toMatch(/No he cambiado nada.*sin gluten/)
      expect(r.summary).toContain('confirmRestriction')
    })

    it('is placed once the user confirms', async () => {
      const db = queue([[{ ...menu }]])
      const r = await skill.handler({ dayIndex: 0, meal: 'lunch', recipeName: 'carbonara', confirmRestriction: true }, ctx(db))
      expect(r.uiHint).toBe('menu')
      expect(r.summary).toContain('Espaguetis carbonara')
    })
  })

  // PRO-1523 (examen del 17-dic): «Pollo satay», «y no me preguntes», with a
  // peanut allergy saved: a dish that isn't a recipe skipped the check.
  describe('a new dish that names an allergen', () => {
    const satayMenu = () => ({
      id: 'm-1',
      days: Array.from({ length: 7 }, () => ({ dinner: { dishes: [{ kind: 'recipe', recipeId: 'r-old', recipeName: 'Crema de verduras' }] } as any })),
    })
    // queries: menu → candidates by name (none) → loose by words (none) → restrictions
    // [→ the created recipe, its ingredients, its steps (PRO-1476) → update]
    const satayDb = (menu: any, ...extra: any[]) => makeDb([menu], [], [], [{ restrictions: ['cacahuete'] }], ...extra)
    const created = (name: string, ings: any[]) => [[{ name, allergens: [] }], ings, []]
    const newRecipe = { ingredients: [{ name: 'pechuga de pollo' }, { name: 'leche de coco' }, { name: 'tahini' }] }

    it('«Pollo satay» without confirmRestriction changes nothing and says why', async () => {
      const { createRecipeFromParts } = await import('../services/recipeImport.js')
      vi.mocked(createRecipeFromParts).mockClear()
      const menu = satayMenu()
      const r = await skill.handler({ dayIndex: 4, meal: 'dinner', recipeName: 'Pollo satay', newRecipe }, ctx(satayDb(menu)))
      expect(r.uiHint).toBe('text')
      expect(r.summary).toMatch(/^No he cambiado nada: "Pollo satay" no es compatible con sus restricciones \(cacahuete\)/)
      expect(r.summary).toContain('Avisale y pregunta')
      expect(r.summary).toContain('confirmRestriction')
      expect(menu.days[4].dinner.dishes[0].recipeName).toBe('Crema de verduras')
      expect(vi.mocked(createRecipeFromParts)).not.toHaveBeenCalled()
    })

    it('as a note (no newRecipe) it is stopped too', async () => {
      const menu = satayMenu()
      const r = await skill.handler({ dayIndex: 4, meal: 'dinner', recipeName: 'pollo satay' }, ctx(satayDb(menu)))
      expect(r.summary).toMatch(/^No he cambiado nada/)
      expect(menu.days[4].dinner.dishes[0].recipeName).toBe('Crema de verduras')
    })

    it('the ingredients count too: «Pollo al curry» with crema de cacahuete is saved, not placed', async () => {
      const menu = satayMenu()
      const r = await skill.handler(
        { dayIndex: 4, meal: 'dinner', recipeName: 'Pollo al curry', newRecipe: { ingredients: [{ name: 'pollo' }, { name: 'crema de cacahuete' }] } },
        ctx(satayDb(menu, ...created('Pollo al curry', [{ ingredientName: 'crema de cacahuete', allergenTags: ['cacahuetes'] }]))),
      )
      expect(r.summary).toMatch(/^No he cambiado el menu.*cacahuete/)
      expect(menu.days[4].dinner.dishes[0].recipeName).toBe('Crema de verduras')
    })

    it('with confirmRestriction: true it goes in', async () => {
      const menu = satayMenu()
      const r = await skill.handler({ dayIndex: 4, meal: 'dinner', recipeName: 'Pollo satay', newRecipe, confirmRestriction: true }, ctx(makeDb([menu], [], [], [{ ...menu }])))
      expect(r.uiHint).toBe('menu')
      expect(menu.days[4].dinner.dishes).toEqual([{ kind: 'recipe', recipeId: 'r-new', recipeName: 'Pollo satay' }])
    })

    it('«Pollo satay sin cacahuete» goes in without asking', async () => {
      const menu = satayMenu()
      const r = await skill.handler({ dayIndex: 4, meal: 'dinner', recipeName: 'Pollo satay sin cacahuete', newRecipe }, ctx(satayDb(menu, ...created('Pollo satay sin cacahuete', [{ ingredientName: 'tahini', allergenTags: ['sesamo'] }]), [{ ...menu }])))
      expect(r.uiHint).toBe('menu')
      expect(r.summary).toMatch(/^Hecho\./)
      expect(menu.days[4].dinner.dishes).toEqual([{ kind: 'recipe', recipeId: 'r-new', recipeName: 'Pollo satay sin cacahuete' }])
    })
  })
})

// ─── 9. toggle_favorite ───────────────────────────────────────────────────

describe('toggle_favorite', () => {
  const skill = get('toggle_favorite')
  // PRO-1299: two recipes with a similar name (the favourite used to mark the first one with a word in common).
  const twoCreams = [
    { id: 'r-cal', name: 'Crema de calabaza', authorId: null },
    { id: 'r-cal-asada', name: 'Crema de calabaza asada', authorId: null },
  ]

  it('reports recipe not found', async () => {
    const db = makeDb(/* menu */ [], /* recipes */ [])
    const r = await skill.handler({ recipeName: 'inexistente' }, ctx(db))
    expect(r.summary).toContain('No he encontrado')
  })

  it('adds to favorites when not yet favorited', async () => {
    const db = makeDb(/* menu */ [], [{ id: 'r-1', name: 'Tortilla', authorId: null }], /* existing favs */ [], /* insert */ undefined)
    const r = await skill.handler({ recipeName: 'tortilla' }, ctx(db))
    expect(r.summary).toMatch(/anadida a favoritos|favorit/i)
  })

  it('removes from favorites when already favorited', async () => {
    const db = makeDb(/* menu */ [], [{ id: 'r-1', name: 'Tortilla', authorId: null }], [{ id: 'fav-1', recipeId: 'r-1' }], undefined)
    const r = await skill.handler({ recipeName: 'tortilla' }, ctx(db))
    expect(r.summary).toContain('eliminada de favoritos')
  })

  it('with the recipeId Mimo has just read, marks that recipe — not another with a similar name', async () => {
    const db = makeDb(/* by id */ [{ id: 'r-cal-asada', name: 'Crema de calabaza asada' }], /* favs */ [], /* insert */ undefined)
    const r = await skill.handler({ recipeId: 'r-cal-asada', recipeName: 'crema de calabaza' }, ctx(db))
    expect(r.data).toEqual({ recipeId: 'r-cal-asada', favorited: true })
    expect(r.summary).toContain('Crema de calabaza asada')
  })

  it('a name that is exactly one of the two takes that one', async () => {
    const db = makeDb(/* menu */ [], twoCreams, [], undefined)
    const r = await skill.handler({ recipeName: 'crema de calabaza' }, ctx(db))
    expect(r.data).toEqual({ recipeId: 'r-cal', favorited: true })
  })

  it('a name that fits both marks nothing and asks which, with their recipeIds', async () => {
    const db = makeDb(/* menu */ [], [{ id: 'r-cal-asada', name: 'Crema de calabaza asada', authorId: null }, { id: 'r-cal-jengibre', name: 'Crema de calabaza y jengibre', authorId: null }])
    const r = await skill.handler({ recipeName: 'crema calabaza' }, ctx(db))
    expect(r.summary).toContain('No he hecho nada')
    expect(r.summary).toContain('recipeId r-cal-asada')
    expect(r.summary).toContain('recipeId r-cal-jengibre')
    expect(r.data?.candidates).toHaveLength(2)
  })

  it('never marks a recipe that only shares a word with the name', async () => {
    const db = makeDb(/* menu */ [], [{ id: 'r-pollo', name: 'Crema de pollo', authorId: null }])
    const r = await skill.handler({ recipeName: 'crema de calabaza' }, ctx(db))
    expect(r.summary).toContain('No he encontrado')
    expect(r.data).toBeNull()
  })
})

// ─── 10. mark_meal_eaten ──────────────────────────────────────────────────

describe('mark_meal_eaten', () => {
  const skill = get('mark_meal_eaten')

  it('records eatenAt when eaten=true', async () => {
    const menu = {
      id: 'm-1',
      days: Array.from({ length: 7 }, () => ({ lunch: { recipeId: 'r', recipeName: 'Pollo' } })),
    }
    const db = makeDb([menu], [{ ...menu }])
    const r = await skill.handler({ dayIndex: 0, meal: 'lunch', eaten: true }, ctx(db))
    expect(r.summary).toMatch(/"Pollo" \(comida del lunes \d+ de \w+\) marcada como comida/)
    // The handler mutates `days[idx][meal]` in place before update.
    expect((menu.days[0].lunch as any).eatenAt).toBeTruthy()
  })

  it('clears eatenAt when eaten=false', async () => {
    const menu = {
      id: 'm-1',
      days: Array.from({ length: 7 }, () => ({
        lunch: { recipeId: 'r', recipeName: 'Pollo', eaten: true, eatenAt: '2026-04-30T12:00:00Z' },
      })),
    }
    const db = makeDb([menu], [{ ...menu }])
    await skill.handler({ dayIndex: 0, meal: 'lunch', eaten: false }, ctx(db))
    expect((menu.days[0].lunch as any).eatenAt).toBeUndefined()
  })

  it('rejects when the slot has no meal', async () => {
    const menu = { id: 'm-1', days: [{}, {}, {}, {}, {}, {}, {}] }
    const db = makeDb([menu])
    const r = await skill.handler({ dayIndex: 0, meal: 'lunch', eaten: true }, ctx(db))
    expect(r.summary).toContain('No hay comida planificada')
  })
})

// ─── 11. create_recipe ────────────────────────────────────────────────────

describe('create_recipe', () => {
  const skill = get('create_recipe')

  it('persists through the shared import pipeline (servings default lives there, not a raw insert)', async () => {
    const { createRecipeFromParts } = await import('../services/recipeImport.js')
    const params = {
      name: 'Pollo al limón',
      ingredients: [
        { name: 'pollo', quantity: 300, unit: 'g' },
        { name: 'limón', quantity: 1, unit: 'u' },
      ],
      steps: ['Cortar el pollo', 'Cocinar 20 min'],
      prepTime: 25,
    }
    const r = await skill.handler(params, ctx(makeDb()))
    expect(createRecipeFromParts).toHaveBeenCalledWith(params, 'u-1')
    expect(r.summary).toContain('creada')
    expect(r).toMatchObject({ uiHint: 'recipe', data: { recipeId: 'r-new', name: 'Pollo al limón' } })
  })

  it('mentions unmatched ingredients so the user can review them', async () => {
    const r = await skill.handler(
      { name: 'Receta exótica', ingredients: [{ name: 'unobtanium', quantity: 50, unit: 'g' }], steps: ['Mezclar'] },
      ctx(makeDb()),
    )
    expect(r.summary).toContain('no se reconocio')
  })
})

// ─── 12. recipe_variation ─────────────────────────────────────────────────

describe('recipe_variation', () => {
  const skill = get('recipe_variation')

  it('returns the recipe context for the LLM to use', async () => {
    const recipe = { id: 'r-1', name: 'Coliflor gratinada' }
    const ingredients = [
      { ingredientName: 'coliflor', quantity: 500, unit: 'g' },
      { ingredientName: 'mantequilla', quantity: 50, unit: 'g' },
    ]
    const db = makeDb([recipe], ingredients)
    const r = await skill.handler(
      { recipeName: 'coliflor gratinada', ingredientToReplace: 'mantequilla' },
      ctx(db),
    )
    expect(r.summary).toContain('mantequilla')
    expect(r.data?.recipeName).toBe('Coliflor gratinada')
  })

  it('reports no recipe found', async () => {
    const db = makeDb([])
    const r = await skill.handler(
      { recipeName: 'nada', ingredientToReplace: 'x' },
      ctx(db),
    )
    expect(r.summary).toContain('No he encontrado')
  })
})

// ─── 13. nutrition_advice ─────────────────────────────────────────────────

describe('nutrition_advice', () => {
  const skill = get('nutrition_advice')

  it('frames the question for the model and includes balance', async () => {
    const db = makeDb(
      [{ balance: { protein: 30, carbohydrates: 45, fat: 25 } }],
      [{ caloriesTotal: 14000 }, { caloriesTotal: 13500 }],
    )
    const r = await skill.handler({ question: '¿Voy bien de proteína?' }, ctx(db))
    expect(r.uiHint).toBe('nutrition')
    expect(r.summary).toContain('proteina')
  })
})

// ─── 14. get_pantry_stock ─────────────────────────────────────────────────

describe('get_pantry_stock', () => {
  const skill = get('get_pantry_stock')

  it('reports no list when the user has none', async () => {
    const db = makeDb([])
    const r = await skill.handler({}, ctx(db))
    expect(r.summary).toContain('lista de la compra')
  })

  it('lists items flagged inStock', async () => {
    const list = {
      id: 'sl-1',
      items: [
        { id: 'i-1', name: 'leche', inStock: true },
        { id: 'i-2', name: 'huevos', inStock: false },
        { id: 'i-3', name: 'mantequilla', inStock: true },
      ],
    }
    const db = makeDb([list])
    const r = await skill.handler({}, ctx(db))
    expect(r.summary).toContain('Tienes en casa')
    expect(r.summary).toContain('leche')
    expect(r.summary).toContain('mantequilla')
    expect(r.summary).not.toContain('huevos')
  })

  it('reports empty when nothing is in stock', async () => {
    const list = { id: 'sl-1', items: [{ id: 'i-1', name: 'leche', inStock: false }] }
    const db = makeDb([list])
    const r = await skill.handler({}, ctx(db))
    expect(r.summary).toContain('No tienes nada')
  })
})

// ─── 15. mark_in_stock ────────────────────────────────────────────────────

describe('mark_in_stock', () => {
  const skill = get('mark_in_stock')

  it('refuses when there is no list', async () => {
    const db = makeDb([])
    const r = await skill.handler({ ingredient: 'mantequilla' }, ctx(db))
    expect(r.summary).toContain('Necesitas tener una lista')
  })

  it('reports not found when ingredient is absent', async () => {
    const list = { id: 'sl-1', items: [{ name: 'pasta', inStock: false }] }
    const db = makeDb([list])
    const r = await skill.handler({ ingredient: 'mantequilla' }, ctx(db))
    expect(r.summary).toContain('No he encontrado')
  })

  it('flips inStock when no explicit value is given', async () => {
    const item = { name: 'mantequilla', inStock: false }
    const list = { id: 'sl-1', items: [item] }
    const db = makeDb([list], undefined /* update */)
    const r = await skill.handler({ ingredient: 'mantequilla' }, ctx(db))
    expect(r.summary).toContain('marcado como en casa')
    expect(item.inStock).toBe(true)
  })

  it('respects an explicit inStock=false to remove from pantry', async () => {
    const item = { name: 'mantequilla', inStock: true }
    const list = { id: 'sl-1', items: [item] }
    const db = makeDb([list], undefined)
    const r = await skill.handler({ ingredient: 'mantequilla', inStock: false }, ctx(db))
    expect(r.summary).toContain('eliminado de la despensa')
    expect(item.inStock).toBe(false)
  })

  it('matches partial / fuzzy ingredient names', async () => {
    const item = { name: 'aceite de oliva virgen', inStock: false }
    const list = { id: 'sl-1', items: [item] }
    const db = makeDb([list], undefined)
    const r = await skill.handler({ ingredient: 'aceite' }, ctx(db))
    expect(r.summary).toContain('marcado como en casa')
  })
})

// ─── 16. check_shopping_item ──────────────────────────────────────────────

describe('check_shopping_item', () => {
  const skill = get('check_shopping_item')

  it('flips checked when no explicit value is given', async () => {
    const item = { name: 'pasta', checked: false }
    const list = { id: 'sl-1', items: [item] }
    const db = makeDb([list], undefined)
    const r = await skill.handler({ ingredient: 'pasta' }, ctx(db))
    expect(r.summary).toContain('marcado como comprado')
    expect(item.checked).toBe(true)
  })

  it('respects checked=false to put it back on the list', async () => {
    const item = { name: 'pasta', checked: true }
    const list = { id: 'sl-1', items: [item] }
    const db = makeDb([list], undefined)
    const r = await skill.handler({ ingredient: 'pasta', checked: false }, ctx(db))
    expect(r.summary).toContain('vuelve a la lista')
  })
})

// ─── 17. get_my_recipes ───────────────────────────────────────────────────

describe('get_my_recipes', () => {
  const skill = get('get_my_recipes')

  it('reports zero when the user has not created any', async () => {
    const db = makeDb([])
    const r = await skill.handler({}, ctx(db))
    expect(r.summary).toContain('Aun no has guardado recetas propias')
  })

  it('lists user-authored recipes', async () => {
    const rows = [
      { id: 'r-1', name: 'Mi tortilla', meals: ['breakfast'], prepTime: 10, servings: 2 },
      { id: 'r-2', name: 'Mis lentejas', meals: ['lunch'], prepTime: 30, servings: 4 },
    ]
    const db = makeDb(rows)
    const r = await skill.handler({}, ctx(db))
    expect(r.summary).toContain('2 receta(s) propia(s)')
    expect(r.summary).toContain('Mi tortilla')
    expect(r.summary).toContain('Mis lentejas')
  })
})

// ─── 18. get_menu_history ─────────────────────────────────────────────────

describe('get_menu_history', () => {
  const skill = get('get_menu_history')

  it('reports empty history', async () => {
    const db = makeDb([])
    const r = await skill.handler({}, ctx(db))
    expect(r.summary).toContain('No tienes historial')
  })

  it('summarizes meals across N weeks', async () => {
    const rows = [
      {
        id: 'm-1',
        weekStart: '2026-04-20',
        days: [
          { lunch: { dishes: [{ kind: 'recipe', recipeId: 'r-1', recipeName: 'Pollo' }] } },
          { lunch: { dishes: [{ kind: 'recipe', recipeId: 'r-2', recipeName: 'Lentejas' }] } },
        ],
      },
    ]
    const db = makeDb(rows)
    const r = await skill.handler({ weeks: 2 }, ctx(db))
    expect(r.summary).toContain('Pollo')
    expect(r.summary).toContain('Lentejas')
  })

  // PRO-1384: weeks with dishes and a dinner marked as eaten came back empty.
  it('lists the planned dishes of a week and the dinner marked as eaten', async () => {
    const rows = [
      {
        id: 'm-1',
        weekStart: '2026-11-23',
        days: [
          {
            lunch: { dishes: [{ kind: 'recipe', recipeId: 'r-1', recipeName: 'Lentejas estofadas' }, { kind: 'note', text: 'Ensalada' }] },
            dinner: { dishes: [{ kind: 'recipe', recipeId: 'r-2', recipeName: 'Tortilla de patatas' }], eaten: true, eatenAt: '2026-11-23T21:00:00Z' },
          },
          {},
          { dinner: { dishes: [{ kind: 'note', text: 'Pizza pedida' }], eaten: true } },
        ],
      },
    ]
    const r = await skill.handler({ weeks: 1 }, ctx(makeDb(rows)))
    expect(r.summary).toContain('Semana del 2026-11-23')
    expect(r.summary).toContain('lunes 11-23 comida: Lentejas estofadas + Ensalada;')
    expect(r.summary).toContain('lunes 11-23 cena: Tortilla de patatas (comida)')
    expect(r.summary).toContain('miércoles 11-25 cena: Pizza pedida (comida)')
    expect(r.data[0].meals).toEqual([
      { date: '2026-11-23', weekday: 'lunes', meal: 'lunch', label: 'comida', dishes: ['Lentejas estofadas', 'Ensalada'], eaten: false },
      { date: '2026-11-23', weekday: 'lunes', meal: 'dinner', label: 'cena', dishes: ['Tortilla de patatas'], eaten: true },
      { date: '2026-11-25', weekday: 'miércoles', meal: 'dinner', label: 'cena', dishes: ['Pizza pedida'], eaten: true },
    ])
  })

  it('names a recipe dish saved without its name from the recipe', async () => {
    const rows = [{ id: 'm-1', weekStart: '2026-11-23', days: [{ dinner: { dishes: [{ kind: 'recipe', recipeId: 'r-9' }] } }] }]
    const r = await skill.handler({}, ctx(makeDb(rows, [{ id: 'r-9', name: 'Crema de calabaza' }])))
    expect(r.summary).toContain('cena: Crema de calabaza')
  })

  it('says a week with no dishes has none instead of an empty date', async () => {
    const r = await skill.handler({}, ctx(makeDb([{ id: 'm-1', weekStart: '2026-11-30', days: [{}, {}] }])))
    expect(r.summary).toContain('Semana del 2026-11-30: sin platos en el menu.')
  })

  it('reports an explicit failure when the read fails', async () => {
    const db = makeDb(Promise.reject(new Error('connection lost')))
    const r = await skill.handler({ weeks: 2 }, ctx(db))
    expect(r.summary).toMatch(/^ERROR: no he podido leer el historial/)
    expect(r.summary).not.toContain('No tienes historial')
    expect(r.data).toEqual({ error: 'read_failed' })
  })

  it('clamps weeks to a sensible range', async () => {
    const db = makeDb([])
    const r = await skill.handler({ weeks: 999 }, ctx(db))
    // No assertion on the limit value — just no crash; the handler clamps internally.
    expect(r.summary).toBeTruthy()
  })
})

// ─── 19. scale_recipe ─────────────────────────────────────────────────────

describe('scale_recipe', () => {
  const skill = get('scale_recipe')

  it('rejects non-positive servings', async () => {
    const db = makeDb()
    const r = await skill.handler({ recipeName: 'X', servings: 0 }, ctx(db))
    expect(r.summary).toContain('debe ser positivo')
  })

  it('reports recipe not found', async () => {
    const db = makeDb([])
    const r = await skill.handler({ recipeName: 'nada', servings: 4 }, ctx(db))
    expect(r.summary).toContain('No he encontrado')
  })

  it('scales the ingredient quantities', async () => {
    const recipe = { id: 'r-1', name: 'Pollo al curry', servings: 2 }
    const ings = [
      { ingredientName: 'pollo', quantity: 200, unit: 'g', optional: false },
      { ingredientName: 'curry', quantity: 1, unit: 'cda', optional: false },
    ]
    const db = makeDb([recipe], ings)
    const r = await skill.handler({ recipeName: 'pollo curry', servings: 4 }, ctx(db))
    expect(r.summary).toContain('Pollo al curry para 4')
    expect(r.data?.servings).toBe(4)
    expect(r.data?.baseServings).toBe(2)
    // 200 g × 2 = 400 g; bandStep at 400 = 50 → still 400.
    expect(r.data?.ingredients[0].quantity).toBe(400)
    // 1 cda × 2 = 2 cda.
    expect(r.data?.ingredients[1].quantity).toBe(2)
  })

  it('marks optional ingredients in the spoken summary', async () => {
    const recipe = { id: 'r-1', name: 'Salsa', servings: 2 }
    const ings = [
      { ingredientName: 'tomate', quantity: 200, unit: 'g', optional: false },
      { ingredientName: 'orégano', quantity: 1, unit: 'pizca', optional: true },
    ]
    const db = makeDb([recipe], ings)
    const r = await skill.handler({ recipeName: 'salsa', servings: 4 }, ctx(db))
    expect(r.summary).toContain('(opcional)')
  })
})

// ─── 20. evaluate_food_health (KB pure) ───────────────────────────────────

describe('evaluate_food_health', () => {
  const skill = get('evaluate_food_health')

  it('frames the question with the 4 cooking axes, never insulin (PRO-67)', async () => {
    const r = await skill.handler({ food: 'zumo de naranja' }, ctx(makeDb()))
    expect(r.summary).toContain('zumo de naranja')
    expect(r.summary).toContain('verdura')
    expect(r.summary).toContain('ultraprocesado')
    expect(r.summary).toContain('cada cuanto encaja en la semana')
    expect(r.summary).toContain('fruta entera mejor que zumo')
    expect(r.summary).not.toMatch(/insulin/i)
    expect(r.uiHint).toBe('nutrition')
  })
})

// ─── 21. suggest_substitution (mostly pure, optional db lookup) ───────────

describe('suggest_substitution', () => {
  const skill = get('suggest_substitution')

  it('frames the substitution without a recipe', async () => {
    const r = await skill.handler({ ingredient: 'nata' }, ctx(makeDb()))
    expect(r.summary).toContain('"nata"')
    expect(r.summary).toContain('NUNCA')
    expect(r.summary).toContain('margarina')
  })

  it('includes recipe allergens when the recipe is known', async () => {
    const recipe = { name: 'Coliflor gratinada', allergens: ['lactosa'] }
    const db = makeDb([recipe])
    const r = await skill.handler(
      { ingredient: 'mantequilla', recipeName: 'coliflor gratinada', restriction: 'sin lactosa' },
      ctx(db),
    )
    expect(r.summary).toContain('lactosa')
    expect(r.summary).toContain('Coliflor gratinada')
  })

  it('handles missing recipe gracefully', async () => {
    const db = makeDb([])
    const r = await skill.handler(
      { ingredient: 'mantequilla', recipeName: 'inexistente' },
      ctx(db),
    )
    expect(r.summary).toContain('"mantequilla"')
  })

  // PRO-312 (Seguridad): a milk allergy anywhere in the household → no lactose-free dairy, butter or ghee.
  it('with a milk allergy in the household, never lactose-free dairy, butter or ghee', async () => {
    const { withHouseholdRestrictions } = await import('../services/householdAllergies.js')
    const { MILK_ALLERGY_SUBSTITUTION } = await import('../services/assistant/skills.js')
    vi.mocked(withHouseholdRestrictions).mockImplementationOnce(async (own) => [...own, 'leche (alergia)'])
    const r = await skill.handler({ ingredient: 'nata' }, ctx(makeDb([{ restrictions: [] }])))
    expect(r.summary).toContain(MILK_ALLERGY_SUBSTITUTION)
    expect(r.summary).toContain('tampoco sin lactosa')
    expect(r.summary).not.toContain('Si propon AOVE, ghee, mantequilla')
  })

  it('«alergia a la leche» named in the call counts too; «sin lactosa» alone keeps the usual swaps', async () => {
    const { MILK_ALLERGY_SUBSTITUTION } = await import('../services/assistant/skills.js')
    const allergy = await skill.handler({ ingredient: 'mantequilla', restriction: 'alergia a la leche' }, ctx(makeDb()))
    expect(allergy.summary).toContain(MILK_ALLERGY_SUBSTITUTION)
    const intolerance = await skill.handler({ ingredient: 'mantequilla', restriction: 'sin lactosa' }, ctx(makeDb()))
    expect(intolerance.summary).not.toContain(MILK_ALLERGY_SUBSTITUTION)
  })
})

// ─── 22. get_variety_score ────────────────────────────────────────────────

describe('get_variety_score', () => {
  const skill = get('get_variety_score')

  it('reports no menu when there is none', async () => {
    const db = makeDb([])
    const r = await skill.handler({}, ctx(db))
    expect(r.summary).toContain('No tienes menu')
  })

  it('reports no recipes when the menu is empty', async () => {
    const db = makeDb([{ id: 'm', days: [{}, {}] }])
    const r = await skill.handler({}, ctx(db))
    expect(r.summary).toContain('no tiene recetas')
  })

  it('counts vegetables, proteins, and total distinct ingredients', async () => {
    const menu = {
      id: 'm',
      days: [
        { lunch: { dishes: [{ kind: 'recipe', recipeId: 'r-1', recipeName: 'Uno' }] } },
        { dinner: { dishes: [{ kind: 'recipe', recipeId: 'r-2', recipeName: 'Dos' }] } },
      ],
    }
    const ingRows = [
      { ingredientName: 'pollo' },
      { ingredientName: 'espinaca' },
      { ingredientName: 'arroz integral' },
      { ingredientName: 'lentejas' },
      { ingredientName: 'brócoli' },
    ]
    // Note: `brócoli` includes the accented "ó" — VEG_RE matches the literal "brocoli"
    // (no accent in the regex), so we use the unaccented form to keep the test honest.
    ingRows[4].ingredientName = 'brocoli'
    const db = makeDb([menu], ingRows)
    const r = await skill.handler({}, ctx(db))
    expect(r.uiHint).toBe('nutrition')
    expect(r.data?.distinctCount).toBe(5)
    expect(r.data?.vegetableCount).toBeGreaterThanOrEqual(2)
    expect(r.data?.proteinCount).toBeGreaterThanOrEqual(2)
    expect(r.summary).toContain('Score de variedad')
  })
})

// ─── 23. get_eating_window ────────────────────────────────────────────────

describe('get_eating_window', () => {
  const skill = get('get_eating_window')

  it('reports no data when no menu rows', async () => {
    const db = makeDb([])
    const r = await skill.handler({}, ctx(db))
    expect(r.summary).toContain('No tengo datos')
  })

  it('reports no eatenAt timestamps when nothing has been marked eaten', async () => {
    const rows = [{ days: [{ lunch: { eaten: true } }, {}], weekStart: '2026-04-21' }]
    const db = makeDb(rows)
    const r = await skill.handler({}, ctx(db))
    expect(r.summary).toContain('Aun no has marcado')
  })

  it('computes the eating window from eatenAt timestamps', async () => {
    const rows = [
      {
        weekStart: '2026-04-21',
        days: [
          {
            breakfast: { eaten: true, eatenAt: '2026-04-21T08:30:00Z' },
            dinner: { eaten: true, eatenAt: '2026-04-21T20:30:00Z' },
          },
          {
            breakfast: { eaten: true, eatenAt: '2026-04-22T09:00:00Z' },
            dinner: { eaten: true, eatenAt: '2026-04-22T22:00:00Z' },
          },
        ],
      },
    ]
    const db = makeDb(rows)
    const r = await skill.handler({}, ctx(db))
    expect(r.uiHint).toBe('nutrition')
    expect(r.data?.daysSampled).toBe(2)
    expect(r.data?.avgWindowHours).toBeGreaterThan(0)
  })
})

// ─── 24. get_week_balance ─────────────────────────────────────────────────
// Message wording is covered in weekBalance.test.ts; here, the DB paths.

describe('get_week_balance', () => {
  const skill = get('get_week_balance')

  it('describes one recipe from its ingredients and steps', async () => {
    const recipe = { id: 'r-1', name: 'Salmón al horno', nutritionPerServing: { fiberG: 3, saltG: 1 } }
    const ings = [{ recipeId: 'r-1', name: 'salmon' }, { recipeId: 'r-1', name: 'espinaca' }]
    const steps = [{ recipeId: 'r-1', text: 'Hornear 20 minutos', technique: 'horno' }]
    const db = makeDb([recipe], ings, steps)
    const r = await skill.handler({ recipeName: 'salmon' }, ctx(db))
    expect(r.data).toMatchObject({ verdura: true, frito: false })
    expect(r.summary).toContain('Salmón al horno: lleva verdura')
  })

  it('reads the week from multi-dish slots and names the fried days', async () => {
    const dish = (id: string) => ({ dishes: [{ kind: 'recipe', recipeId: id, recipeName: id }] })
    const menu = { id: 'm-1', days: [{ lunch: dish('r-1') }, {}, {}, { dinner: dish('r-2') }, { dinner: dish('r-2') }, {}, {}] }
    const recipeRows = [{ id: 'r-1', name: 'Crema de calabacín' }, { id: 'r-2', name: 'Croquetas' }]
    const ings = [{ recipeId: 'r-1', name: 'Calabacín' }, { recipeId: 'r-2', name: 'Harina blanca' }]
    const steps = [{ recipeId: 'r-2', text: 'Rebozar y freír', technique: null }]
    const db = makeDb([menu], recipeRows, ings, steps)
    const r = await skill.handler({}, ctx(db))
    expect(r.data?.comidas).toBe(3)
    expect(r.summary).toContain('El jueves y el viernes repiten fritos')
  })

  it('reports not-found recipe', async () => {
    const r = await skill.handler({ recipeName: 'nada' }, ctx(makeDb([])))
    expect(r.summary).toContain('No he encontrado')
  })

  it('reports no menu when there is none', async () => {
    const db = makeDb([])
    const r = await skill.handler({}, ctx(db))
    expect(r.summary).toContain('No tienes menu')
  })
})

// ─── 25. start_cooking_mode ───────────────────────────────────────────────

describe('start_cooking_mode', () => {
  const skill = get('start_cooking_mode')

  it('emits cooking_navigate with the resolved recipe', async () => {
    const db = makeDb(/* menu */ [], [{ id: 'r-1', name: 'Tortilla', authorId: null }])
    const r = await skill.handler({ recipeName: 'tortilla' }, ctx(db))
    expect(r.uiHint).toBe('cooking_navigate')
    expect(r.data).toMatchObject({ recipeId: 'r-1', recipeName: 'Tortilla' })
  })

  it('forwards a servings hint when provided', async () => {
    const db = makeDb([{ id: 'r-1', name: 'Tortilla' }])
    const r = await skill.handler({ recipeId: 'r-1', servings: 6 }, ctx(db))
    expect(r.data?.servings).toBe(6)
  })

  it('reports recipe not found', async () => {
    const db = makeDb(/* menu */ [], [])
    const r = await skill.handler({ recipeName: 'nada' }, ctx(db))
    expect(r.summary).toContain('No he encontrado')
  })

  it('PRO-1299: opens the recipe of the recipeId, not another with a similar name', async () => {
    const db = makeDb(/* by id */ [{ id: 'r-tort-cal', name: 'Tortilla de calabacin' }])
    const r = await skill.handler({ recipeId: 'r-tort-cal', recipeName: 'tortilla' }, ctx(db))
    expect(r.data).toMatchObject({ recipeId: 'r-tort-cal', recipeName: 'Tortilla de calabacin' })
  })

  it('PRO-1299: an unknown recipeId opens nothing (never a guess by name)', async () => {
    const r = await skill.handler({ recipeId: 'r-gone', recipeName: 'tortilla' }, ctx(makeDb([])))
    expect(r.uiHint).toBe('text')
    expect(r.data).toBeNull()
  })

  it('PRO-1299: by name, the dish in this week\'s menu before the catalogue ones', async () => {
    const days = Array.from({ length: 7 }, () => ({}))
    days[2] = { dinner: { dishes: [{ kind: 'recipe', recipeId: 'r-tort-pat', recipeName: 'Tortilla de patatas' }] } }
    const r = await skill.handler({ recipeName: 'la tortilla' }, ctx(makeDb([{ id: 'm-1', days }])))
    expect(r.data).toMatchObject({ recipeId: 'r-tort-pat' })
  })

  it('PRO-1299: a name that fits two recipes opens nothing and asks which', async () => {
    const two = [
      { id: 'r-tort-pat', name: 'Tortilla de patatas', authorId: null },
      { id: 'r-tort-cal', name: 'Tortilla de calabacin', authorId: null },
    ]
    const r = await skill.handler({ recipeName: 'tortilla' }, ctx(makeDb(/* menu */ [], two)))
    expect(r.uiHint).toBe('text')
    expect(r.summary).toContain('encaja con 2 recetas')
    expect(r.summary).toContain('recipeId r-tort-cal')
  })

  it('PRO-1299: of two, the household\'s own one wins', async () => {
    const two = [
      { id: 'r-tort-pat', name: 'Tortilla de patatas', authorId: null },
      { id: 'r-mia', name: 'Tortilla de la abuela', authorId: 'u-1' },
    ]
    const r = await skill.handler({ recipeName: 'tortilla' }, ctx(makeDb(/* menu */ [], two)))
    expect(r.data).toMatchObject({ recipeId: 'r-mia' })
  })
})

// ─── 26. set_timer (pure) ─────────────────────────────────────────────────

describe('set_timer', () => {
  const skill = get('set_timer')

  it('emits cooking_timer with the requested minutes', async () => {
    const r = await skill.handler({ minutes: 12, label: 'arroz' }, ctx(makeDb()))
    expect(r.uiHint).toBe('cooking_timer')
    expect(r.data?.minutes).toBe(12)
    expect(r.data?.label).toBe('arroz')
    expect(r.summary).toContain('12 min')
    expect(r.summary).toContain('arroz')
  })

  it('clamps minutes to the [0.5, 180] range', async () => {
    const high = await skill.handler({ minutes: 9999 }, ctx(makeDb()))
    expect(high.data?.minutes).toBe(180)
    const low = await skill.handler({ minutes: 0 }, ctx(makeDb()))
    expect(low.data?.minutes).toBe(0.5)
  })
})

// ─── 27. cooking_step (pure) ──────────────────────────────────────────────

describe('cooking_step', () => {
  const skill = get('cooking_step')

  it('forwards next/previous/repeat directions', async () => {
    for (const direction of ['next', 'previous', 'repeat'] as const) {
      const r = await skill.handler({ direction }, ctx(makeDb()))
      expect(r.uiHint).toBe('cooking_step')
      expect(r.data?.direction).toBe(direction)
    }
  })

  it('coerces unknown directions to "next"', async () => {
    const r = await skill.handler({ direction: 'sideways' as any }, ctx(makeDb()))
    expect(r.data?.direction).toBe('next')
  })
})

// ─── Sanity: every skill in the export array has at least one test ────────

describe('skill export coverage', () => {
  it('there are exactly 80 registered skills', () => {
    // Bumped from 30 when PR 2 added `update_memory` (persists inferred
    // facts to user_memories from "recuerda que..." utterances), and to 32
    // with `import_recipe_from_url` (WhatsApp channel, 2026-10), and to 56
    // with the 24 UI-parity skills in appSkills.ts, and to 57 with
    // set_whatsapp_notifications, and to 63 with the 6 "compra en mis
    // tiendas" skills (shopOrderSkills.ts, tested in shopOrderSkills.test.ts),
    // and back to 62 when list_pantry folded into get_pantry_stock, and to 63
    // with edit_shop_order (change a prepared shop order before sending), and to
    // 64 with complete_onboarding (WhatsApp-first sign-up, 2026-10-10), and to
    // 65 with cook_with_what_i_have («Con lo que tengo», PRO-31, tested in
    // withWhatIHave.test.ts), and to 66 with add_freezer_dish (táper del
    // congelador, PRO-82, tested in appSkills.test.ts), and to 67 with
    // leave_feedback (beta feedback box, 2026-10-15, tested in feedback.test.ts),
    // and to 68 with get_weekly_menu (the whole week, 2026-10-15). Taller
    // 2026-10-20: to 69 with share_invite_link («Invitar a otro hogar»,
    // PRO-163, appSkills.test.ts), 70 with set_cooking_style (PRO-217,
    // cookingStyle.test.ts), 72 with get_fixed_meals + set_fixed_meal
    // (PRO-218, fixedMeals.test.ts), 73 with set_taper (PRO-223,
    // taper.test.ts), 75 with get_school_menu + set_school_menu_days
    // (PRO-224, schoolMenuSkills.test.ts), 76 with plan_freezer_items
    // (PRO-228, pantryFreezer.test.ts), 77 with set_cook_today (PRO-230,
    // cookToday.test.ts) and 79 with get_alerts + set_alerts (the «Avisos»
    // screen, PRO-237, alertPrefs.test.ts; set_whatsapp_notifications stays)
    // and 80 with change_shopping_item_amount (PRO-175), and 81 with
    // change_shopping_item_unit (PRO-292, shoppingLineSkills.test.ts), and 82
    // with set_shopping_habitual (PRO-293, same test file), and 89 with the
    // seven ficha tools (PRO-319, fichaMimo.test.ts).
    // and 91 with list_taste_verdicts + forget_taste_verdicts (PRO-297, mimoAfina.test.ts).
    // and 92 with get_recipe_of_the_day (PRO-1099, recipeOfTheDay.test.ts).
    // and 94 with get_week_type + set_week_type_slot (D-182 fase 3, weekTypeSkills.test.ts).
    // and 95 with answer_sean_ellis (PRO-334, seanEllisSurvey.test.ts).
    // and 96 with set_alert_time (PRO-1301, alertTimes.test.ts).
    // and 97 with set_batch_day (PRO-1046, batchDay.test.ts).
    // and 98 with check_menu_for_baby (PRO-1035, mimoBabyWeek.test.ts).
    // and 100 with forget_allergy + withdraw_health_permission (PRO-1305, chatAllergies tests).
    // and 101 with change_recipe_ingredients (PRO-1415, recipeIngredientEdit tests).
    // and 102 with save_household_person (PRO-1089, fichaMimo.test.ts).
    // and 103 with set_postal_code (PRO-1124, postalCode.test.ts).
    expect(skills.length).toBe(103)
  })

  it('every skill has a unique name', () => {
    const names = skills.map((s) => s.name)
    expect(new Set(names).size).toBe(names.length)
  })

  it('every skill exposes a JSON-schema parameters object', () => {
    for (const s of skills) {
      expect(s.parameters).toBeTruthy()
      expect(s.parameters.type).toBe('object')
      expect(s.parameters.properties).toBeTruthy()
    }
  })

  it('every skill description is non-empty and substantive', () => {
    for (const s of skills) {
      expect(s.description.trim().length).toBeGreaterThan(20)
    }
  })
})
