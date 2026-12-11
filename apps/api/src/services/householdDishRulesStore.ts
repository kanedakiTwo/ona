/**
 * PRO-1030 · The household's rules for each dish (`household_dish_rules`)
 * and the dishes of its weeks before, as `householdDishRules.ts` reads them.
 * Spec: specs/menus.md («Reglas del hogar para cada plato»).
 */
import { and, asc, desc, eq, gte, inArray, lt } from 'drizzle-orm'
import { addDaysIso, type DayMenu, type Meal } from '@ona/shared'
import { householdDishRules, menus, recipes } from '../db/schema.js'
import { resolveScope, scopeWhere } from './scopeResolver.js'
import { historyOf, type DishRulesWeek, type HouseholdDishRule, type PastDish } from './householdDishRules.js'

/** The household's rules in force (paused ones left out), oldest first. */
export async function loadHouseholdDishRules(householdId: string, db: any): Promise<HouseholdDishRule[]> {
  const rows = await db
    .select()
    .from(householdDishRules)
    .where(and(eq(householdDishRules.householdId, householdId), eq(householdDishRules.paused, false)))
    .orderBy(asc(householdDishRules.createdAt))
  return rows.map((r: typeof householdDishRules.$inferSelect): HouseholdDishRule => ({
    id: r.id,
    recipeId: r.recipeId,
    dish: r.dish,
    meals: (r.meals as Meal[] | null) ?? null,
    minDays: r.minDays,
    maxDays: r.maxDays,
    perWeek: r.perWeek,
    perMonth: r.perMonth,
    months: r.months ?? null,
  }))
}

/** How far back the rules look: a month always (`perMonth`), more for a long gap. */
export function historyDays(rules: readonly HouseholdDishRule[]): number {
  const longest = Math.max(0, ...rules.map((r) => Math.max(r.minDays ?? 0, r.maxDays ?? 0)))
  return Math.min(140, Math.max(35, longest + 7))
}

/** The dishes of the household's weeks before `weekStart` (the last menu of each week). */
export async function loadDishHistory(userId: string, weekStart: string, days: number, db: any): Promise<PastDish[]> {
  const scope = await resolveScope(userId)
  const rows = await db
    .select({ weekStart: menus.weekStart, days: menus.days, createdAt: menus.createdAt })
    .from(menus)
    .where(and(scopeWhere(menus.userId, menus.householdId, scope), gte(menus.weekStart, addDaysIso(weekStart.slice(0, 10), -days)), lt(menus.weekStart, weekStart.slice(0, 10))))
    .orderBy(desc(menus.createdAt))
  const latest = new Map<string, DayMenu[]>()
  for (const r of rows) if (!latest.has(String(r.weekStart))) latest.set(String(r.weekStart), (r.days ?? []) as DayMenu[])
  // Names the dish doesn't carry, from the recipe.
  const missing = new Set<string>()
  for (const ds of latest.values()) for (const day of ds) for (const slot of Object.values(day ?? {})) for (const d of slot?.dishes ?? []) if (d.kind === 'recipe' && !d.recipeName) missing.add(d.recipeId)
  const names = new Map<string, string>()
  if (missing.size) {
    const found = await db.select({ id: recipes.id, name: recipes.name }).from(recipes).where(inArray(recipes.id, [...missing]))
    for (const f of found) names.set(f.id, f.name)
  }
  return [...latest.entries()].flatMap(([ws, ds]) => historyOf(ws, ds, (id) => names.get(id)))
}

/** Everything the rules need for the week, or null when the household has none. */
export async function loadDishRulesWeek(householdId: string | null, userId: string, weekStart: string, db: any): Promise<DishRulesWeek | null> {
  if (!householdId) return null
  const rules = await loadHouseholdDishRules(householdId, db)
  if (!rules.length) return null
  return { weekStart: weekStart.slice(0, 10), rules, history: await loadDishHistory(userId, weekStart, historyDays(rules), db) }
}
