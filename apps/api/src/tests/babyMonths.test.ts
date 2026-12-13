/**
 * PRO-1089 (Marta y Jorge, since 2026-10-11: «2 adultos y un bebé de 10
 * meses»): a baby fits in the house with their age in months, and under 1
 * year (or without the months) the menu and Mimo apply the list of what
 * doesn't go before the age of 1 (PRO-1035).
 *
 * - the months: stored as the birth month, so they go up on their own;
 * - the generator (`loadMatchableRecipes`, what the weekly menu, «Cambiar» and
 *   Mimo's swap load) with «el bebé», 10 months: no dish with honey, soy,
 *   cured meat… — and with a 14-month-old, the same pool as everyone;
 * - Mimo: the context line, and `save_household_person` through the same
 *   routes as «+ Persona».
 */
import { describe, expect, it, vi } from 'vitest'
import { FICHA_PATH, ageMonthsOf, birthMonthFor, householdPersonSchema, mayBeUnderOneYear, type FichaView } from '@ona/shared'

vi.mock('../services/recipeVisibility.js', () => ({
  visibleAuthorIds: async (userId: string) => [userId],
  visibleRecipeWhere: () => undefined,
}))

const { loadMatchableRecipes } = await import('../services/matchableRecipes.js')
const { fichaMenuConstraints, personAgeWords } = await import('../services/profile/reader.js')
const { householdPersonsLine } = await import('../services/assistant/contextLoader.js')
const { saveHouseholdPersonSkill } = await import('../services/assistant/fichaSkills.js')
const { toolsFor } = await import('../services/assistant/skills.js')
const { toolMadeChange } = await import('../services/assistant/claims.js')

const NOW = new Date('2026-12-10T12:00:00Z')

describe('the months of a baby (PRO-1089)', () => {
  it('«10 meses» is stored as the birth month and goes up on its own', () => {
    expect(birthMonthFor(10, NOW)).toBe('2026-02-01')
    expect(ageMonthsOf('2026-02-01', NOW)).toBe(10)
    expect(ageMonthsOf('2026-02-01', new Date('2027-02-03T12:00:00Z'))).toBe(12)
    expect(birthMonthFor(0, NOW)).toBe('2026-12-01')
    expect(ageMonthsOf(birthMonthFor(23, NOW), NOW)).toBe(23)
    expect(ageMonthsOf(null, NOW)).toBeNull()
  })

  it('under 12 months, or 0 to 2 without the months, may be under 1 year', () => {
    expect(mayBeUnderOneYear({ ageBand: '0-2', ageMonths: 10 })).toBe(true)
    expect(mayBeUnderOneYear({ ageBand: '0-2', ageMonths: null })).toBe(true)
    expect(mayBeUnderOneYear({ ageBand: '0-2', ageMonths: 12 })).toBe(false)
    expect(mayBeUnderOneYear({ ageBand: '3-5' })).toBe(false)
    expect(mayBeUnderOneYear({ ageBand: 'adulto' })).toBe(false)
  })

  it('the months only go with 0 to 2, from 0 to 35', () => {
    expect(householdPersonSchema.safeParse({ alias: 'el bebé', ageBand: '0-2', ageMonths: 10 }).success).toBe(true)
    expect(householdPersonSchema.safeParse({ alias: 'el bebé', ageBand: '0-2', ageMonths: null }).success).toBe(true)
    expect(householdPersonSchema.safeParse({ alias: 'el bebé', ageBand: '0-2' }).success).toBe(true)
    expect(householdPersonSchema.safeParse({ alias: 'el bebé', ageBand: '0-2', ageMonths: 36 }).success).toBe(false)
    expect(householdPersonSchema.safeParse({ alias: 'el bebé', ageBand: '0-2', ageMonths: -1 }).success).toBe(false)
    expect(householdPersonSchema.safeParse({ alias: 'la pequeña', ageBand: '3-5', ageMonths: 40 }).success).toBe(false)
    expect(householdPersonSchema.safeParse({ alias: 'la pequeña', ageBand: '3-5', ageMonths: 10 }).success).toBe(false)
  })

  it('the ficha says when someone may be under 1', () => {
    const ficha = (persons: any[]) => ({ householdId: 'h1', portrait: null, persons, facts: [] })
    expect(fichaMenuConstraints(ficha([{ id: 'p1', alias: 'el bebé', ageBand: '0-2', ageMonths: 10 }])).babyUnderOne).toBe(true)
    expect(fichaMenuConstraints(ficha([{ id: 'p1', alias: 'el bebé', ageBand: '0-2', ageMonths: 14 }])).babyUnderOne).toBe(false)
    expect(fichaMenuConstraints(ficha([{ id: 'p1', alias: 'la abuela', ageBand: 'adulto' }])).babyUnderOne).toBe(false)
    expect(fichaMenuConstraints(null).babyUnderOne).toBe(false)
  })
})

