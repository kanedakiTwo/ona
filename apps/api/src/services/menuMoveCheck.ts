/**
 * PRO-1031 · Mover platos entre días: lo que avisa la semana al mover.
 *
 * Moving a meal (or swapping two) never is blocked by the week's rules: the
 * move is done and a short line says what doesn't fit, with «Deshacer». The
 * exceptions are the slots that don't take a dish: a day marked «sin
 * cocinar» and a meal with a «comida fija» (PRO-218, the yogur del desayuno),
 * which `moveClosedReason` (@ona/shared) refuses. An allergy or diet of the household asks
 * one tap first (Miguel, 2026-12-11: «aviso de alergia con un toque de
 * confirmación»): it comes as `confirm`.
 *
 * What is checked, on the moved meal(s) where they land (the proposal's
 * table, Producto 2026-10-24):
 *   - `alergia`              a dish breaks a restriction of the household
 *                            (everyone at home eats every meal: there is no
 *                            «who eats this meal» per person yet);
 *   - `sobras_antes`         leftovers end up before the dish they come from;
 *   - `proteina_mismo_dia`   the same main protein at lunch and dinner of
 *                            that day (Cocina, regla 3);
 *   - `plato_repetido`       the same dish elsewhere in the week (regla 4);
 *   - `largo_con_tiempo`     a long recipe (> 60 min) on a day the household
 *                            said it has little time (regla 11, soft: only
 *                            when the household gave its times per day and
 *                            the old day had time).
 * Most important first; the web and Mimo say only the first one. Texts in a
 * cooking tone, never about health (constitución §6).
 *
 * Spec: specs/menus.md → «Mover platos entre días».
 */
import { inArray, eq } from 'drizzle-orm'
import { isTaperDish, moveSlotInWeek, recipeTotalMinutes, type DayMenu, type DayTimeBudget } from '@ona/shared'
import { db as defaultDb } from '../db/connection.js'
import { ingredients, recipeIngredients, recipeSteps, recipes, users } from '../db/schema.js'
import { compileRestrictions, mergeRestrictions, violatesRestrictions, type RestrictableRecipe } from './dietaryRestrictions.js'
import { withHouseholdRestrictions } from './householdAllergies.js'
import { weekTimeBudgets } from './onboardingPreferences.js'
import { unlistedDietMentions } from './stepDietMentions.js'
import { getMemoryForUser } from './userMemoryStore.js'
import { dayHasTime, mainProteinOf, sameDishKey, WEEK_RULES_CONFIG, type WeekRecipe } from './weekRules.js'

export type MoveWarningKind = 'alergia' | 'sobras_antes' | 'proteina_mismo_dia' | 'plato_repetido' | 'largo_con_tiempo'

export interface MoveWarning {
  kind: MoveWarningKind
  /** One sentence for the person («El jueves ya hay pollo en la comida.»). */
  text: string
  /** The slot it is about, after the move. */
  day: number
  meal: string
}

/** `GET /menu/:id/move-slot/check`. */
export interface MoveCheck {
  /** Most important first; empty when everything fits. */
  warnings: MoveWarning[]
  /** An allergy or diet: the web asks «Moverlo igualmente» before moving, Mimo asks too. */
  confirm: MoveWarning | null
}

export type MoveRecipe = WeekRecipe & RestrictableRecipe

export interface SlotRef {
  day: number
  meal: string
}

const DAY = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']
const MEAL_ES: Record<string, string> = { breakfast: 'el desayuno', lunch: 'la comida', snack: 'la merienda', dinner: 'la cena' }
const MEAL_ORDER: Record<string, number> = { breakfast: 0, lunch: 1, snack: 2, dinner: 3 }
const ORDER: MoveWarningKind[] = ['alergia', 'sobras_antes', 'proteina_mismo_dia', 'plato_repetido', 'largo_con_tiempo']

const slotOrder = (s: SlotRef) => s.day * 10 + (MEAL_ORDER[s.meal] ?? 4)
const quoted = (name: string) => `«${name.trim()}»`

interface PlacedRecipe {
  day: number
  meal: string
  recipe: MoveRecipe
  reuse: boolean
}

function recipesAt(days: readonly DayMenu[], at: SlotRef, byId: ReadonlyMap<string, MoveRecipe>): PlacedRecipe[] {
  const out: PlacedRecipe[] = []
  for (const d of days[at.day]?.[at.meal]?.dishes ?? []) {
    if (d.kind !== 'recipe') continue
    const recipe = byId.get(d.recipeId)
    if (recipe) out.push({ ...at, recipe, reuse: d.variant === 'leftover' || isTaperDish(d) })
  }
  return out
}

