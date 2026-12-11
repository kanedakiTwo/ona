/**
 * PRO-1030 · Reglas del hogar para cada plato. Miguel's 5 rules (E-13,
 * 2026-10-24), each with 8 weeks in a row of the generator (`buildRandomMenu`,
 * each week with the weeks before as history) and the checker (the rules'
 * `problems`, and the planner's `checkPlan`):
 *   1. the sándwich vegetal only at dinner, the mixto at dinner or breakfast,
 *      and a bocata at lunch for a household that allows it;
 *   2. the ceviche once every 14 days (±3);
 *   3. the cocido at least once each month from December to February, never
 *      from June to August;
 *   4. between two lentejas, 14 to 21 days;
 *   5. a crema de verduras every week.
 * And an allergy wins over a rule (Mimo is told: `dish_rule_short`).
 */
import { describe, expect, it } from 'vitest'
import type { DayMenu, DayTemplate, Meal, Season } from '@ona/shared'
import { buildRandomMenu } from '../services/menuGenerator.js'
import { checkPlan, dishRulesForPrompt, slotsToPlan, type CheckContext, type PlannerCandidate, type PlannerOutput, type PlannerRecipe } from '../services/menuPlanner.js'
import { dateOfDay, describeDishRule, historyOf, placementsOf, ruleMatches, weekDishRules, type DishRulesWeek, type HouseholdDishRule, type PastDish } from '../services/householdDishRules.js'
import { unmetRulesLine } from '../services/weekTypePlan.js'
import type { RecipeWithCourse } from '../services/matchableRecipes.js'

const ALL_SEASONS = ['spring', 'summer', 'autumn', 'winter']

function recipe(id: string, name: string, over: Partial<RecipeWithCourse> = {}): RecipeWithCourse {
  return {
    id,
    name,
    authorId: null,
    meals: ['lunch', 'dinner'],
    seasons: ALL_SEASONS,
    frequency: null,
    tags: [],
    allergens: [],
    course: null,
    dishTypes: [],
    ingredients: [{ ingredientId: `i-${id}`, ingredientName: 'cebolla', quantity: 100, unit: 'g', allergenTags: [] }],
    ...over,
  } as RecipeWithCourse
}

const filler = (n: number, prefix = 'Plato') => Array.from({ length: n }, (_, i) => recipe(`${prefix}-${i}`, `${prefix} ${i}`))

const LUNCH_DINNER: DayTemplate[] = Array.from({ length: 7 }, () => ({ lunch: true, dinner: true }))
const WITH_BREAKFAST: DayTemplate[] = Array.from({ length: 7 }, () => ({ breakfast: true, lunch: true, dinner: true }))

function seasonOf(iso: string): Season {
  const m = Number(iso.slice(5, 7))
  return m === 12 || m <= 2 ? 'winter' : m <= 5 ? 'spring' : m <= 8 ? 'summer' : 'autumn'
}

interface Week { weekStart: string; days: DayMenu[]; warnings: string[]; data: DishRulesWeek }

/** `weeks` weeks in a row from `start` (a Monday), each with the ones before as its history. */
function run(rules: HouseholdDishRule[], pool: RecipeWithCourse[], opts: { start?: string; weeks?: number; template?: DayTemplate[]; restrictions?: string[] } = {}): Week[] {
  const U = undefined
  let history: PastDish[] = []
  const out: Week[] = []
  for (let w = 0; w < (opts.weeks ?? 8); w++) {
    const weekStart = dateOfDay(opts.start ?? '2026-11-30', 7 * w)
    const data: DishRulesWeek = { weekStart, rules, history }
    const r = buildRandomMenu(opts.template ?? LUNCH_DINNER, pool, seasonOf(weekStart), opts.restrictions ?? [], new Set(), {},
      U, U, U, U, U, U, U, U, U, U, U, U, U, U, U, U, U, U, U, U, U, weekDishRules(data))
    out.push({ weekStart, days: r.days, warnings: r.warnings, data })
    history = [...history, ...historyOf(weekStart, r.days)]
  }
  return out
}

/** Every dish of the runs matching `match`, with its date and slot. */
function served(weeks: Week[], match: (name: string) => boolean) {
  return weeks.flatMap((w) => placementsOf(w.days).filter((p) => match(p.name)).map((p) => ({ date: dateOfDay(w.weekStart, p.dayIndex), meal: p.meal, name: p.name })))
}
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)
const gaps = (dates: string[]) => dates.slice(1).map((d, i) => daysBetween(dates[i], d))

