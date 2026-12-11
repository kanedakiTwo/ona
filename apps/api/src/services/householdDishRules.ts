/**
 * PRO-1030 · Reglas del hogar para cada plato (E-13, Miguel 2026-10-24):
 * «que siempre podamos configurar el menú en función de lo que el usuario
 * dice y que no tengamos limitaciones». A household rule names a recipe, or
 * a dish by its base name («crema de verduras», «lentejas»), and says:
 *   - the meals it goes in (`meals`): they replace the catalogue's, to narrow
 *     them («el sándwich vegetal, solo de cena») or to widen them («un bocata
 *     a mediodía, cuando no hay tiempo»). What the catalogue says is only the
 *     default when the household says nothing;
 *   - how often, in days (`minDays`, `maxDays`: «entre dos lentejas, de 14 a
 *     21 días»), each week (`perWeek`: «una crema de verduras cada semana»)
 *     or each month (`perMonth`: «cocido al menos una vez al mes»);
 *   - the months it goes in (`months`, 1–12: «solo en invierno»); they
 *     replace the catalogue's seasons.
 *
 * Pure. The generator (`menuGenerator.ts`) places what the week needs before
 * the draw and never puts a dish where a rule forbids it; the planner
 * (`menuPlanner.ts`, PRO-255) reads them and its checker re-checks them with
 * `problems`. Below allergies, diet and vetoes (a dish that breaks one is
 * never a candidate, whatever the rule says), above Cocina's week rules
 * (`weekRules.ts`) and the draw's own sense rules (Miguel, 2026-12-11, A: when
 * a rule still doesn't fit, Mimo says so when showing the menu:
 * `dish_rule_short`).
 *
 * The weeks before come as `history` (one entry per dish cooked, leftovers
 * and tápers left out), so the frequencies carry over from week to week.
 *
 * Spec: specs/menus.md («Reglas del hogar para cada plato»).
 */
import type { DayMenu, Meal } from '@ona/shared'
import { isTaperDish } from '@ona/shared'
import { normalizeText } from './dietaryRestrictions.js'

export interface HouseholdDishRule {
  id: string
  /** A concrete recipe; null when the rule is about a dish by its base name. */
  recipeId?: string | null
  /** The dish as said («crema de verduras»); with `recipeId`, its name. */
  dish: string
  /** Meals it goes in, over the catalogue's. Null = the catalogue's. */
  meals?: Meal[] | null
  /** At least this many days between two. */
  minDays?: number | null
  /** At most this many days between two (and one in the first week with none before). */
  maxDays?: number | null
  /** At least this many each week (Monday to Sunday). */
  perWeek?: number | null
  /** At least this many each month it may go in. */
  perMonth?: number | null
  /** Months (1–12) it goes in, over the catalogue's seasons. Null = the catalogue's. */
  months?: number[] | null
}

/** A dish of an earlier week, by its date (YYYY-MM-DD). */
export interface PastDish {
  date: string
  recipeId: string
  name: string
}

/** Everything the rules need for one week: plain data, stored as it is (PRO-258). */
export interface DishRulesWeek {
  weekStart: string
  rules: HouseholdDishRule[]
  history: PastDish[]
}

/** A dish in the week, by its slot. */
export interface Placement {
  dayIndex: number
  meal: string
  recipeId: string
  name: string
}

export type DishRuleProblemKind = 'comida' | 'meses' | 'frecuencia' | 'falta'

export interface DishRuleProblem {
  ruleId: string
  kind: DishRuleProblemKind
  /** The slot, except for `falta` (the week lacks a dish). */
  dayIndex?: number
  meal?: string
}

/** What the week still needs of a rule: one dish, on one of `days`. */
export interface DishRuleNeed {
  rule: HouseholdDishRule
  days: number[]
}

type Named = { id: string; name: string }

// ─── Dates ──────────────────────────────────────────────────────

