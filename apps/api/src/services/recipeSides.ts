/**
 * Acompañamientos enlazados al plato (PRO-1342, D-1033, specs/recipes.md).
 *
 * A side (arroz blanco, patatas panaderas…) is a catalogue recipe tagged
 * `acompañamiento` (`isSideRecipe`, @ona/shared), linked from a dish in
 * `recipe_bases` like a base (servings of the side per batch of the dish).
 * The ficha reads «Acompáñalo con: Patatas panaderas · 4 personas»
 * (`loadRecipeSideUses`); the shopping list buys it with the dish unless the
 * household chose «Sin acompañamiento» for that dish (`household_buy_prefs`,
 * `side:<dish id>` → `none`; `withoutSkippedSides`, shoppingList.ts).
 */
import { and, eq, inArray } from 'drizzle-orm'
import { SIDE_SKIP_CHOICE, isSideRecipe, sideSkipPrefKey, type RecipeSideUse } from '@ona/shared'
import { db as defaultDb } from '../db/connection.js'
import { householdBuyPrefs, recipeBases, recipes } from '../db/schema.js'
import { canViewRecipe, isHiddenDraft } from './recipeVisibility.js'

/**
 * The sides a dish links, as its page shows them — only those the reader may
 * open — with whether the reader's household took them off.
 */
export async function loadRecipeSideUses(
  recipeId: string,
  viewer: { userId?: string | null; isAdmin?: boolean; householdId?: string | null },
  db: any = defaultDb,
): Promise<RecipeSideUse[]> {
  const rows: Array<{
    id: string
    name: string
    authorId: string | null
    status: string | null
    tags: string[] | null
    internalTags: string[] | null
    prepTime: number | null
    cookTime: number | null
    activeTime: number | null
    totalTime: number | null
    servings: number
  }> = await db
    .select({
      id: recipes.id,
      name: recipes.name,
      authorId: recipes.authorId,
      status: recipes.status,
      tags: recipes.tags,
      internalTags: recipes.internalTags,
      prepTime: recipes.prepTime,
      cookTime: recipes.cookTime,
      activeTime: recipes.activeTime,
      totalTime: recipes.totalTime,
      servings: recipeBases.servingsUsed,
    })
    .from(recipeBases)
    .innerJoin(recipes, eq(recipeBases.baseRecipeId, recipes.id))
    .where(eq(recipeBases.recipeId, recipeId))
  const sides = rows.filter((r) => isSideRecipe(r))
  if (sides.length === 0) return []
  const skipped = viewer.householdId ? await skippedSideDishes(viewer.householdId, [recipeId], db) : new Set<string>()
  const out: RecipeSideUse[] = []
  for (const r of sides) {
    if (isHiddenDraft(r, !!viewer.isAdmin)) continue
    if (!(await canViewRecipe(viewer.userId, r.authorId, db))) continue
    out.push({
      id: r.id,
      name: r.name,
      servings: r.servings,
      prepTime: r.prepTime,
      cookTime: r.cookTime,
      activeTime: r.activeTime,
      totalTime: r.totalTime,
      skipped: skipped.has(recipeId),
    })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'es'))
}

/** The dishes (of `dishIds`) this household eats «Sin acompañamiento». */
export async function skippedSideDishes(householdId: string, dishIds: readonly string[], db: any = defaultDb): Promise<Set<string>> {
  if (dishIds.length === 0) return new Set()
  const rows: Array<{ ruleKey: string; choice: string }> = await db
    .select({ ruleKey: householdBuyPrefs.ruleKey, choice: householdBuyPrefs.choice })
    .from(householdBuyPrefs)
    .where(and(eq(householdBuyPrefs.householdId, householdId), inArray(householdBuyPrefs.ruleKey, dishIds.map(sideSkipPrefKey))))
  const off = new Set(rows.filter((r) => r.choice === SIDE_SKIP_CHOICE).map((r) => r.ruleKey))
  return new Set(dishIds.filter((id) => off.has(sideSkipPrefKey(id))))
}

/** «Sin acompañamiento» (`skip`) or back with it, for this household and dish. */
export async function setSideSkipped(householdId: string, dishId: string, skip: boolean, db: any = defaultDb): Promise<void> {
  const ruleKey = sideSkipPrefKey(dishId)
  if (!skip) {
    await db.delete(householdBuyPrefs).where(and(eq(householdBuyPrefs.householdId, householdId), eq(householdBuyPrefs.ruleKey, ruleKey)))
    return
  }
  await db
    .insert(householdBuyPrefs)
    .values({ householdId, ruleKey, choice: SIDE_SKIP_CHOICE })
    .onConflictDoUpdate({ target: [householdBuyPrefs.householdId, householdBuyPrefs.ruleKey], set: { choice: SIDE_SKIP_CHOICE, updatedAt: new Date() } })
}

/**
 * Pure: the links without the sides of the dishes eaten «Sin acompañamiento»
 * (a base of those dishes stays). Never mutates its input.
 */
export function withoutSkippedSides<T extends { recipeId: string; baseRecipeId: string }>(
  links: readonly T[],
  sideIds: ReadonlySet<string>,
  skippedDishIds: ReadonlySet<string>,
): T[] {
  return links.filter((l) => !(sideIds.has(l.baseRecipeId) && skippedDishIds.has(l.recipeId)))
}