function allRecipes(days: readonly DayMenu[], byId: ReadonlyMap<string, MoveRecipe>): PlacedRecipe[] {
  return days.flatMap((day, d) => Object.keys(day ?? {}).flatMap((meal) => recipesAt(days, { day: d, meal }, byId)))
}

/** Leftovers placed before their source: `leftoverSlot<sourceSlot` keys. */
function leftoversBefore(days: readonly DayMenu[]): Map<string, { at: SlotRef; source: SlotRef; name: string }> {
  const out = new Map<string, { at: SlotRef; source: SlotRef; name: string }>()
  days.forEach((day, d) => {
    for (const meal of Object.keys(day ?? {})) {
      for (const dish of day[meal]?.dishes ?? []) {
        if (dish.kind !== 'recipe' || dish.variant !== 'leftover' || !dish.leftoverOf) continue
        const at = { day: d, meal }
        const source = { day: dish.leftoverOf.day, meal: dish.leftoverOf.meal }
        if (slotOrder(at) < slotOrder(source)) out.set(`${dish.recipeId}|${d}|${meal}`, { at, source, name: dish.recipeName ?? 'ese plato' })
      }
    }
  })
  return out
}

export interface MoveWarningsOptions {
  /** The household's restrictions (allergies, diets): `loadMoveContext`. */
  restrictions: readonly string[]
  /** The household's time per weekday (PRO-138); without any, no `largo_con_tiempo`. */
  timeBudgetByDay?: Readonly<Record<number, DayTimeBudget | null | undefined>> | null
}

/**
 * Pure: what moving `from` onto `to` (a swap when `to` has dishes, as
 * `moveSlotInWeek`) would bring up. `byId`: the week's recipes.
 */
export function moveWarnings(days: readonly DayMenu[], from: SlotRef, to: SlotRef, byId: ReadonlyMap<string, MoveRecipe>, opts: MoveWarningsOptions): MoveCheck {
  const after = moveSlotInWeek(days as DayMenu[], from, to)
  const swap = (days[to.day]?.[to.meal]?.dishes ?? []).length > 0
  // Each moved meal: where it lands and where it was.
  const moves: Array<{ dest: SlotRef; origin: SlotRef }> = [{ dest: to, origin: from }, ...(swap ? [{ dest: from, origin: to }] : [])]
  const warnings: MoveWarning[] = []
  const add = (kind: MoveWarningKind, text: string, at: SlotRef) => {
    if (!warnings.some((w) => w.kind === kind && w.text === text)) warnings.push({ kind, text, day: at.day, meal: at.meal })
  }
  const rules = opts.restrictions.map((r) => ({ r, rules: compileRestrictions([r]) }))
  const everyone = allRecipes(after, byId)
  const budgetsKnown = !!opts.timeBudgetByDay && Object.values(opts.timeBudgetByDay).some((b) => b != null)

  for (const { dest, origin } of moves) {
    for (const placed of recipesAt(after, dest, byId)) {
      const { recipe } = placed
      // Alergia o dieta de casa.
      const broken = rules.find((x) => violatesRestrictions(recipe, x.rules))
      if (broken) add('alergia', `${quoted(recipe.name)} no encaja con ${quoted(broken.r)}, que tenéis apuntado en casa.`, dest)

      // Misma proteína a mediodía y en la cena.
      const other = dest.meal === 'lunch' ? 'dinner' : dest.meal === 'dinner' ? 'lunch' : null
      const protein = mainProteinOf(recipe)
      if (other && protein && protein !== 'ninguna' && recipesAt(after, { day: dest.day, meal: other }, byId).some((x) => mainProteinOf(x.recipe) === protein)) {
        add('proteina_mismo_dia', `El ${DAY[dest.day]} ya hay ${protein} en ${MEAL_ES[other]}.`, dest)
      }

      // El mismo plato en otro hueco de la semana (salvo sobras o táper).
      if (!placed.reuse) {
        const keys = (r: MoveRecipe) => [`id:${r.id}`, `n:${r.name.trim().toLowerCase()}`, ...(sameDishKey(r) ? [`m:${sameDishKey(r)}`] : [])]
        const mine = new Set(keys(recipe))
        const twin = everyone.find((x) => !x.reuse && !(x.day === dest.day && x.meal === dest.meal) && keys(x.recipe).some((k) => mine.has(k)))
        if (twin) add('plato_repetido', `${quoted(recipe.name)} ya sale el ${DAY[twin.day]}${twin.day === dest.day ? ` en ${MEAL_ES[twin.meal] ?? twin.meal}` : ''}.`, dest)
      }

      // Lo largo, en un día con poco tiempo (solo si es nuevo).
      const minutes = recipeTotalMinutes(recipe) ?? 0
      if (budgetsKnown && !placed.reuse && minutes > WEEK_RULES_CONFIG.longRecipeMinutes
        && !dayHasTime(dest.day, opts.timeBudgetByDay) && dayHasTime(origin.day, opts.timeBudgetByDay)) {
        add('largo_con_tiempo', `Son ${minutes} min y el ${DAY[dest.day]} tenéis poco tiempo.`, dest)
      }
    }
  }

  // Sobras antes de su plato: only the ones the move brings.
  const before = leftoversBefore(days)
  for (const [key, l] of leftoversBefore(after)) {
    if (before.has(key)) continue
    const name = l.name.replace(/^sobras de\s+/i, '')
    add('sobras_antes', `Las sobras de ${quoted(name)} quedan antes de cocinarlo.`, l.at)
  }

  warnings.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))
  return { warnings, confirm: warnings.find((w) => w.kind === 'alergia') ?? null }
}