const DAY_MS = 86_400_000
const isoAt = (iso: string) => Date.parse(`${iso.slice(0, 10)}T12:00:00Z`)
/** The date of a day of the week (0 = Monday). */
export function dateOfDay(weekStart: string, dayIndex: number): string {
  return new Date(isoAt(weekStart) + dayIndex * DAY_MS).toISOString().slice(0, 10)
}
/** Days from the week's Monday to `iso` (negative before it). */
const offsetOf = (weekStart: string, iso: string) => Math.round((isoAt(iso) - isoAt(weekStart)) / DAY_MS)
const monthOfDay = (weekStart: string, dayIndex: number) => Number(dateOfDay(weekStart, dayIndex).slice(5, 7))
const monthKey = (weekStart: string, offset: number) => dateOfDay(weekStart, offset).slice(0, 7)

// ─── Matching ───────────────────────────────────────────────────

/** Words of a name, accents and a final «s» out («Lentejas» = «lenteja»). */
function words(s: string): string[] {
  return normalizeText(s).replace(/[^a-z0-9ñ ]+/g, ' ').split(' ').filter(Boolean).map((w) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w))
}

/** A recipe is of a rule when it is its recipe, or its name has the rule's dish, word by word in a row. */
export function ruleMatches(rule: HouseholdDishRule, recipe: Named): boolean {
  if (rule.recipeId) return rule.recipeId === recipe.id
  const want = words(rule.dish)
  if (!want.length) return false
  const have = words(recipe.name)
  for (let i = 0; i + want.length <= have.length; i++) if (want.every((w, k) => have[i + k] === w)) return true
  return false
}

/** The most specific first: a recipe, then the longest dish. */
const specificity = (r: HouseholdDishRule) => (r.recipeId ? 1000 : 0) + words(r.dish).length

// ─── The week ───────────────────────────────────────────────────

/** Dishes of a week that count (cooked that day: no leftovers, no tápers). */
export function placementsOf(days: readonly DayMenu[], nameOf: (id: string) => string | undefined = () => undefined): Placement[] {
  const out: Placement[] = []
  days.forEach((day, dayIndex) => {
    for (const [meal, slot] of Object.entries(day ?? {})) {
      for (const d of slot?.dishes ?? []) {
        if (d.kind !== 'recipe' || d.leftoverOf || d.variant === 'leftover' || isTaperDish(d)) continue
        out.push({ dayIndex, meal, recipeId: d.recipeId, name: d.recipeName ?? nameOf(d.recipeId) ?? '' })
      }
    }
  })
  return out
}

/** The week's dishes as history of the next ones (for tests and the 8-week runs). */
export function historyOf(weekStart: string, days: readonly DayMenu[], nameOf?: (id: string) => string | undefined): PastDish[] {
  return placementsOf(days, nameOf).map((p) => ({ date: dateOfDay(weekStart, p.dayIndex), recipeId: p.recipeId, name: p.name }))
}

export interface WeekDishRules {
  readonly data: DishRulesWeek
  readonly rules: readonly HouseholdDishRule[]
  /** The rules of a recipe, the most specific first. */
  rulesFor(recipe: Named): HouseholdDishRule[]
  /**
   * The pool with the household's meals and months over the catalogue's: a
   * copy of each recipe a rule changes (the rest as they are).
   */
  withOverrides<T extends Named & { meals: string[]; seasons: string[] }>(pool: readonly T[]): T[]
  /** Whether a recipe may go at that slot, with the week's other dishes. */
  allows(recipe: Named, dayIndex: number, meal: string, week: readonly Placement[]): boolean
  /** What the week still needs, with what it has. */
  needs(week: readonly Placement[]): DishRuleNeed[]
  /** Every rule the week breaks (the checker). */
  problems(week: readonly Placement[]): DishRuleProblem[]
}

