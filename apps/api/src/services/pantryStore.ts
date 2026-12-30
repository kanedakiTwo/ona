/**
 * pantry_items business logic (PR 11).
 *
 *   - CRUD over the household's pantry register.
 *   - `decrementForRecipe(householdId, recipeId, scaleFactor)` — called
 *     from `POST /cook-logs` to auto-deduct ingredients the household
 *     just used.
 *
 * Scope: household-shared (one truth per household). Any member can edit.
 *
 * Units (PRO-1550): the recipe's amount is converted to the pantry row's
 * unit (kg / l, and g ↔ ml ↔ u ↔ spoons through `density` / `unitWeight`);
 * what doesn't convert is a silent no-op so the cook-log flow never fails,
 * listed in the result's `skipped[]`.
 */

import { and, eq, sql } from 'drizzle-orm'
import { db as defaultDb } from '../db/connection.js'
import { pantryItems, recipeIngredients, recipes, ingredients, menus, users } from '../db/schema.js'
import { getPrimaryHouseholdId } from './scopeResolver.js'
import { convert as convertUnits } from './shoppingList.js'
import { sameName } from './shoppingPantry.js'
import type { BuyableUnit, DayMenu, PantryLocation } from '@ona/shared'
import { batchServingsOf, isPantryLocation, isTaperDish } from '@ona/shared'

type Db = typeof defaultDb

// ─── pure helpers (unit-tested) ──────────────────────────────────────────

export interface PantrySnapshot {
  quantity: number
  unit: string
}

export interface DeductInput {
  quantity: number
  unit: string
}

export interface DeductResult {
  changed: boolean
  newQuantity: number
  /** Null on success; reason string when no-op. */
  reason: string | null
}

/** Round to 3 decimals to dodge 0.999… artifacts from JS arithmetic. */
function round3(n: number): number {
  return Math.round(n * 1000) / 1000
}

/**
 * Pure reducer — subtract `deduct.quantity` from `current.quantity` when
 * units match. No-ops silently (no throw) when:
 *   - units don't match (cross-unit conversion deferred)
 *   - deduct quantity ≤ 0
 *   - current quantity is already 0
 * Result is clamped at 0 on the low end.
 */
export function applyPantryDeduct(
  current: PantrySnapshot,
  deduct: DeductInput,
): DeductResult {
  if (deduct.quantity <= 0) {
    return { changed: false, newQuantity: current.quantity, reason: 'deduct quantity must be positive' }
  }
  if (current.quantity <= 0) {
    return { changed: false, newQuantity: current.quantity, reason: 'pantry empty' }
  }
  if (current.unit !== deduct.unit) {
    return {
      changed: false,
      newQuantity: current.quantity,
      reason: `unidad ${deduct.unit} no coincide con la despensa (${current.unit})`,
    }
  }
  const next = Math.max(0, current.quantity - deduct.quantity)
  return { changed: true, newQuantity: round3(next), reason: null }
}

// ─── DB-backed CRUD ──────────────────────────────────────────────────────

export interface PantryRow {
  id: string
  householdId: string
  ingredientId: string | null
  name: string
  quantity: number
  unit: BuyableUnit
  expiresAt: string | null
  /** PRO-228: nevera | congelador | despensa. */
  location: PantryLocation
  /** PRO-228: when it went into that place (created_at for older rows). */
  storedAt: string
  lastUpdatedAt: string
  createdAt: string
}

function toRow(r: typeof pantryItems.$inferSelect): PantryRow {
  return {
    id: r.id,
    householdId: r.householdId,
    ingredientId: r.ingredientId ?? null,
    name: r.name,
    quantity: r.quantity,
    unit: r.unit as BuyableUnit,
    expiresAt: r.expiresAt ?? null,
    location: isPantryLocation(r.location) ? r.location : 'despensa',
    storedAt: (r.storedAt ?? r.createdAt).toISOString(),
    lastUpdatedAt: r.lastUpdatedAt.toISOString(),
    createdAt: r.createdAt.toISOString(),
  }
}

export class NoHouseholdError extends Error {
  constructor() {
    super('Tu cuenta aún no tiene un hogar asignado.')
    this.name = 'NoHouseholdError'
  }
}

export async function listPantryForUser(
  userId: string,
  db: Db = defaultDb,
  opts: { location?: PantryLocation } = {},
): Promise<PantryRow[]> {
  const householdId = await getPrimaryHouseholdId(userId, db)
  if (!householdId) return []
  const rows = await db
    .select()
    .from(pantryItems)
    .where(
      opts.location
        ? and(eq(pantryItems.householdId, householdId), eq(pantryItems.location, opts.location))
        : eq(pantryItems.householdId, householdId),
    )
    .orderBy(pantryItems.name)
  return rows.map(toRow)
}