/** The checker over each week of a run: no rule broken. */
function problemsOf(weeks: Week[]) {
  return weeks.flatMap((w) => weekDishRules(w.data).problems(placementsOf(w.days)).map((p) => ({ week: w.weekStart, ...p })))
}

// ─── The planner's checker over the same weeks ──────────────────

function plannerCtx(week: Week, pool: RecipeWithCourse[]): { ctx: CheckContext; ref: (id: string) => string } {
  const candidates: PlannerCandidate[] = pool.map((r, i) => ({ ref: `C${i + 1}`, recipe: r as unknown as PlannerRecipe, meals: ['lunch', 'dinner'] as Meal[], score: 0, daysSinceEaten: null, atHome: [], opinion: null }))
  const refOf = new Map(candidates.map((c) => [c.recipe.id, c.ref]))
  return {
    ref: (id) => refOf.get(id)!,
    ctx: {
      slots: slotsToPlan(week.days),
      candidates,
      recipesById: new Map(candidates.map((c) => [c.recipe.id, c.recipe])),
      restrictions: [],
      dislikes: [],
      dishRules: week.data,
      generatorDays: week.days,
    },
  }
}

/** The planner proposing the generator's own week: the checker lets it through. */
function generatorAsProposal(week: Week, ref: (id: string) => string): PlannerOutput {
  return {
    slots: slotsToPlan(week.days).map((s) => {
      const d = week.days[s.dayIndex][s.meal]!.dishes.find((x) => x.kind === 'recipe')!
      return { day: s.dayIndex, meal: s.meal, ref: ref((d as any).recipeId), why: 'igual', leftoverOfDay: -1, leftoverOfMeal: '' }
    }),
  }
}

/** The same, with one slot changed. */
function withSlot(p: PlannerOutput, day: number, meal: string, ref: string): PlannerOutput {
  return { slots: p.slots.map((s) => (s.day === day && s.meal === meal ? { ...s, ref } : s)) }
}

function firstSlotOf(week: Week, match: (name: string) => boolean) {
  for (const p of placementsOf(week.days)) if ((p.meal === 'lunch' || p.meal === 'dinner') && match(p.name)) return p
  return null
}

// ─── 1. Meals ───────────────────────────────────────────────────

describe('1 · el sándwich vegetal solo en cenas, el mixto en cenas o desayunos', () => {
  const VEGETAL = recipe('vegetal', 'Sándwich vegetal', { meals: ['breakfast', 'lunch', 'dinner'] })
  const MIXTO = recipe('mixto', 'Sándwich mixto', { meals: ['breakfast', 'lunch', 'dinner'] })
  const BREAKFASTS = Array.from({ length: 2 }, (_, i) => recipe(`des-${i}`, `Tostada ${i}`, { meals: ['breakfast'] }))
  const POOL = [VEGETAL, MIXTO, ...BREAKFASTS, ...filler(10)]
  const RULES: HouseholdDishRule[] = [
    { id: 'r-vegetal', dish: 'sándwich vegetal', meals: ['dinner'] },
    { id: 'r-mixto', dish: 'sándwich mixto', meals: ['dinner', 'breakfast'] },
  ]

  it('8 semanas: el generador los pone solo donde dice el hogar, y el comprobador no ve nada roto', () => {
    const weeks = run(RULES, POOL, { template: WITH_BREAKFAST })
    const vegetal = served(weeks, (n) => n === 'Sándwich vegetal')
    const mixto = served(weeks, (n) => n === 'Sándwich mixto')
    expect(vegetal.length).toBeGreaterThan(0)
    expect(mixto.length).toBeGreaterThan(0)
    expect(vegetal.every((s) => s.meal === 'dinner')).toBe(true)
    expect(mixto.every((s) => s.meal === 'dinner' || s.meal === 'breakfast')).toBe(true)
    expect(problemsOf(weeks)).toEqual([])
  })

  it('el comprobador para un sándwich vegetal a mediodía', () => {
    const week = run(RULES, POOL, { template: WITH_BREAKFAST, weeks: 1 })[0]
    const { ctx, ref } = plannerCtx(week, POOL)
    const same = generatorAsProposal(week, ref)
    expect(checkPlan(same, ctx).problems.regla_hogar ?? 0).toBe(0)
    const lunch = ctx.slots.find((s) => s.meal === 'lunch' && !placementsOf(week.days).some((p) => p.dayIndex === s.dayIndex && p.name === 'Sándwich vegetal'))!
    const broken = checkPlan(withSlot(same, lunch.dayIndex, 'lunch', ref('vegetal')), ctx)
    expect(broken.slots.find((s) => s.dayIndex === lunch.dayIndex && s.meal === 'lunch')!.problems).toContain('regla_hogar')
  })

  it('un hogar que permite el bocata a mediodía lo puede recibir a mediodía (el catálogo solo lo da de cena)', () => {
    const BOCATA = recipe('bocata', 'Bocadillo de tortilla', { meals: ['dinner'] })
    // Six other lunches for seven: the bocata is needed at lunch once it may go there.
    const lunches = Array.from({ length: 6 }, (_, i) => recipe(`com-${i}`, `Guiso ${i}`, { meals: ['lunch'] }))
    const dinners = Array.from({ length: 10 }, (_, i) => recipe(`cen-${i}`, `Cena ${i}`, { meals: ['dinner'] }))
    const pool = [BOCATA, ...lunches, ...dinners]
    const catalogue = served(run([], pool), (n) => n.startsWith('Bocadillo'))
    expect(catalogue.some((s) => s.meal === 'lunch')).toBe(false)
    const weeks = run([{ id: 'r-bocata', dish: 'bocadillo', meals: ['lunch', 'dinner'] }], pool)
    expect(served(weeks, (n) => n.startsWith('Bocadillo')).some((s) => s.meal === 'lunch')).toBe(true)
    expect(problemsOf(weeks)).toEqual([])
  })
})