/** Pure: the rules of one week, with the weeks before. */
export function weekDishRules(data: DishRulesWeek): WeekDishRules {
  const rules = [...data.rules].sort((a, b) => specificity(b) - specificity(a))
  const cache = new Map<string, HouseholdDishRule[]>()
  const rulesFor = (r: Named) => {
    const k = `${r.id}|${r.name}`
    let out = cache.get(k)
    if (!out) cache.set(k, (out = rules.filter((rule) => ruleMatches(rule, r))))
    return out
  }
  // Each rule's dishes before the week, as day offsets (negative).
  const past = new Map<string, number[]>()
  for (const rule of rules) {
    past.set(rule.id, data.history.filter((h) => ruleMatches(rule, { id: h.recipeId, name: h.name })).map((h) => offsetOf(data.weekStart, h.date)).filter((o) => o < 0))
  }
  const inWeek = (rule: HouseholdDishRule, week: readonly Placement[], skip?: { dayIndex: number; meal: string }) =>
    week.filter((p) => !(skip && p.dayIndex === skip.dayIndex && p.meal === skip.meal) && ruleMatches(rule, { id: p.recipeId, name: p.name })).map((p) => p.dayIndex)
  const monthOk = (rule: HouseholdDishRule, dayIndex: number) => !rule.months?.length || rule.months.includes(monthOfDay(data.weekStart, dayIndex))
  /** Too close to another one: the slot's day against every other dish of the rule. */
  const tooClose = (rule: HouseholdDishRule, dayIndex: number, others: number[]) =>
    !!rule.minDays && [...(past.get(rule.id) ?? []), ...others].some((o) => Math.abs(o - dayIndex) < rule.minDays!)
  // Meals and months: the most specific rule that says them.
  const mealsOf = (rs: HouseholdDishRule[]) => rs.find((r) => r.meals?.length)?.meals ?? null
  const monthsOf = (rs: HouseholdDishRule[]) => rs.find((r) => r.months?.length)?.months ?? null

  function slotProblems(recipe: Named, dayIndex: number, meal: string, week: readonly Placement[]): DishRuleProblem[] {
    const rs = rulesFor(recipe)
    if (!rs.length) return []
    const out: DishRuleProblem[] = []
    const meals = mealsOf(rs)
    const months = monthsOf(rs)
    const owner = (field: 'meals' | 'months') => rs.find((r) => r[field]?.length)!.id
    if (meals && !meals.includes(meal as Meal)) out.push({ ruleId: owner('meals'), kind: 'comida', dayIndex, meal })
    if (months && !months.includes(monthOfDay(data.weekStart, dayIndex))) out.push({ ruleId: owner('months'), kind: 'meses', dayIndex, meal })
    for (const rule of rs) {
      if (tooClose(rule, dayIndex, inWeek(rule, week, { dayIndex, meal }))) out.push({ ruleId: rule.id, kind: 'frecuencia', dayIndex, meal })
    }
    return out
  }

  function needsOf(rule: HouseholdDishRule, week: readonly Placement[]): DishRuleNeed[] {
    const here = inWeek(rule, week).sort((a, b) => a - b)
    const open = (ds: number[]) => ds.filter((d) => monthOk(rule, d) && !tooClose(rule, d, here))
    const out: DishRuleNeed[] = []
    const all7 = [0, 1, 2, 3, 4, 5, 6]
    if (rule.perWeek && here.length < rule.perWeek) {
      const days = open(all7)
      for (let i = here.length; i < rule.perWeek; i++) out.push({ rule, days })
    }
    if (rule.maxDays) {
      const before = past.get(rule.id) ?? []
      let prev: number | null = before.length ? Math.max(...before) : null
      let need: number[] | null = null
      if (prev == null && !here.length) need = all7.filter((d) => monthOk(rule, d))
      for (const d of here) {
        if (prev != null && d - prev > rule.maxDays) break
        prev = d
      }
      if (!need && prev != null) {
        const deadline = prev + rule.maxDays
        const next = here.find((d) => d > prev!)
        if (deadline <= 6 && (next == null || next > deadline)) {
          const from = Math.max(0, prev + (rule.minDays ?? 1))
          const to = Math.min(6, Math.max(deadline, from))
          need = all7.filter((d) => d >= from && d <= to)
        }
      }
      // Months it never goes in don't ask for it (a winter dish in summer).
      if (need && need.some((d) => monthOk(rule, d)) && !out.some((n) => n.rule === rule)) out.push({ rule, days: open(need) })
    }
    if (rule.perMonth) {
      // A month whose last day is in this week: what it lacks goes in its days of the week.
      const byMonth = new Map<string, number[]>()
      for (const d of all7) (byMonth.get(monthKey(data.weekStart, d)) ?? byMonth.set(monthKey(data.weekStart, d), []).get(monthKey(data.weekStart, d))!).push(d)
      for (const [month, days] of byMonth) {
        const lastDay = days[days.length - 1]
        if (monthKey(data.weekStart, lastDay + 1) === month) continue
        if (!days.some((d) => monthOk(rule, d))) continue
        const count = [...(past.get(rule.id) ?? []), ...here].filter((o) => monthKey(data.weekStart, o) === month).length
        for (let i = count; i < rule.perMonth; i++) out.push({ rule, days: open(days) })
      }
    }
    return out
  }

  return {
    data,
    rules,
    rulesFor,
    withOverrides(pool) {
      if (!rules.some((r) => r.meals?.length || r.months?.length)) return [...pool]
      return pool.map((r) => {
        const rs = rulesFor(r)
        const meals = mealsOf(rs)
        const months = monthsOf(rs)
        if (!meals && !months) return r
        const copy: any = { ...r }
        if (meals) {
          copy.meals = [...meals]
          const fit = (r as any).mealFit as Record<string, unknown> | undefined
          if (fit) copy.mealFit = Object.fromEntries(meals.map((m) => [m, fit[m] ?? 'perfect']))
        }
        // The months decide (`allows`): any season for the catalogue's filter.
        if (months) { copy.seasons = []; copy.seasonFit = undefined }
        return copy as typeof r
      })
    },
    allows(recipe, dayIndex, meal, week) {
      return slotProblems(recipe, dayIndex, meal, week).length === 0
    },
    needs(week) {
      return rules.flatMap((rule) => needsOf(rule, week))
    },
    problems(week) {
      const out: DishRuleProblem[] = []
      for (const p of week) out.push(...slotProblems({ id: p.recipeId, name: p.name }, p.dayIndex, p.meal, week))
      for (const n of rules.flatMap((rule) => needsOf(rule, week))) out.push({ ruleId: n.rule.id, kind: 'falta' })
      return out
    },
  }
}