export interface AddPantryInput {
  name: string
  quantity?: number
  unit?: BuyableUnit
  ingredientId?: string | null
  expiresAt?: string | null
  /** PRO-228: default «despensa». */
  location?: PantryLocation
}

export async function addPantryForUser(
  userId: string,
  input: AddPantryInput,
  db: Db = defaultDb,
): Promise<PantryRow> {
  const householdId = await getPrimaryHouseholdId(userId, db)
  if (!householdId) throw new NoHouseholdError()
  // When an ingredient_id is provided, manually merge against any existing
  // row for (household, ingredient_id). We can't use Postgres's native
  // `ON CONFLICT … DO UPDATE` here because our uniqueness is a partial
  // index (`WHERE ingredient_id IS NOT NULL`) and `onConflictDoUpdate`
  // requires a full unique constraint. Two round-trips, bulletproof.
  if (input.ingredientId) {
    const [existing] = await db
      .select()
      .from(pantryItems)
      .where(
        and(
          eq(pantryItems.householdId, householdId),
          eq(pantryItems.ingredientId, input.ingredientId),
        ),
      )
      .limit(1)
    if (existing) {
      // One row per catalogue ingredient: saying where it is now moves it
      // (and its date restarts there).
      const moved = input.location !== undefined && input.location !== existing.location
      const [updated] = await db
        .update(pantryItems)
        .set({
          quantity: existing.quantity + (input.quantity ?? 1),
          unit: input.unit ?? existing.unit,
          expiresAt: input.expiresAt ?? existing.expiresAt,
          ...(moved ? { location: input.location, storedAt: new Date() } : {}),
          lastUpdatedAt: new Date(),
        })
        .where(eq(pantryItems.id, existing.id))
        .returning()
      return toRow(updated)
    }
    const [inserted] = await db
      .insert(pantryItems)
      .values({
        householdId,
        ingredientId: input.ingredientId,
        name: input.name.trim(),
        quantity: input.quantity ?? 1,
        unit: input.unit ?? 'u',
        expiresAt: input.expiresAt ?? null,
        location: input.location ?? 'despensa',
        storedAt: new Date(),
      })
      .returning()
    return toRow(inserted)
  }
  const [inserted] = await db
    .insert(pantryItems)
    .values({
      householdId,
      ingredientId: null,
      name: input.name.trim(),
      quantity: input.quantity ?? 1,
      unit: input.unit ?? 'u',
      expiresAt: input.expiresAt ?? null,
      location: input.location ?? 'despensa',
      storedAt: new Date(),
    })
    .returning()
  return toRow(inserted)
}

export interface PatchPantryInput {
  quantity?: number
  unit?: BuyableUnit
  expiresAt?: string | null
  name?: string
  /** PRO-228: moving it restarts its date (`storedAt`) unless one is given. */
  location?: PantryLocation
  storedAt?: string
}

export async function patchPantryForUser(
  userId: string,
  pantryId: string,
  patch: PatchPantryInput,
  db: Db = defaultDb,
): Promise<PantryRow | null> {
  const householdId = await getPrimaryHouseholdId(userId, db)
  if (!householdId) return null
  const update: Partial<typeof pantryItems.$inferInsert> = { lastUpdatedAt: new Date() }
  if (patch.quantity !== undefined) update.quantity = patch.quantity
  if (patch.unit !== undefined) update.unit = patch.unit
  if (patch.expiresAt !== undefined) update.expiresAt = patch.expiresAt
  if (patch.name !== undefined) update.name = patch.name.trim()
  if (patch.location !== undefined) {
    update.location = patch.location
    // Only a real move restarts the date; «Congelador» again on a row that's
    // already there keeps when it went in.
    update.storedAt = patch.storedAt
      ? new Date(patch.storedAt)
      : (sql`CASE WHEN ${pantryItems.location} = ${patch.location} THEN ${pantryItems.storedAt} ELSE now() END` as any)
  } else if (patch.storedAt !== undefined) {
    update.storedAt = new Date(patch.storedAt)
  }
  const [updated] = await db
    .update(pantryItems)
    .set(update)
    .where(and(eq(pantryItems.id, pantryId), eq(pantryItems.householdId, householdId)))
    .returning()
  return updated ? toRow(updated) : null
}