// ─── Loading ────────────────────────────────────────────────────

/** The recipes of a week, read as the rules and the restriction check read them. */
export async function loadMoveRecipes(days: readonly DayMenu[], db: typeof defaultDb = defaultDb): Promise<Map<string, MoveRecipe>> {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  const ids = [...new Set(days.flatMap((day) => Object.values(day ?? {}).flatMap((s) => (s?.dishes ?? []).flatMap((d) => (d.kind === 'recipe' ? [d.recipeId] : [])))))].filter((id) => uuid.test(id))
  const out = new Map<string, MoveRecipe>()
  if (ids.length === 0) return out
  const [rows, lines, steps] = await Promise.all([
    db.select({
      id: recipes.id, name: recipes.name, allergens: recipes.allergens, tags: recipes.tags, internalTags: recipes.internalTags,
      servings: recipes.servings, prepTime: recipes.prepTime, cookTime: recipes.cookTime, totalTime: recipes.totalTime,
    }).from(recipes).where(inArray(recipes.id, ids)),
    db.select({
      recipeId: recipeIngredients.recipeId, ingredientName: ingredients.name, quantity: recipeIngredients.quantity, unit: recipeIngredients.unit,
      note: recipeIngredients.note, unitWeight: ingredients.unitWeight, density: ingredients.density, edibleFraction: ingredients.edibleFraction,
      aisle: ingredients.aisle, allergenTags: ingredients.allergenTags, containsTags: ingredients.containsTags,
    }).from(recipeIngredients).innerJoin(ingredients, eq(recipeIngredients.ingredientId, ingredients.id)).where(inArray(recipeIngredients.recipeId, ids)),
    db.select({ recipeId: recipeSteps.recipeId, index: recipeSteps.index, text: recipeSteps.text }).from(recipeSteps).where(inArray(recipeSteps.recipeId, ids)),
  ])
  for (const r of rows) {
    const mine = lines.filter((l) => l.recipeId === r.id).map((l) => ({
      ...l, allergenTags: l.allergenTags ?? [], containsTags: l.containsTags ?? [],
      quantity: l.quantity == null ? null : Number(l.quantity), unitWeight: l.unitWeight == null ? null : Number(l.unitWeight),
      density: l.density == null ? null : Number(l.density), edibleFraction: l.edibleFraction == null ? null : Number(l.edibleFraction),
    }))
    const texts = steps.filter((s) => s.recipeId === r.id).sort((a, b) => a.index - b.index).map((s) => s.text)
    const stepMentions = unlistedDietMentions(texts, mine.map((l) => l.ingredientName), r.name).map(({ term, category }) => ({ term, category }))
    out.set(r.id, { ...r, allergens: r.allergens ?? [], tags: r.tags ?? [], internalTags: r.internalTags ?? [], ingredients: mine, stepMentions })
  }
  return out
}

/** The household's restrictions and time per weekday, for `moveWarnings`. */
export async function loadMoveContext(userId: string, db: typeof defaultDb = defaultDb): Promise<MoveWarningsOptions> {
  const [user] = await db
    .select({ restrictions: users.restrictions, priority: users.priority, cookingFreq: users.cookingFreq })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  const memory = await getMemoryForUser(userId).catch(() => null)
  const restrictions = await withHouseholdRestrictions(mergeRestrictions(user?.restrictions, memory), userId, db)
  const timeBudgetByDay = weekTimeBudgets((memory as { time_available?: { value?: unknown } } | null)?.time_available?.value, user ?? {})
  return { restrictions, timeBudgetByDay }
}