// ─── Words ──────────────────────────────────────────────────────

const MEAL_ES: Record<string, string> = { breakfast: 'desayuno', lunch: 'comida', snack: 'merienda', dinner: 'cena' }
const MONTH_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

/** Pure: a rule in one line («Lentejas: entre dos, de 14 a 21 días»), for the planner and Mimo. */
export function describeDishRule(rule: HouseholdDishRule): string {
  const parts: string[] = []
  if (rule.meals?.length) parts.push(`solo en ${rule.meals.map((m) => MEAL_ES[m] ?? m).join(' o ')}`)
  if (rule.minDays && rule.maxDays) parts.push(`entre dos, de ${rule.minDays} a ${rule.maxDays} días`)
  else if (rule.minDays) parts.push(`entre dos, al menos ${rule.minDays} días`)
  else if (rule.maxDays) parts.push(`entre dos, como mucho ${rule.maxDays} días`)
  if (rule.perWeek) parts.push(`al menos ${rule.perWeek === 1 ? 'una vez' : `${rule.perWeek} veces`} cada semana`)
  if (rule.perMonth) parts.push(`al menos ${rule.perMonth === 1 ? 'una vez' : `${rule.perMonth} veces`} al mes`)
  if (rule.months?.length) parts.push(`solo en ${[...rule.months].sort((a, b) => a - b).map((m) => MONTH_ES[m - 1]).join(', ')}`)
  return `${rule.dish}: ${parts.join('; ') || 'sin condiciones'}`
}