export async function deletePantryForUser(
  userId: string,
  pantryId: string,
  db: Db = defaultDb,
): Promise<boolean> {
  const householdId = await getPrimaryHouseholdId(userId, db)
  if (!householdId) return false
  const result = await db
    .delete(pantryItems)
    .where(and(eq(pantryItems.id, pantryId), eq(pantryItems.householdId, householdId)))
    .returning({ id: pantryItems.id })
  return result.length > 0
}

// ─── auto-decrement on cook log ──────────────────────────────────────────

export interface DecrementSummary {
  /** Pantry row ids that were updated. */
  updatedRowIds: string[]
  /** Recipe ingredient names that couldn't be deducted (no pantry row or unit mismatch). */
  skipped: Array<{ ingredientName: string; reason: string }>
}

/** One ingredient line of the cooked recipe, with what converts its unit. */
export interface CookedIngredient {
  ingredientId: string
  ingredientName: string
  quantity: number
  unit: string
  density?: number | null
  unitWeight?: number | null
}

/** A pantry row as the cook-time deduction sees it. */
export interface PantryStock {
  id: string
  ingredientId: string | null
  name: string
  quantity: number
  unit: string
}

/** «Tomate triturado (bote 800 g)» → «Tomate triturado»: the name without what Mimo kept in brackets. */
const bareName = (name: string) => name.replace(/\s*\([^)]*\)\s*$/, '').trim()

/**
 * The pantry row an ingredient of the recipe comes out of (PRO-1550): the row
 * of that catalogue ingredient, else a row written by hand with its name
 * («Huevos» for «Huevo»; what Mimo writes down has no catalogue link).
 */
export function pantryRowForIngredient<T extends PantryStock>(ing: Pick<CookedIngredient, 'ingredientId' | 'ingredientName'>, rows: T[]): T | undefined {
  return (
    rows.find((r) => r.ingredientId === ing.ingredientId) ??
    rows.find((r) => r.ingredientId == null && sameName(bareName(r.name), ing.ingredientName))
  )
}

/**
 * `quantity` of `unit` (the recipe's) in the pantry row's unit, or null when
 * it doesn't compare. «kg» and «l» rows count in g / ml; g ↔ ml ↔ u ↔ spoons
 * go through the ingredient's density and unit weight, like the list does.
 */
export function amountInPantryUnit(quantity: number, unit: string, pantryUnit: string, ing: Pick<CookedIngredient, 'density' | 'unitWeight'> = {}): number | null {
  const to = pantryUnit === 'kg' ? 'g' : pantryUnit === 'l' ? 'ml' : pantryUnit
  const buyable = new Set(['g', 'ml', 'u', 'cda', 'cdita'])
  if (!buyable.has(unit) || !buyable.has(to)) return null
  const q = convertUnits(quantity, unit as BuyableUnit, to as BuyableUnit, ing.density, ing.unitWeight)
  if (q == null) return null
  return pantryUnit === 'kg' || pantryUnit === 'l' ? q / 1000 : q
}

/**
 * Pure (PRO-1550): what cooking `ings` × `scaleFactor` leaves in each pantry
 * row. Only the rows of the recipe's ingredients change, each by the recipe's
 * amount in its own unit (2200 g of tomate triturado and 500 g in the recipe
 * → 1700 g); an ingredient listed twice (two sections) takes both amounts.
 * Before, only rows linked to the catalogue in the recipe's exact unit were
 * touched, so huevos, ajo or aceite written by hand stayed as they were.
 */
export function planPantryDeduct(
  ings: CookedIngredient[],
  rows: PantryStock[],
  scaleFactor: number,
): { next: Map<string, number>; skipped: DecrementSummary['skipped'] } {
  const next = new Map<string, number>()
  const skipped: DecrementSummary['skipped'] = []
  if (!(scaleFactor > 0)) return { next, skipped }
  for (const ing of ings) {
    const row = pantryRowForIngredient(ing, rows)
    if (!row) {
      skipped.push({ ingredientName: ing.ingredientName, reason: 'not in pantry' })
      continue
    }
    const current = next.get(row.id) ?? row.quantity
    const deduct = amountInPantryUnit(ing.quantity * scaleFactor, ing.unit, row.unit, ing)
    if (deduct == null) {
      skipped.push({ ingredientName: ing.ingredientName, reason: `unidad ${ing.unit} no coincide con la despensa (${row.unit})` })
      continue
    }
    const result = applyPantryDeduct({ quantity: current, unit: row.unit }, { quantity: deduct, unit: row.unit })
    if (!result.changed) {
      skipped.push({ ingredientName: ing.ingredientName, reason: result.reason ?? 'no-op' })
      continue
    }
    next.set(row.id, result.newQuantity)
  }
  return { next, skipped }
}

