/**
 * «¿Se borran ingredientes en los platos de la casa?»: when a line of the
 * shopping list is taken off («No lo compro esta semana»), whether some
 * recipe of the household's repertoire («A menudo» / «A veces») asks for it
 * in the weeks the line covers. Sent as `fromRepertoire` on
 * `shopping_line_edited` (action `skip`) and counted in /admin/usage
 * (`repertoire.skippedLines`, specs/metrics.md).
 *
 * Best effort: the weeks' dishes as they are now (each week's newest menu,
 * the whole week, not only the days of the range); an ingredient that comes
 * only through a base or a side of the dish doesn't count.
 */
import { and, desc, inArray } from 'drizzle-orm'
import { addDaysIso, type DayMenu, type ShoppingItem } from '@ona/shared'
import { db as defaultDb } from '../db/connection.js'
import { menus, recipeIngredients } from '../db/schema.js'
import { resolveScope, scopeWhere } from './scopeResolver.js'
import { loadHouseholdRepertoireSets } from './tasteStore.js'

type Db = typeof defaultDb

/** Pure: the recipes of these weeks' dishes. */
export function menuRecipeIds(weeks: ReadonlyArray<ReadonlyArray<DayMenu | null | undefined>>): Set<string> {
  const out = new Set<string>()
  for (const days of weeks) for (const day of days) for (const slot of Object.values(day ?? {})) for (const d of slot?.dishes ?? []) if (d.kind === 'recipe') out.add(d.recipeId)
  return out
}

/** Pure: some repertoire recipe of the weeks asks for one of the line's ingredients. */
export function lineFromRepertoire(
  lineIngredientIds: readonly string[],
  weekRecipeIds: ReadonlySet<string>,
  repertoire: ReadonlySet<string>,
  rows: ReadonlyArray<{ recipeId: string; ingredientId: string }>,
): boolean {
  const ingredientIds = new Set(lineIngredientIds)
  return rows.some((r) => ingredientIds.has(r.ingredientId) && repertoire.has(r.recipeId) && weekRecipeIds.has(r.recipeId))
}

/** Pure: the Mondays a line covers — its `weeks`, else the list's range. */
export function lineWeeks(item: Pick<ShoppingItem, 'weeks'>, range: { from: string | null; to: string | null }): string[] {
  const own = Object.keys(item.weeks ?? {})
  if (own.length) return own
  if (!range.from || !range.to) return []
  const mondayOf = (iso: string) => {
    const dow = (new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7
    return addDaysIso(iso, -dow)
  }
  const out: string[] = []
  for (let w = mondayOf(range.from); w <= range.to && out.length < 6; w = addDaysIso(w, 7)) out.push(w)
  return out
}

/** Whether the line taken off comes from a repertoire dish; false on any error. */
export async function skippedLineFromRepertoire(
  userId: string,
  item: Pick<ShoppingItem, 'ingredientId' | 'mergedIngredientIds' | 'weeks'>,
  range: { from: string | null; to: string | null },
  db: Db = defaultDb,
): Promise<boolean> {
  try {
    const ingredientIds = [item.ingredientId, ...(item.mergedIngredientIds ?? [])].filter((id): id is string => !!id)
    const weeks = lineWeeks(item, range)
    if (!ingredientIds.length || !weeks.length) return false
    const sets = await loadHouseholdRepertoireSets(userId, db)
    if (sets.all.size === 0) return false
    const scope = await resolveScope(userId)
    const rows = await db
      .select({ weekStart: menus.weekStart, days: menus.days })
      .from(menus)
      .where(and(scopeWhere(menus.userId, menus.householdId, scope), inArray(menus.weekStart, weeks)))
      .orderBy(desc(menus.createdAt))
    const seen = new Set<string>()
    const weekDays: DayMenu[][] = []
    for (const r of rows) {
      const week = String(r.weekStart)
      if (seen.has(week)) continue
      seen.add(week)
      weekDays.push((r.days ?? []) as DayMenu[])
    }
    const weekRecipeIds = menuRecipeIds(weekDays)
    const candidates = [...weekRecipeIds].filter((id) => sets.all.has(id))
    if (!candidates.length) return false
    const uses = await db
      .select({ recipeId: recipeIngredients.recipeId, ingredientId: recipeIngredients.ingredientId })
      .from(recipeIngredients)
      .where(and(inArray(recipeIngredients.recipeId, candidates), inArray(recipeIngredients.ingredientId, ingredientIds)))
    return lineFromRepertoire(ingredientIds, weekRecipeIds, sets.all, uses)
  } catch {
    return false
  }
}