// ─── 2. Every 14 days (±3) ──────────────────────────────────────

describe('2 · el ceviche, una vez cada 14 días (±3)', () => {
  const POOL = [recipe('ceviche', 'Ceviche de corvina'), ...filler(25)]
  const RULES: HouseholdDishRule[] = [{ id: 'r-ceviche', dish: 'ceviche', minDays: 11, maxDays: 17 }]

  it('8 semanas: entre dos ceviches pasan de 11 a 17 días, y el comprobador no ve nada roto', () => {
    const weeks = run(RULES, POOL)
    const dates = served(weeks, (n) => n.startsWith('Ceviche')).map((s) => s.date)
    expect(dates.length).toBeGreaterThanOrEqual(4)
    expect(daysBetween('2026-11-30', dates[0])).toBeLessThanOrEqual(6)
    for (const g of gaps(dates)) {
      expect(g).toBeGreaterThanOrEqual(11)
      expect(g).toBeLessThanOrEqual(17)
    }
    expect(problemsOf(weeks)).toEqual([])
  })

  it('el comprobador para un ceviche a los pocos días del anterior, y la semana que se queda sin el que tocaba', () => {
    const weeks = run(RULES, POOL, { weeks: 3 })
    // A week with a ceviche: another one in it is too soon.
    const week = weeks.find((w) => firstSlotOf(w, (n) => n.startsWith('Ceviche')))!
    const { ctx, ref } = plannerCtx(week, POOL)
    const same = generatorAsProposal(week, ref)
    expect(checkPlan(same, ctx).problems.regla_hogar ?? 0).toBe(0)
    const at = firstSlotOf(week, (n) => n.startsWith('Ceviche'))!
    const other = ctx.slots.find((s) => Math.abs(s.dayIndex - at.dayIndex) <= 2 && s.dayIndex !== at.dayIndex)!
    const twice = checkPlan(withSlot(same, other.dayIndex, other.meal, ref('ceviche')), ctx)
    expect(twice.problems.regla_hogar).toBeGreaterThan(0)
    // Taking out the ceviche the week needs, for another dish, doesn't pass either.
    const spare = POOL.find((r) => !r.name.startsWith('Ceviche') && !placementsOf(week.days).some((p) => p.recipeId === r.id))!
    const none = checkPlan(withSlot(same, at.dayIndex, at.meal, ref(spare.id)), ctx)
    const slot = none.slots.find((s) => s.dayIndex === at.dayIndex && s.meal === at.meal)!
    if (weekDishRules(week.data).needs(placementsOf(week.days).filter((p) => !p.name.startsWith('Ceviche'))).length) expect(slot.problems).toContain('regla_hogar')
  })
})

// ─── 3. Months ──────────────────────────────────────────────────

