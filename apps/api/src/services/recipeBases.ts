/**
 * Bases de batch cooking (PRO-373, specs/recipes.md).
 *
 * A base (sofrito, legumbre aliñada, verduras asadas…) is a catalogue recipe
 * tagged `base` (`isBaseRecipe`, @ona/shared), cooked one day for several
 * dishes of the week. `recipe_bases` links a dish to the bases it uses, with
 * how many servings of each per batch of the dish. The recipe page reads
 * «Usa: Sofrito (2 raciones)»; the shopping list adds the base's ingredients
 * once for every dish that uses it (`withBaseServings`, shoppingList.ts); the
 * menu never picks a base as a dish (`loadMatchableRecipes`).
 *
 * PRO-1341 (D-1033) «hazla o cómprala»: each link says how a household starts
 * («la hago» / «la compro», Cocina's `starts_with`), the base says what to buy
 * instead («Si no la haces», `base_bought`) or that it is «solo casera», and
 * the household's choice is one per base (`household_buy_prefs`,
 * `base:<id>`; `setBaseChoice`). The base's own ficha says which dishes use
 * it and what a batch makes (`loadBaseInfo`).
 */
import { and, eq, inArray } from 'drizzle-orm'
import {
  BASE_SERVING_AMOUNT,
  RETIRED_RECIPE_TAG,
  baseChoicePrefKey,
  canBuyBase,
  effectiveBaseChoice,
  isBaseChoice,
  type BaseChoice,
  type RecipeBaseInfo,
  type RecipeBaseUse,
} from '@ona/shared'
import { db as defaultDb } from '../db/connection.js'
import { householdBuyPrefs, ingredients, recipeBases, recipes } from '../db/schema.js'
import { canViewRecipe, isHiddenDraft } from './recipeVisibility.js'

type BaseBought = { ingredientId: string; label: string | null; unit: 'g' | 'ml' } | null

interface Viewer {
  userId?: string | null
  isAdmin?: boolean
  /** The reader's household: its choices («la compro») come with each base. */
  householdId?: string | null
}

/** Catalogue names of the products of «Si no la haces», by ingredient id. */
async function productNames(bought: BaseBought[], db: any): Promise<Map<string, string>> {
  const ids = [...new Set(bought.map((b) => b?.ingredientId).filter((id): id is string => !!id))]
  if (ids.length === 0) return new Map()
  const rows: Array<{ id: string; name: string }> = await db
    .select({ id: ingredients.id, name: ingredients.name })
    .from(ingredients)
    .where(inArray(ingredients.id, ids))
  return new Map(rows.map((r) => [r.id, r.name]))
}

/** The household's choices for these bases (`base:<id>` → 'make' | 'buy'). */
export async function loadHouseholdBaseChoices(householdId: string, baseIds: string[], db: any = defaultDb): Promise<Map<string, BaseChoice>> {
  if (baseIds.length === 0) return new Map()
  const rows: Array<{ ruleKey: string; choice: string }> = await db
    .select({ ruleKey: householdBuyPrefs.ruleKey, choice: householdBuyPrefs.choice })
    .from(householdBuyPrefs)
    .where(and(eq(householdBuyPrefs.householdId, householdId), inArray(householdBuyPrefs.ruleKey, baseIds.map(baseChoicePrefKey))))
  const out = new Map<string, BaseChoice>()
  for (const id of baseIds) {
    const choice = rows.find((r) => r.ruleKey === baseChoicePrefKey(id))?.choice
    if (isBaseChoice(choice)) out.set(id, choice)
  }
  return out
}

/**
 * The bases a recipe uses, as its page shows them — only those the reader may
 * open (a draft base only for an admin, a private one only for its household)
 * — each with «la hago» / «la compro» for the reader's household.
 */