// ─── The generator ──────────────────────────────────────────────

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

const recipe = (id: string, name: string) => ({ id, name, authorId: null, servings: 2, course: 'main', meals: ['lunch', 'dinner'], seasons: [] })
const line = (recipeId: string, i: number, ingredientName: string) => ({
  recipeId, ingredientId: `${recipeId}-i${i}`, quantity: 200, unit: 'g', ingredientName, allergenTags: [], containsTags: [], unitWeight: null, density: null, edibleFraction: 1,
})
const RECIPES = [
  recipe('r-merluza', 'Merluza a la plancha con patata'),
  recipe('r-alitas', 'Alitas de pollo glaseadas'),
  recipe('r-guisantes', 'Guisantes con jamón'),
  recipe('r-salmon', 'Salmón marinado con arroz'),
  recipe('r-crema', 'Crema de calabacín'),
]
const LINES = [
  line('r-merluza', 1, 'Merluza'), line('r-merluza', 2, 'Patata'),
  line('r-alitas', 1, 'Alitas de pollo'), line('r-alitas', 2, 'Salsa de soja'), line('r-alitas', 3, 'Miel'),
  line('r-guisantes', 1, 'Guisantes'), line('r-guisantes', 2, 'Jamón serrano'),
  line('r-salmon', 1, 'Salmón'), line('r-salmon', 2, 'Arroz'),
  line('r-crema', 1, 'Calabacín'), line('r-crema', 2, 'Cebolla'),
]
const STEPS = [
  { recipeId: 'r-salmon', index: 0, text: 'Deja el salmón marinado en la nevera 2 horas.' },
  { recipeId: 'r-merluza', index: 0, text: 'Haz la merluza a la plancha 3 minutos por cada lado.' },
]
/** The ficha reads: the user's household, its active facts, its persons, its portrait. */
const ficha = (persons: unknown[]) => [[{ householdId: 'h1' }], [], persons, []]
const noDishDislikes = [[], []]
const person = (birthMonth: string | null) => ({ id: 'p-leo', householdId: 'h1', alias: 'el bebé', ageBand: '0-2', birthMonth, createdAt: NOW, updatedAt: NOW })

async function poolFor(persons: unknown[]): Promise<string[]> {
  vi.setSystemTime(NOW)
  try {
    const out = await loadMatchableRecipes('u-marta', makeDb(RECIPES, ...ficha(persons), LINES, STEPS, ...noDishDislikes))
    return out.map((r) => r.name).sort()
  } finally {
    vi.useRealTimers()
  }
}

describe('the generator with «2 adultos y un bebé de 10 meses» (PRO-1089)', () => {
  it('leaves out every dish with something of the list: honey and soy, cured meat, marinated fish', async () => {
    expect(await poolFor([person(birthMonthFor(10, NOW))])).toEqual(['Crema de calabacín', 'Merluza a la plancha con patata'])
  })

  it('a baby aged 0 to 2 without the months counts as under 1', async () => {
    expect(await poolFor([person(null)])).toEqual(['Crema de calabacín', 'Merluza a la plancha con patata'])
  })

  it('at 14 months, or without a baby, the whole pool', async () => {
    const all = RECIPES.map((r) => r.name).sort()
    expect(await poolFor([person(birthMonthFor(14, NOW))])).toEqual(all)
    expect(await poolFor([])).toEqual(all)
  })
})

// ─── Mimo ───────────────────────────────────────────────────────

describe('Mimo knows who lives here without an account (PRO-1089)', () => {
  it('the context line gives each one with their age; a baby under 1 says so', () => {
    expect(householdPersonsLine([])).toBe('')
    const line = householdPersonsLine([
      { alias: 'el bebé', ageBand: '0-2', ageMonths: 10 },
      { alias: 'la peque', ageBand: '0-2', ageMonths: null },
      { alias: 'la abuela', ageBand: 'adulto' },
      { alias: 'el mayor', ageBand: '6-12' },
    ])
    expect(line).toBe('Personas de la casa sin cuenta: «el bebé», 10 meses (menos de 1 año); «la peque», de 0 a 2 años, sin los meses (puede tener menos de 1 año); «la abuela», adulto; «el mayor», de 6 a 12 años.')
    expect(personAgeWords({ ageBand: '0-2', ageMonths: 1 })).toBe('1 mes (menos de 1 año)')
    expect(personAgeWords({ ageBand: '0-2', ageMonths: 18 })).toBe('18 meses')
  })
})