describe('3 · el cocido, al menos una vez cada mes de diciembre a febrero y nunca de junio a agosto', () => {
  // The catalogue says «all year»: the household's months decide.
  const POOL = [recipe('cocido', 'Cocido madrileño'), ...filler(25)]
  const RULES: HouseholdDishRule[] = [{ id: 'r-cocido', dish: 'cocido', months: [12, 1, 2], perMonth: 1 }]

  it('13 semanas de diciembre a febrero: al menos uno cada mes, ninguno fuera; el comprobador no ve nada roto', () => {
    const weeks = run(RULES, POOL, { start: '2026-11-30', weeks: 13 })
    const dates = served(weeks, (n) => n.startsWith('Cocido')).map((s) => s.date)
    for (const month of ['2026-12', '2027-01', '2027-02']) expect(dates.some((d) => d.startsWith(month))).toBe(true)
    expect(dates.every((d) => ['12', '01', '02'].includes(d.slice(5, 7)))).toBe(true)
    expect(problemsOf(weeks)).toEqual([])
  })

  it('8 semanas de junio a agosto: nunca, aunque el catálogo lo dé todo el año', () => {
    const weeks = run(RULES, POOL, { start: '2027-06-07' })
    expect(served(weeks, (n) => n.startsWith('Cocido'))).toEqual([])
    expect(problemsOf(weeks)).toEqual([])
  })

  it('el comprobador para un cocido en julio y el mes de enero que se queda sin el suyo', () => {
    const summer = run(RULES, POOL, { start: '2027-07-05', weeks: 1 })[0]
    const { ctx, ref } = plannerCtx(summer, POOL)
    const same = generatorAsProposal(summer, ref)
    const broken = checkPlan(withSlot(same, 2, 'lunch', ref('cocido')), ctx)
    expect(broken.slots.find((s) => s.dayIndex === 2 && s.meal === 'lunch')!.problems).toContain('regla_hogar')
    // The last week of January with no cocido in the month: the checker sees it missing.
    const data: DishRulesWeek = { weekStart: '2027-01-25', rules: RULES, history: [] }
    expect(weekDishRules(data).problems([]).map((p) => p.kind)).toEqual(['falta'])
  })
})

// ─── 4. Between 14 and 21 days ──────────────────────────────────

describe('4 · entre dos lentejas pasan de 14 a 21 días', () => {
  const POOL = [recipe('len1', 'Lentejas estofadas'), recipe('len2', 'Lentejas con verduras'), ...filler(25)]
  const RULES: HouseholdDishRule[] = [{ id: 'r-lentejas', dish: 'lentejas', minDays: 14, maxDays: 21 }]

  it('8 semanas: dos recetas de lentejas, y entre dos platos de lentejas siempre de 14 a 21 días', () => {
    const weeks = run(RULES, POOL)
    const dates = served(weeks, (n) => n.startsWith('Lentejas')).map((s) => s.date)
    expect(dates.length).toBeGreaterThanOrEqual(3)
    for (const g of gaps(dates)) {
      expect(g).toBeGreaterThanOrEqual(14)
      expect(g).toBeLessThanOrEqual(21)
    }
    expect(problemsOf(weeks)).toEqual([])
  })

  it('el comprobador para unas lentejas una semana después de las anteriores', () => {
    const history: PastDish[] = [{ date: '2026-12-02', recipeId: 'len1', name: 'Lentejas estofadas' }]
    const data: DishRulesWeek = { weekStart: '2026-12-07', rules: RULES, history }
    const rules = weekDishRules(data)
    expect(rules.allows({ id: 'len2', name: 'Lentejas con verduras' }, 2, 'lunch', [])).toBe(false)
    expect(rules.problems([{ dayIndex: 2, meal: 'lunch', recipeId: 'len2', name: 'Lentejas con verduras' }]).map((p) => p.kind)).toEqual(['frecuencia'])
    // Three weeks later with none: the week needs them by Wednesday (day 21).
    const late = weekDishRules({ weekStart: '2026-12-21', rules: RULES, history })
    expect(late.needs([]).map((n) => n.days)).toEqual([[0, 1, 2]])
  })
})

// ─── 5. Every week ──────────────────────────────────────────────