export async function loadRecipeBaseUses(
  recipeId: string,
  viewer: Viewer,
  db: any = defaultDb,
): Promise<RecipeBaseUse[]> {
  const rows: Array<{
    id: string
    name: string
    authorId: string | null
    status: string | null
    servings: number
    startsWith?: string | null
    activeTime?: number | null
    prepTime?: number | null
    baseBought?: BaseBought
    baseHomeMadeOnly?: boolean | null
  }> = await db
    .select({
      id: recipes.id,
      name: recipes.name,
      authorId: recipes.authorId,
      status: recipes.status,
      servings: recipeBases.servingsUsed,
      startsWith: recipeBases.startsWith,
      activeTime: recipes.activeTime,
      prepTime: recipes.prepTime,
      baseBought: recipes.baseBought,
      baseHomeMadeOnly: recipes.baseHomeMadeOnly,
    })
    .from(recipeBases)
    .innerJoin(recipes, eq(recipeBases.baseRecipeId, recipes.id))
    .where(eq(recipeBases.recipeId, recipeId))
  const visible: typeof rows = []
  for (const r of rows) {
    if (isHiddenDraft(r, !!viewer.isAdmin)) continue
    if (!(await canViewRecipe(viewer.userId, r.authorId, db))) continue
    visible.push(r)
  }
  if (visible.length === 0) return []
  const names = await productNames(visible.map((r) => r.baseBought ?? null), db)
  const choices = viewer.householdId ? await loadHouseholdBaseChoices(viewer.householdId, visible.map((r) => r.id), db) : new Map<string, BaseChoice>()
  const out: RecipeBaseUse[] = visible.map((r) => {
    const productName = r.baseBought?.ingredientId ? names.get(r.baseBought.ingredientId) ?? null : null
    const base = { homeMadeOnly: !!r.baseHomeMadeOnly, hasProduct: !!productName }
    const household = choices.get(r.id) ?? null
    const unit = r.baseBought?.unit === 'ml' ? 'ml' : 'g'
    return {
      id: r.id,
      name: r.name,
      servings: r.servings,
      choice: effectiveBaseChoice({ household, startsWith: r.startsWith ?? null, base }),
      chosen: household != null && canBuyBase(base),
      canBuy: canBuyBase(base),
      homeMadeOnly: base.homeMadeOnly,
      makeMinutes: r.activeTime ?? r.prepTime ?? null,
      amount: Math.round(r.servings * BASE_SERVING_AMOUNT),
      unit,
      bought: productName && !base.homeMadeOnly ? { name: productName, label: r.baseBought?.label ?? null } : null,
    }
  })
  return out.sort((a, b) => a.name.localeCompare(b.name, 'es'))
}

/**
 * PRO-1341: what the ficha of a base shows — the published dishes the reader
 * may open that use it (by name), what one batch makes (servings × 100 g or
 * ml) and «Si no la haces».
 */
export async function loadBaseInfo(
  base: { id: string; servings: number; baseBought?: BaseBought; baseHomeMadeOnly?: boolean | null },
  viewer: Viewer,
  db: any = defaultDb,
): Promise<RecipeBaseInfo> {
  const rows: Array<{ id: string; name: string; authorId: string | null; status: string | null; internalTags: string[] | null }> = await db
    .select({ id: recipes.id, name: recipes.name, authorId: recipes.authorId, status: recipes.status, internalTags: recipes.internalTags })
    .from(recipeBases)
    .innerJoin(recipes, eq(recipeBases.recipeId, recipes.id))
    .where(eq(recipeBases.baseRecipeId, base.id))
  const usedBy: RecipeBaseInfo['usedBy'] = []
  for (const r of rows) {
    if (r.status !== 'published') continue
    if (r.authorId == null && (r.internalTags ?? []).includes(RETIRED_RECIPE_TAG)) continue
    if (!(await canViewRecipe(viewer.userId, r.authorId, db))) continue
    usedBy.push({ id: r.id, name: r.name })
  }
  usedBy.sort((a, b) => a.name.localeCompare(b.name, 'es'))
  const homeMadeOnly = !!base.baseHomeMadeOnly
  const names = homeMadeOnly ? new Map<string, string>() : await productNames([base.baseBought ?? null], db)
  const productName = base.baseBought?.ingredientId ? names.get(base.baseBought.ingredientId) ?? null : null
  const unit = base.baseBought?.unit === 'ml' ? 'ml' : 'g'
  return {
    usedBy,
    batchAmount: Math.round(base.servings * BASE_SERVING_AMOUNT),
    unit,
    batchServings: base.servings,
    homeMadeOnly,
    bought: productName ? { name: productName, label: base.baseBought?.label ?? null } : null,
  }
}

/** Saves the household's «la hago» / «la compro» for a base, for all its dishes. */
export async function setBaseChoice(householdId: string, baseRecipeId: string, choice: BaseChoice, db: any = defaultDb): Promise<void> {
  const ruleKey = baseChoicePrefKey(baseRecipeId)
  await db
    .insert(householdBuyPrefs)
    .values({ householdId, ruleKey, choice })
    .onConflictDoUpdate({ target: [householdBuyPrefs.householdId, householdBuyPrefs.ruleKey], set: { choice, updatedAt: new Date() } })
}