/**
 * Walk every ingredient on `recipeId`, scaled by `scaleFactor` (servings the
 * household actually cooked / recipe.servings), and deduct from its pantry
 * row (`planPantryDeduct`). Each call deducts once, so the caller —
 * `POST /cook-logs` — should invoke this exactly once per insert.
 */
export async function decrementPantryForRecipe(
  householdId: string,
  recipeId: string,
  scaleFactor: number,
  db: Db = defaultDb,
): Promise<DecrementSummary> {
  if (scaleFactor <= 0) return { updatedRowIds: [], skipped: [] }

  const ings = await db
    .select({
      ingredientId: recipeIngredients.ingredientId,
      ingredientName: ingredients.name,
      quantity: recipeIngredients.quantity,
      unit: recipeIngredients.unit,
      density: ingredients.density,
      unitWeight: ingredients.unitWeight,
    })
    .from(recipeIngredients)
    .innerJoin(ingredients, eq(ingredients.id, recipeIngredients.ingredientId))
    .where(eq(recipeIngredients.recipeId, recipeId))

  if (ings.length === 0) return { updatedRowIds: [], skipped: [] }

  const pantryRows = await db
    .select({
      id: pantryItems.id,
      ingredientId: pantryItems.ingredientId,
      name: pantryItems.name,
      quantity: pantryItems.quantity,
      unit: pantryItems.unit,
    })
    .from(pantryItems)
    .where(eq(pantryItems.householdId, householdId))

  const { next, skipped } = planPantryDeduct(ings, pantryRows, scaleFactor)
  for (const [id, quantity] of next) {
    await db
      .update(pantryItems)
      .set({ quantity, lastUpdatedAt: new Date() })
      .where(and(eq(pantryItems.id, id), eq(pantryItems.householdId, householdId)))
  }
  return { updatedRowIds: [...next.keys()], skipped }
}

/**
 * PRO-1550: the rations a cooked menu meal was made for, as the menu shows
 * them (its diners plus the tápers and leftovers it feeds, `batchServingsOf`),
 * when the cook comes from a meal of the menu and says no servings (the web's
 * «Ya la hemos hecho», Mimo's `log_cooked` with day and meal). Before, those
 * deducted the recipe as written (croquetas for 8 eaten by 4: all the jamón).
 * `reheated` when that meal's dish is a leftover or a táper: nothing was
 * cooked, so nothing comes out of the pantry. Null when the menu or the meal
 * isn't the household's.
 */
export async function menuMealCook(
  householdId: string,
  userId: string,
  slot: { menuId: string; dayIndex: number; meal: string; recipeId: string },
  db: Db = defaultDb,
): Promise<{ servings: number; reheated: boolean } | null> {
  const [menu] = await db
    .select({ days: menus.days, householdId: menus.householdId, userId: menus.userId })
    .from(menus)
    .where(eq(menus.id, slot.menuId))
    .limit(1)
  if (!menu || (menu.householdId ? menu.householdId !== householdId : menu.userId !== userId)) return null
  const days = (Array.isArray(menu.days) ? menu.days : []) as DayMenu[]
  const dishes = days[slot.dayIndex]?.[slot.meal as keyof DayMenu]?.dishes ?? []
  const dish = dishes.find((d) => d.kind === 'recipe' && d.recipeId === slot.recipeId)
  if (!dish) return null
  const [u] = await db.select({ adults: users.adults, kidsCount: users.kidsCount }).from(users).where(eq(users.id, userId)).limit(1)
  const household = Math.max(1, (u?.adults ?? 0) + (u?.kidsCount ?? 0) || 2)
  return {
    servings: batchServingsOf(days, slot.dayIndex, slot.meal, household),
    reheated: isTaperDish(dish) || (dish.kind === 'recipe' && dish.variant === 'leftover'),
  }
}

/**
 * Resolve the scale factor to apply to a recipe's authored quantities when
 * we decrement on cook. Uses the recipe's `servings` as the denominator;
 * the caller passes the actually-cooked servings (slot override or default
 * household diners). Falls back to 1 when recipe servings is missing.
 */
export async function resolveCookScale(
  recipeId: string,
  cookedServings: number | null | undefined,
  db: Db = defaultDb,
): Promise<number> {
  if (!cookedServings || cookedServings <= 0) return 1
  const [r] = await db
    .select({ servings: recipes.servings })
    .from(recipes)
    .where(eq(recipes.id, recipeId))
    .limit(1)
  const base = r?.servings ?? 1
  if (base <= 0) return 1
  return cookedServings / base
}