describe('5 · al menos una crema de verduras cada semana', () => {
  const CREMAS = [recipe('crema1', 'Crema de verduras'), recipe('crema2', 'Crema de verduras de invierno')]
  const POOL = [...CREMAS, ...filler(40)]
  const RULES: HouseholdDishRule[] = [{ id: 'r-crema', dish: 'crema de verduras', perWeek: 1 }]

  it('8 semanas: cada semana lleva su crema de verduras, y el comprobador no ve nada roto', () => {
    const weeks = run(RULES, POOL)
    for (const w of weeks) expect(placementsOf(w.days).some((p) => p.name.startsWith('Crema de verduras'))).toBe(true)
    expect(problemsOf(weeks)).toEqual([])
  })

  it('el comprobador para la propuesta que quita la crema de la semana', () => {
    const week = run(RULES, POOL, { weeks: 1 })[0]
    const { ctx, ref } = plannerCtx(week, POOL)
    const same = generatorAsProposal(week, ref)
    expect(checkPlan(same, ctx).problems.regla_hogar ?? 0).toBe(0)
    const cremas = placementsOf(week.days).filter((p) => p.name.startsWith('Crema de verduras'))
    let out = same
    // Every crema out, each for a dish not yet in the week.
    const free = POOL.filter((r) => !placementsOf(week.days).some((p) => p.recipeId === r.id) && !r.name.startsWith('Crema'))
    cremas.forEach((c, i) => { out = withSlot(out, c.dayIndex, c.meal, ref(free[i].id)) })
    expect(checkPlan(out, ctx).problems.regla_hogar).toBeGreaterThan(0)
  })
})

// ─── An allergy wins ────────────────────────────────────────────

describe('una alergia gana a una regla', () => {
  it('sin lactosa en casa y todas las cremas con nata: ninguna crema, y Mimo lo dice', () => {
    const cremas = [1, 2].map((i) => recipe(`crema${i}`, `Crema de verduras ${i}`, {
      allergens: ['lactosa'],
      ingredients: [{ ingredientId: 'nata', ingredientName: 'nata', quantity: 100, unit: 'ml', allergenTags: ['lactosa'] }] as any,
    }))
    const weeks = run([{ id: 'r-crema', dish: 'crema de verduras', perWeek: 1 }], [...cremas, ...filler(30)], { restrictions: ['sin lactosa'] })
    expect(served(weeks, (n) => n.startsWith('Crema'))).toEqual([])
    for (const w of weeks) expect(w.warnings).toContain('dish_rule_short:crema de verduras')
    expect(unmetRulesLine(weeks[0].warnings)).toContain('«crema de verduras»')
  })
})

// ─── Pieces ─────────────────────────────────────────────────────

describe('las piezas', () => {
  it('empareja por nombre base, sin tildes ni plurales; una regla de receta, solo esa', () => {
    const rule: HouseholdDishRule = { id: 'x', dish: 'Crema de verdura' }
    expect(ruleMatches(rule, { id: 'a', name: 'Crema de verduras de temporada' })).toBe(true)
    expect(ruleMatches(rule, { id: 'b', name: 'Crema de calabaza' })).toBe(false)
    expect(ruleMatches({ id: 'y', dish: 'sandwich mixto' }, { id: 'c', name: 'Sándwich mixto' })).toBe(true)
    expect(ruleMatches({ id: 'z', dish: 'Lentejas', recipeId: 'len1' }, { id: 'len2', name: 'Lentejas guisadas' })).toBe(false)
  })

  it('las comidas y los meses del hogar sustituyen a los del catálogo', () => {
    const rules = weekDishRules({ weekStart: '2027-01-04', rules: [{ id: 'b', dish: 'bocadillo', meals: ['lunch'], months: [1] }], history: [] })
    const [b, other] = rules.withOverrides([recipe('b', 'Bocadillo de calamares', { meals: ['dinner'], seasons: ['summer'] }), recipe('o', 'Otro')])
    expect(b.meals).toEqual(['lunch'])
    expect(b.seasons).toEqual([])
    expect(other.meals).toEqual(['lunch', 'dinner'])
  })

  it('el planificador lee las reglas y lo que pide la semana', () => {
    const data: DishRulesWeek = { weekStart: '2026-11-30', rules: [{ id: 'c', dish: 'crema de verduras', perWeek: 1 }, { id: 'l', dish: 'lentejas', minDays: 14, maxDays: 21 }], history: [] }
    const p = dishRulesForPrompt(data)!
    expect(p.rules).toEqual(['crema de verduras: al menos una vez cada semana', 'lentejas: entre dos, de 14 a 21 días'])
    expect(p.needs).toHaveLength(2)
    expect(describeDishRule({ id: 's', dish: 'sándwich mixto', meals: ['dinner', 'breakfast'] })).toBe('sándwich mixto: solo en cena o desayuno')
  })
})