const VIEW = (people: FichaView['people'] = []): FichaView => ({
  householdId: 'h1', portrait: null,
  people: [{ key: 'casa', kind: 'household', label: 'La casa', ageBand: null, isViewer: false, canEdit: true }, ...people],
  facts: [], question: null, recent: [], learningPaused: false, readOnly: false,
})

function fakeApi(view: FichaView) {
  const calls: Array<{ method: string; path: string; body: unknown }> = []
  const api = (async (method: string, path: string, body?: any) => {
    calls.push({ method, path, body })
    if (method === 'GET' && path === FICHA_PATH) return view
    return { id: 'p-new', alias: body.alias, ageBand: body.ageBand, ageMonths: body.ageMonths ?? null }
  }) as any
  return { api, calls }
}
const ctx = (api: any, channel = 'text') => ({ userId: 'u-marta', db: null, channel, api }) as any

describe('save_household_person: «somos 2 adultos y un bebé de 10 meses» (PRO-1089)', () => {
  it('is on the web chat, the voice and WhatsApp, and counts as a change', () => {
    for (const mode of ['text', 'voice', 'whatsapp']) expect(toolsFor({ mode }).map((s) => s.name)).toContain('save_household_person')
  })

  it('adds «el bebé» with their months through «+ Persona», and says the menu applies the list', async () => {
    const { api, calls } = fakeApi(VIEW())
    const r = await saveHouseholdPersonSkill.handler({ alias: 'el bebé', age_band: '0-2', age_months: 10 }, ctx(api))
    expect(calls[1]).toEqual({ method: 'POST', path: `${FICHA_PATH}/persons`, body: { alias: 'el bebé', ageBand: '0-2', ageMonths: 10 } })
    expect(r.summary).toMatch(/^Apuntado en la casa: «el bebé», 10 meses \(menos de 1 año\)/)
    expect(r.summary).toMatch(/miel, soja, embutido/)
    expect(r.summary).toMatch(/check_menu_for_baby/)
    expect(toolMadeChange('save_household_person', r.summary, false)).toBe(true)
  })

  it('«Leo ya tiene 13 meses»: changes the one already there (by alias), and no list over 1 year', async () => {
    const { api, calls } = fakeApi(VIEW([{ key: 'p:p-leo', kind: 'person', label: 'El bebé', ageBand: '0-2', ageMonths: 12, isViewer: false, canEdit: true }]))
    const r = await saveHouseholdPersonSkill.handler({ alias: 'el bebé', age_band: '0-2', age_months: 13 }, ctx(api))
    expect(calls[1]).toEqual({ method: 'PATCH', path: `${FICHA_PATH}/persons/p-leo`, body: { alias: 'el bebé', ageBand: '0-2', ageMonths: 13 } })
    expect(r.summary).toMatch(/^Cambiado: «el bebé», 13 meses\./)
    expect(r.summary).not.toMatch(/check_menu_for_baby/)
  })

  it('without the months, asks for them; a minor never by name; months only for 0 to 2', async () => {
    const { api } = fakeApi(VIEW())
    expect((await saveHouseholdPersonSkill.handler({ alias: 'la bebé', age_band: '0-2' }, ctx(api))).summary).toMatch(/pregúntaselos/)
    const named = fakeApi(VIEW())
    expect((await saveHouseholdPersonSkill.handler({ alias: 'Leo', age_band: '0-2', age_months: 10 }, ctx(named.api))).summary).toMatch(/^No he apuntado a nadie: de un menor solo se guarda un apodo/)
    expect(named.calls).toEqual([])
    const wrong = fakeApi(VIEW())
    expect((await saveHouseholdPersonSkill.handler({ alias: 'el mayor', age_band: '6-12', age_months: 10 }, ctx(wrong.api))).summary).toMatch(/^No he apuntado a nadie: age_months va solo con age_band 0-2/)
    expect(wrong.calls).toEqual([])
  })
})
