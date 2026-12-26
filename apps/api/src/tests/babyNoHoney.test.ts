/**
 * PRO-1545: a dish with honey put on the menu (add_dish, swap_meal) in a
 * household with a baby under 1 comes back from the tool with «la ración de
 * Leo, sin miel», so Mimo can't leave it out however it was asked («sin el
 * rollo»). The dish stays for everyone else.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../services/recipeImport.js', () => ({
  createRecipeFromParts: vi.fn(async (parts: { name: string }) => ({ recipeId: 'r-created', name: parts.name, warnings: [] })),
}))
vi.mock('../services/assistant/restrictionConflicts.js', () => ({ restrictionConflicts: vi.fn(async () => []) }))
vi.mock('../services/profile/reader.js', async (orig) => ({ ...(await orig<object>()), loadHouseholdFicha: vi.fn() }))
import { appSkills } from '../services/assistant/appSkills.js'
import { babyNoHoneyLine, babyFlagsOf } from '../services/assistant/babyMenuSkills.js'
import { loadHouseholdFicha } from '../services/profile/reader.js'
import { recipeIngredients, recipeSteps } from '../db/schema.js'
import type { AppApi } from '../services/assistant/appApi.js'

const addDish = appSkills.find((s) => s.name === 'add_dish')!

const MENU = { id: 'm1', days: [{}, {}, {}, {}, {}, {}, {}] }

function fakeApi(recipes: Array<{ id: string; name: string }>) {
  const calls: { method: string; path: string; body?: any }[] = []
  const api: AppApi = async (method, path, body) => {
    calls.push({ method, path, body })
    if (method === 'GET' && path.startsWith('/menu/u1/')) return MENU as any
    if (method === 'GET' && path.startsWith('/recipes')) return recipes as any
    return {} as any
  }
  return { api, calls }
}

/** A drizzle-like db: every chain resolves to the rows of the table it reads. */
function fakeDb(rows: Map<unknown, unknown[]>) {
  const chain = (table?: unknown): any => {
    const c: any = {
      from: (t: unknown) => chain(t),
      innerJoin: () => c,
      where: () => c,
      limit: () => c,
      then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(rows.get(table) ?? []).then(ok, ko),
    }
    return c
  }
  return { select: () => chain() }
}

const YOGURT_DB = fakeDb(
  new Map<unknown, unknown[]>([
    [recipeIngredients, [{ name: 'Yogur natural' }, { name: 'Miel' }]],
    [recipeSteps, [{ text: 'Sirve el yogur con un hilo de miel por encima.' }]],
  ]),
)
const ficha = (persons: Array<{ alias: string; ageBand: string; ageMonths?: number | null }>) =>
  ({ persons: persons.map((p, i) => ({ id: `p${i}`, ...p })) }) as any

beforeEach(() => {
  vi.mocked(loadHouseholdFicha).mockReset()
})

describe('add_dish with honey and a baby at home (PRO-1545)', () => {
  it('«Yogur con miel» with Leo, 9 months: the result says his portion goes without honey; the dish is added', async () => {
    vi.mocked(loadHouseholdFicha).mockResolvedValue(ficha([{ alias: 'Leo', ageBand: '0-2', ageMonths: 9 }]))
    const f = fakeApi([{ id: 'r-yog', name: 'Yogur con miel' }])
    const r = await addDish.handler({ dayIndex: 2, meal: 'snack', recipeName: 'Yogur con miel' }, { userId: 'u1', db: YOGURT_DB, api: f.api })
    expect(f.calls.filter((c) => c.method !== 'GET')).toEqual([{ method: 'POST', path: '/menu/m1/day/2/meal/snack/dish', body: { kind: 'recipe', recipeId: 'r-yog' } }])
    expect(r.summary).toMatch(/^Hecho: he añadido "Yogur con miel"/)
    expect(r.summary).toContain('La racion de Leo, sin miel')
    expect(r.summary).toContain('el plato sigue igual para el resto')
  })

  it('as a note (no recipe), the name is enough', async () => {
    vi.mocked(loadHouseholdFicha).mockResolvedValue(ficha([{ alias: 'Leo', ageBand: '0-2', ageMonths: 9 }]))
    const f = fakeApi([])
    const r = await addDish.handler({ dayIndex: 2, meal: 'snack', recipeName: 'yogur con miel' }, { userId: 'u1', db: YOGURT_DB, api: f.api })
    expect(r.summary).toContain('como nota')
    expect(r.summary).toContain('La racion de Leo, sin miel')
  })

  it('nothing said when the baby is 1 or older, there is no baby, or the dish has no honey', async () => {
    const f = fakeApi([{ id: 'r-yog', name: 'Yogur con miel' }])
    vi.mocked(loadHouseholdFicha).mockResolvedValue(ficha([{ alias: 'Leo', ageBand: '0-2', ageMonths: 14 }]))
    expect((await addDish.handler({ dayIndex: 2, meal: 'snack', recipeName: 'Yogur con miel' }, { userId: 'u1', db: YOGURT_DB, api: f.api })).summary).not.toContain('sin miel')
    vi.mocked(loadHouseholdFicha).mockResolvedValue(ficha([{ alias: 'Ana', ageBand: '3-5' }]))
    expect((await addDish.handler({ dayIndex: 2, meal: 'snack', recipeName: 'Yogur con miel' }, { userId: 'u1', db: YOGURT_DB, api: f.api })).summary).not.toContain('sin miel')

    vi.mocked(loadHouseholdFicha).mockResolvedValue(ficha([{ alias: 'Leo', ageBand: '0-2', ageMonths: 9 }]))
    const plain = fakeDb(new Map<unknown, unknown[]>([[recipeIngredients, [{ name: 'Yogur natural' }, { name: 'Plátano' }]]]))
    const g = fakeApi([{ id: 'r-pl', name: 'Yogur con plátano' }])
    expect((await addDish.handler({ dayIndex: 2, meal: 'snack', recipeName: 'Yogur con plátano' }, { userId: 'u1', db: plain, api: g.api })).summary).not.toContain('sin miel')
  })

  it('the ficha failing never breaks the tool', async () => {
    vi.mocked(loadHouseholdFicha).mockImplementation(async () => { throw new Error('db down') })
    const f = fakeApi([{ id: 'r-yog', name: 'Yogur con miel' }])
    const r = await addDish.handler({ dayIndex: 2, meal: 'snack', recipeName: 'Yogur con miel' }, { userId: 'u1', db: YOGURT_DB, api: f.api })
    expect(r.summary).toMatch(/^Hecho: he añadido "Yogur con miel"/)
  })
})

describe('babyNoHoneyLine', () => {
  const honey = babyFlagsOf({ name: 'Pollo al horno', ingredientNames: ['Pollo', 'Miel', 'Salsa de soja'], stepTexts: [] })
  it('names every baby; nothing without honey or without babies', () => {
    expect(babyNoHoneyLine(['Leo'], honey)).toMatch(/^ La racion de Leo, sin miel/)
    expect(babyNoHoneyLine(['Leo', 'Ana'], honey)).toMatch(/^ Las raciones de Leo y Ana, sin miel/)
    expect(babyNoHoneyLine([], honey)).toBe('')
    expect(babyNoHoneyLine(['Leo'], babyFlagsOf({ name: 'Lentejas', ingredientNames: ['Lentejas'], stepTexts: [] }))).toBe('')
  })
})
