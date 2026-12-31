/**
 * Shared recipe persistence helper.
 *
 * Single source of truth for the "validate ingredient refs → run lint →
 * compute nutrition + allergens + totalTime → write atomically" pipeline
 * used by:
 *
 *   - POST /recipes
 *   - PUT  /recipes/:id
 *   - POST /recipes/extract-from-image
 *
 * `applyRegeneratedRecipes.ts` (Task 9) shares the same building blocks
 * (lintRecipe, aggregateNutrition, allergenUnion) but runs an additional
 * name-based "find existing → replace in place" pass that doesn't fit this
 * helper's API. It intentionally keeps its own transactional writer.
 *
 * Callers pass a `RecipeWriteInput` (the new model with sectioned ingredients
 * and rich steps). The helper:
 *
 *   1. Mints UUIDs for the recipe_ingredients rows up front, or keeps the
 *      row id the caller sent (an edit sending back the GET's ids, PRO-1259)
 *      when it is a UUID, not repeated and not another recipe's row.
 *   2. Resolves any `step.ingredientRefs[j]` of the form `"ing_<n>"` to the
 *      minted UUID at index `<n>`. Real UUIDs that already match a minted id
 *      are passed through. Anything else is reported as a STEP_REF_DANGLING
 *      lint issue and the persist call short-circuits.
 *   3. Runs `lintRecipe()` against the live ingredient catalog.
 *   4. If lint fails, returns `{ ok: false, errors, warnings }` without
 *      touching the DB.
 *   5. Computes nutrition (`aggregateNutrition`), allergens (`allergenUnion`),
 *      and `totalTime` (sum of `step.durationMin` if all set, else
 *      `prepTime + cookTime` with the steps' waits, PRO-1078, else null).
 *   6. Performs the write inside a Drizzle transaction:
 *        INSERT mode: insert the recipe row, then ingredients, then steps.
 *        UPDATE mode: delete recipe_steps + recipe_ingredients, update the
 *                     recipe row, re-insert children (rows sent with their
 *                     id keep it, so the steps' links survive).
 *
 * The helper is deliberately catalog-aware (it loads the catalog itself) so
 * route handlers stay thin: parse → call helper → respond.
 *
 * Pure-helper invariants:
 *   - No HTTP concerns leak in (no req/res). Errors come back as `LintIssue`s.
 *   - No console logging unless `opts.verbose === true`. The apply script
 *     does its own logging at the call-site.
 */

import { randomUUID } from 'crypto'
import { eq, inArray } from 'drizzle-orm'

import { db } from '../db/connection.js'
import {
  ingredients as ingredientsTable,
  recipes as recipesTable,
  recipeIngredients as recipeIngredientsTable,
  recipeSteps as recipeStepsTable,
} from '../db/schema.js'
import {
  lintRecipe,
  type CatalogIngredient,
  type LintIssue,
  type LintResult,
  type RecipeInput as LintInput,
} from './recipeLint.js'
import {
  aggregateNutrition,
  catalogEntryFromRow,
  type IngredientCatalogEntry,
} from './nutrition/aggregate.js'
import { allergenUnion } from './nutrition/allergens.js'
import { stepMentionAllergens } from './dietaryRestrictions.js'
import { unlistedDietMentions, type DietMention } from './stepDietMentions.js'
import { refreshRecipeDishTypes } from './dishTypes.js'
import { carryIngredientMarks, ingredientMarksOf, type IngredientMarks } from './ingredientRoles.js'
import { isDayBeforeStep, totalWithWaits, waitFloor } from './recipeWaitTime.js'
import type {
  Difficulty,
  IngredientRole,
  Meal,
  NutritionPerServing,
  Season,
  SourceType,
  Unit,
} from '@ona/shared'

// ─── Public types ───────────────────────────────────────────────

/** A single ingredient row in a write payload. `id` is optional; if absent we mint. */
export interface RecipeIngredientWriteInput {
  /** Pre-minted row id. If absent we mint a UUID. Used by callers that need
   *  to reference the row from `step.ingredientRefs` before persisting. */
  id?: string
  ingredientId: string
  section?: string | null
  quantity: number
  unit: Unit
  optional?: boolean
  note?: string | null
  displayOrder?: number
  /** Human-readable quantity as entered/extracted (e.g. 2 for "2 cda"). Null/absent = no display override. */
  displayQuantity?: number | null
  /** Human-readable unit label as entered/extracted (e.g. "cda"). Null/absent = no display override. */
  displayUnit?: string | null
  /** «Cocinar ahora»: explicit marks (Cocina's batch). Absent = carry the previous ones on edit, else unmarked. */
  role?: IngredientRole | null
  substituteIngredientIds?: string[]
}

/** A single step row in a write payload. */
export interface RecipeStepWriteInput {
  index: number
  text: string
  durationMin?: number | null
  temperature?: number | null
  technique?: string | null
  /**
   * Either `"ing_<n>"` referencing the n-th ingredient in `ingredients`,
   * OR a real UUID that matches the `id` of a row in `ingredients`.
   * The helper resolves the former before lint.
   */
  ingredientRefs?: string[]
}

/** The full write shape the helper accepts. Mirrors `createRecipeSchema` plus the regen extras. */
export interface RecipeWriteInput {
  name: string
  imageUrl?: string | null
  servings: number
  /** Confidence level for the servings count. DB default 'explicit'. */
  servingsConfidence?: 'explicit' | 'estimated'
  yieldText?: string | null
  prepTime?: number | null
  cookTime?: number | null
  activeTime?: number | null
  difficulty?: Difficulty
  meals: Meal[]
  seasons?: Season[]
  /**
   * Optional three-state fit maps. When absent the helper derives 'perfect'
   * for each entry already present in `meals` / `seasons` so legacy callers
   * (existing recipes, the URL/photo extractors, the seed pipeline) keep
   * their pre-fit semantics.
   */
  mealFit?: Partial<Record<Meal, 'mid' | 'perfect'>>
  seasonFit?: Partial<Record<Season, 'mid' | 'perfect'>>
  /** Scheduling-frequency hint — see `RecipeFrequency` in `@ona/shared`. */
  frequency?: 'frequent' | 'normal' | 'occasional' | 'weekends_only' | null
  equipment?: string[]
  notes?: string | null
  tips?: string | null
  substitutions?: string | null
  storage?: string | null
  /** D-1028: «Y si tienes más tiempo…». */
  moreTime?: string | null
  /** PRO-220. Undefined on an update keeps what the recipe had (the edit form doesn't send it). */
  advancePrep?: Array<{ text: string; hoursBefore: number }>
  tags?: string[]
  internalTags?: string[]
  /** Origin URL (article / YouTube) — null when not imported from a URL. */
  sourceUrl?: string | null
  /** Provenance enum (manual / image / article / youtube). */
  sourceType?: SourceType | null
  /** Recipe course classification (entrante/principal/postre). Null = versatile. */
  course?: string | null
  ingredients: RecipeIngredientWriteInput[]
  steps: RecipeStepWriteInput[]
}

export interface PersistOptions {
  /** Author. `null` = system recipe (used by apply / seed). */
  authorId: string | null
  /** When true, skips QUANTITY_OUT_OF_RANGE lint errors. */
  force?: boolean
  /**
   * If set, the helper performs an UPDATE on the row with this id (and clears
   * its child rows first). If absent, the helper INSERTs a new row.
   */
  recipeId?: string
  /**
   * For UPDATE mode: when true, preserve the existing `imageUrl` unless the
   * input carries a non-null one. The route handler always passes false; the
   * apply script passes true.
   */
  preserveExistingImage?: boolean
  /**
   * When true, lint errors are downgraded to warnings and the recipe is
   * persisted anyway. Used by the URL importer where step→ingredient linking
   * is unknowable (JSON-LD doesn't carry it; free-form LLM output may use
   * synonyms the fuzzy matcher misses) — the user reviews the saved recipe
   * and edits to clean it up. Manual saves and the seed pipeline keep
   * `softLint = false` so they enforce the full ruleset.
   */
  softLint?: boolean
  /**
   * PRO-1116: before saving a home recipe, stop when a step names meat,
   * fish, shellfish or an allergen the ingredients don't list, so the web
   * can ask «El paso N dice X. ¿Lo añado a los ingredientes?». Returns only
   * those, as STEP_DIET_INGREDIENT_NOT_LISTED with their `term`. Without it
   * («Guardar así») the recipe is saved and its allergens count them too.
   */
  askDiet?: boolean
  /**
   * PRO-1290: runs inside the write's transaction, once the rows are written
   * (the admin audit row of a catalogue fix). A throw rolls the save back.
   */
  inTransaction?: (tx: PersistTx, recipeId: string) => Promise<void>
}

/** The Drizzle transaction client `persistRecipe` writes with. */
export type PersistTx = Parameters<Parameters<typeof db.transaction>[0]>[0]

export interface PersistOk {
  ok: true
  recipeId: string
  /** The minted (or echoed) UUID of each recipe_ingredients row, in input order. */
  ingredientRowIds: string[]
  warnings: LintIssue[]
  nutritionPerServing: NutritionPerServing
  allergens: string[]
  totalTime: number | null
}

/** PRO-1116: the question the web asks for a step's unlisted meat, fish or allergen. */
export interface DietQuestionIssue extends LintIssue {
  code: 'STEP_DIET_INGREDIENT_NOT_LISTED'
  /** The words as the step says them («gambas»): the line «Añadir» writes. */
  term: string
}

export interface PersistErr {
  ok: false
  errors: Array<LintIssue | DietQuestionIssue>
  warnings: LintIssue[]
}

export type PersistResult = PersistOk | PersistErr

// ─── Catalog cache ──────────────────────────────────────────────

interface FullCatalogRow extends CatalogIngredient {
  calories: number
  protein: number
  carbs: number
  fat: number
  fiber: number
  salt: number
  edibleFraction: number
}

interface BuiltCatalog {
  full: FullCatalogRow[]
  lint: CatalogIngredient[]
  nutrition: Map<string, IngredientCatalogEntry>
  names: Map<string, string>
  allergens: Map<string, { allergenTags?: string[] | null; name?: string }>
  ids: Set<string>
  loadedAt: number
}

let cached: BuiltCatalog | null = null
const CATALOG_TTL_MS = 60_000 // 1 minute — short enough to pick up seed changes

/**
 * Pure: whether the cached catalogue can serve a recipe that uses these
 * ingredient ids. An ingredient created after the cache was loaded (the
 * extractor and the catalogue import create missing ones right before
 * saving) forces a reload: with a stale cache the reviewer didn't know its
 * words and the recipe's allergens and nutrition left it out.
 */
export function catalogCacheIsUsable(
  cache: { loadedAt: number; ids: ReadonlySet<string> } | null,
  now: number,
  requiredIds: readonly string[],
): boolean {
  if (!cache || now - cache.loadedAt >= CATALOG_TTL_MS) return false
  return requiredIds.every((id) => cache.ids.has(id))
}

async function loadCatalog(requiredIds: readonly string[] = []): Promise<BuiltCatalog> {
  const now = Date.now()
  if (cached && catalogCacheIsUsable(cached, now, requiredIds)) return cached

  const rows = await db
    .select({
      id: ingredientsTable.id,
      name: ingredientsTable.name,
      allergenTags: ingredientsTable.allergenTags,
      fdcId: ingredientsTable.fdcId,
      density: ingredientsTable.density,
      unitWeight: ingredientsTable.unitWeight,
      edibleFraction: ingredientsTable.edibleFraction,
      calories: ingredientsTable.calories,
      protein: ingredientsTable.protein,
      carbs: ingredientsTable.carbs,
      fat: ingredientsTable.fat,
      fiber: ingredientsTable.fiber,
      salt: ingredientsTable.salt,
    })
    .from(ingredientsTable)

  const full: FullCatalogRow[] = rows.map((r) => ({
    id: r.id,
    name: r.name,
    allergenTags: r.allergenTags ?? [],
    fdcId: r.fdcId,
    density: r.density,
    unitWeight: r.unitWeight,
    edibleFraction: r.edibleFraction,
    calories: r.calories ?? 0,
    protein: r.protein ?? 0,
    carbs: r.carbs ?? 0,
    fat: r.fat ?? 0,
    fiber: r.fiber ?? 0,
    salt: r.salt ?? 0,
  }))

  const lint = full.map((c) => ({
    id: c.id,
    name: c.name,
    allergenTags: c.allergenTags,
    fdcId: c.fdcId,
    density: c.density,
    unitWeight: c.unitWeight,
  }))

  const nutrition = new Map<string, IngredientCatalogEntry>()
  for (const c of full) nutrition.set(c.id, catalogEntryFromRow(c))

  // PRO-1574: with the name, `allergenUnion` reads stale «sin lactosa» tags as `leche`.
  const allergens = new Map<string, { allergenTags?: string[] | null; name?: string }>()
  for (const c of full) {
    allergens.set(c.id, { allergenTags: c.allergenTags ?? [], name: c.name })
  }

  cached = { full, lint, nutrition, names: new Map(full.map((c) => [c.id, c.name])), allergens, ids: new Set(full.map((c) => c.id)), loadedAt: now }
  return cached
}

/** Force a refresh on next call (used after seed inserts new ingredients). */
export function invalidateRecipeCatalogCache(): void {
  cached = null
}

// ─── Ref resolution ─────────────────────────────────────────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ING_TEMP_RE = /^ing_(\d+)$/

export interface AssignedRowIds {
  /** The id each ingredient row is written with, in input order. */
  rowIds: string[]
  /** A sent id that couldn't be kept → the one minted in its place, so the steps' refs to it still resolve. */
  alias: Map<string, string>
}

/**
 * Pure (PRO-1259): the row id of each ingredient. A sent id is kept when it
 * is a UUID, the first row with it, and not taken by another recipe's row
 * (`takenElsewhere`); otherwise a new one is minted. Keeping it is what lets
 * an edit save without losing the step → ingredient links.
 */
export function assignIngredientRowIds(
  sentIds: ReadonlyArray<string | undefined>,
  takenElsewhere: ReadonlySet<string>,
  mint: () => string = randomUUID,
): AssignedRowIds {
  const used = new Set<string>()
  const alias = new Map<string, string>()
  const rowIds = sentIds.map((sent) => {
    if (sent && UUID_RE.test(sent) && !used.has(sent) && !takenElsewhere.has(sent)) {
      used.add(sent)
      return sent
    }
    const minted = mint()
    if (sent && UUID_RE.test(sent) && !used.has(sent) && !alias.has(sent)) alias.set(sent, minted)
    return minted
  })
  return { rowIds, alias }
}

/** Sent row ids that belong to a recipe other than `recipeId` (any recipe when absent). */
async function rowIdsTakenElsewhere(sentIds: ReadonlyArray<string | undefined>, recipeId?: string): Promise<Set<string>> {
  const ids = sentIds.filter((id): id is string => !!id && UUID_RE.test(id))
  if (ids.length === 0) return new Set()
  const rows = await db
    .select({ id: recipeIngredientsTable.id, recipeId: recipeIngredientsTable.recipeId })
    .from(recipeIngredientsTable)
    .where(inArray(recipeIngredientsTable.id, ids))
  return new Set(rows.filter((r) => r.recipeId !== recipeId).map((r) => r.id))
}

/** An empty text field is stored as NULL, not as ''. */
function textOrNull(value: string | null | undefined): string | null {
  return value != null && value.trim().length > 0 ? value : null
}

interface ResolvedStep {
  index: number
  text: string
  durationMin: number | null
  temperature: number | null
  technique?: string
  ingredientRefs: string[]
}

interface ResolvedSteps {
  steps: ResolvedStep[]
  errors: LintIssue[]
}

/**
 * Resolve `"ing_<n>"` placeholders to the minted UUID at index `<n>`. Real
 * UUIDs are checked against the minted-ids set; anything else fails as
 * STEP_REF_DANGLING. The lint validator will catch any remaining dangling
 * refs anyway, but resolving up front lets us produce cleaner error paths.
 */
function resolveSteps(
  steps: RecipeStepWriteInput[],
  ingredientRowIds: string[],
  alias: ReadonlyMap<string, string> = new Map(),
): ResolvedSteps {
  const errors: LintIssue[] = []
  const validIds = new Set(ingredientRowIds)

  const resolved = steps.map((step, sIdx) => {
    const refs: string[] = []
    const incoming = step.ingredientRefs ?? []
    for (let j = 0; j < incoming.length; j++) {
      const raw = alias.get(incoming[j]) ?? incoming[j]
      const m = ING_TEMP_RE.exec(raw)
      if (m) {
        const idx = Number(m[1])
        if (idx >= 0 && idx < ingredientRowIds.length) {
          refs.push(ingredientRowIds[idx])
        } else {
          errors.push({
            code: 'STEP_REF_DANGLING',
            message: `El paso ${sIdx + 1} referencia un ingrediente que no existe en la receta.`,
            path: `steps[${sIdx}].ingredientRefs[${j}]`,
          })
        }
        continue
      }
      if (UUID_RE.test(raw)) {
        if (validIds.has(raw)) {
          refs.push(raw)
        } else {
          errors.push({
            code: 'STEP_REF_DANGLING',
            message: `El paso ${sIdx + 1} referencia un ingrediente que no existe en la receta.`,
            path: `steps[${sIdx}].ingredientRefs[${j}]`,
          })
        }
        continue
      }
      errors.push({
        code: 'STEP_REF_DANGLING',
        message: `El paso ${sIdx + 1} contiene una referencia inválida ("${raw}").`,
        path: `steps[${sIdx}].ingredientRefs[${j}]`,
      })
    }
    const out: ResolvedStep = {
      index: step.index,
      text: step.text,
      durationMin: step.durationMin ?? null,
      temperature: step.temperature ?? null,
      ingredientRefs: refs,
    }
    if (step.technique != null) out.technique = step.technique
    return out
  })

  return { steps: resolved, errors }
}

/** «El paso 2 dice gambas. ¿Lo añado a los ingredientes?» */
function dietQuestion(m: DietMention): DietQuestionIssue {
  return {
    code: 'STEP_DIET_INGREDIENT_NOT_LISTED',
    message: `El paso ${m.step + 1} dice «${m.said}». ¿Lo añado a los ingredientes?`,
    path: `steps[${m.step}].text`,
    term: m.said,
  }
}

function reviewNote(issue: LintIssue): LintIssue {
  return { code: issue.code, message: issue.message, ...(issue.path ? { path: issue.path } : {}) }
}

// ─── totalTime ──────────────────────────────────────────────────

/**
 * Sum of `step.durationMin` if all set (a soak or a night in the fridge
 * left out: done the day before), else `prepTime + cookTime` with the waits
 * (resting, rising, the fridge…) the steps give (PRO-1078).
 */
export function computeTotalTime(input: Pick<RecipeWriteInput, 'steps' | 'prepTime' | 'cookTime'>): number | null {
  const steps = (input.steps ?? []).map((s) => ({ text: s.text ?? '', durationMin: s.durationMin ?? null, technique: s.technique ?? null }))
  if (steps.length > 0 && steps.every((s) => s.durationMin != null)) {
    const sum = steps.filter((s) => !isDayBeforeStep(s)).reduce((acc, s) => acc + (s.durationMin ?? 0), 0)
    return sum > 0 ? sum : steps.reduce((acc, s) => acc + (s.durationMin ?? 0), 0)
  }
  const prep = input.prepTime ?? 0
  const cook = input.cookTime ?? 0
  if (prep === 0 && cook === 0) return waitFloor(null, null, steps)
  return totalWithWaits({ prepTime: prep, cookTime: cook, totalTime: prep + cook }, steps)
}

// ─── Main entry point ───────────────────────────────────────────

export async function persistRecipe(
  input: RecipeWriteInput,
  opts: PersistOptions,
): Promise<PersistResult> {
  // Mint or echo ingredient row UUIDs.
  const sentRowIds = input.ingredients.map((ing) => ing.id)
  const { rowIds: ingredientRowIds, alias } = assignIngredientRowIds(
    sentRowIds,
    await rowIdsTakenElsewhere(sentRowIds, opts.recipeId),
  )

  // Resolve refs.
  const refResolution = resolveSteps(input.steps ?? [], ingredientRowIds, alias)
  if (refResolution.errors.length > 0) {
    return { ok: false, errors: refResolution.errors, warnings: [] }
  }

  // Load catalog + lint.
  const catalog = await loadCatalog(input.ingredients.map((ing) => ing.ingredientId))
  const lintInput: LintInput = {
    name: input.name,
    servings: input.servings,
    prepTime: input.prepTime ?? null,
    cookTime: input.cookTime ?? null,
    activeTime: input.activeTime ?? null,
    moreTime: input.moreTime ?? null,
    frequency: input.frequency ?? null,
    difficulty: input.difficulty,
    meals: input.meals,
    seasons: input.seasons ?? [],
    equipment: input.equipment ?? [],
    tags: input.tags ?? [],
    internalTags: input.internalTags ?? [],
    ingredients: input.ingredients.map((ing, i) => ({
      id: ingredientRowIds[i],
      ingredientId: ing.ingredientId,
      section: ing.section ?? undefined,
      quantity: ing.quantity,
      unit: ing.unit,
      optional: ing.optional ?? false,
      note: ing.note ?? undefined,
      displayOrder: ing.displayOrder ?? i,
    })),
    steps: refResolution.steps,
  }

  const lintResult: LintResult = lintRecipe(lintInput, {
    ingredientCatalog: catalog.lint,
    force: opts.force,
    // D-1028: Cocina's identity checks, only on catalogue recipes (warnings).
    catalog: opts.authorId === null,
  })
  if (!lintResult.ok) {
    if (!opts.softLint) {
      return { ok: false, errors: lintResult.errors, warnings: lintResult.warnings }
    }
    // softLint: errors become warnings, recipe is persisted for user review.
  }
  // PRO-1116: on a home recipe, what the steps name that changes the diet
  // or the allergens and the ingredients don't list.
  const dietMentions: DietMention[] = opts.authorId !== null
    ? unlistedDietMentions(
        refResolution.steps.map((s) => s.text ?? ''),
        input.ingredients.map((ing) => catalog.names.get(ing.ingredientId)).filter((n): n is string => !!n),
        input.name,
      )
    : []
  if (opts.askDiet && dietMentions.length > 0) {
    return { ok: false, errors: dietMentions.map(dietQuestion), warnings: [] }
  }
  // Whether soft or strict, surface every finding (errors+warnings) as warnings
  // on the response; soft mode just doesn't block.
  const allWarnings: LintIssue[] = opts.softLint && !lintResult.ok
    ? [...lintResult.errors, ...lintResult.warnings]
    : lintResult.warnings

  // Compute nutrition + allergens + totalTime.
  const aggregate = aggregateNutrition({
    servings: input.servings,
    ingredients: lintInput.ingredients.map((ing) => ({
      id: ing.id,
      ingredientId: ing.ingredientId,
      quantity: ing.quantity,
      unit: ing.unit,
      note: ing.note,
    })) as any,
    catalog: catalog.nutrition,
  })
  const ingredientAllergens = allergenUnion(
    input.ingredients.map((ing) => ({ ingredientId: ing.ingredientId })),
    catalog.allergens,
  )
  // «Guardar así» (PRO-1116): the recipe's allergens count what the steps name too.
  const allergens = dietMentions.length > 0
    ? [...new Set([...ingredientAllergens, ...stepMentionAllergens(dietMentions)])].sort() as typeof ingredientAllergens
    : ingredientAllergens
  const totalTime = computeTotalTime(input)

  // Write inside a transaction.
  const recipeId = await db.transaction(async (tx) => {
    const baseFields = {
      name: input.name,
      authorId: opts.authorId,
      servings: input.servings,
      servingsConfidence: input.servingsConfidence ?? 'explicit',
      yieldText: input.yieldText ?? null,
      prepTime: input.prepTime ?? null,
      cookTime: input.cookTime ?? null,
      activeTime: input.activeTime ?? null,
      totalTime,
      difficulty: input.difficulty ?? 'medium',
      meals: input.meals,
      seasons: input.seasons ?? [],
      // Three-state fit maps. When the caller didn't supply them, derive
      // 'perfect' for every entry already in `meals` / `seasons` so legacy
      // saves (URL importer, photo extractor, seed pipeline) keep their
      // pre-fit semantics. The matcher reads both columns directly; the
      // arrays stay as the source of truth for the public catalogue.
      mealFit:
        input.mealFit ??
        Object.fromEntries(input.meals.map((m) => [m, 'perfect' as const])),
      seasonFit:
        input.seasonFit ??
        Object.fromEntries((input.seasons ?? []).map((s) => [s, 'perfect' as const])),
      equipment: input.equipment ?? [],
      allergens,
      notes: textOrNull(input.notes),
      tips: textOrNull(input.tips),
      substitutions: textOrNull(input.substitutions),
      storage: textOrNull(input.storage),
      // D-1028: only when sent (an update that leaves it out keeps it, like advancePrep).
      ...(input.moreTime !== undefined ? { moreTime: textOrNull(input.moreTime) } : {}),
      nutritionPerServing: aggregate.perServing,
      nutritionIncomplete: aggregate.incomplete,
      tags: input.tags ?? [],
      internalTags: input.internalTags ?? [],
      sourceUrl: input.sourceUrl ?? null,
      sourceType: input.sourceType ?? null,
      // Scheduling hint — null means "normal" (default weight). Persist
      // whatever the caller sent (the form clears to null when the user
      // toggles back to "Normal"). The DB CHECK constraint guards the
      // enum domain so a stray value can't reach the matcher.
      frequency: input.frequency ?? null,
      // Course classification (entrante/principal/postre). Null = versatile.
      course: input.course ?? null,
      // PRO-1116: a home recipe keeps what the reviewer found and no longer
      // stops the save; the ficha shows it to the author («Revisa: …»).
      ...(opts.authorId !== null ? { reviewNotes: lintResult.ok ? [] : lintResult.errors.map(reviewNote) } : {}),
      updatedAt: new Date(),
    }

    let id: string
    let carried: IngredientMarks[] | null = null
    if (opts.recipeId) {
      // UPDATE mode: wipe child rows, update recipe row.
      id = opts.recipeId
      // «Cocinar ahora» marks survive the edit (specs/cook-now.md).
      const previousMarks = await tx
        .select({
          id: recipeIngredientsTable.id,
          ingredientId: recipeIngredientsTable.ingredientId,
          role: recipeIngredientsTable.role,
          substituteIngredientIds: recipeIngredientsTable.substituteIngredientIds,
        })
        .from(recipeIngredientsTable)
        .where(eq(recipeIngredientsTable.recipeId, id))
      carried = carryIngredientMarks(
        previousMarks.map((r) => ({ ...r, ...ingredientMarksOf(r) })),
        input.ingredients.map((ing, i) => ({ id: ingredientRowIds[i], ingredientId: ing.ingredientId })),
      )
      await tx.delete(recipeStepsTable).where(eq(recipeStepsTable.recipeId, id))
      await tx
        .delete(recipeIngredientsTable)
        .where(eq(recipeIngredientsTable.recipeId, id))

      const updateFields: Record<string, unknown> = { ...baseFields }
      if (input.advancePrep !== undefined) updateFields.advancePrep = input.advancePrep
      if (opts.preserveExistingImage) {
        if (input.imageUrl != null) updateFields.imageUrl = input.imageUrl
      } else {
        updateFields.imageUrl = input.imageUrl ?? null
      }
      await tx.update(recipesTable).set(updateFields).where(eq(recipesTable.id, id))
    } else {
      const [inserted] = await tx
        .insert(recipesTable)
        .values({
          ...baseFields,
          imageUrl: input.imageUrl ?? null,
          advancePrep: input.advancePrep ?? [],
        })
        .returning({ id: recipesTable.id })
      id = inserted.id
    }

    if (input.ingredients.length > 0) {
      await tx.insert(recipeIngredientsTable).values(
        input.ingredients.map((ing, i) => ({
          id: ingredientRowIds[i],
          recipeId: id,
          ingredientId: ing.ingredientId,
          section: ing.section ?? null,
          quantity: ing.quantity,
          unit: ing.unit,
          optional: ing.optional ?? false,
          note: ing.note ?? null,
          displayOrder: ing.displayOrder ?? i,
          displayQuantity: ing.displayQuantity ?? null,
          displayUnit: ing.displayUnit ?? null,
          role: ing.role !== undefined ? ing.role : carried?.[i]?.role ?? null,
          substituteIngredientIds: ing.substituteIngredientIds ?? carried?.[i]?.substituteIngredientIds ?? [],
        })),
      )
    }

    if (refResolution.steps.length > 0) {
      await tx.insert(recipeStepsTable).values(
        refResolution.steps.map((s) => ({
          recipeId: id,
          index: s.index,
          text: s.text,
          durationMin: s.durationMin,
          temperature: s.temperature,
          technique: s.technique ?? null,
          ingredientRefs: s.ingredientRefs,
        })),
      )
    }

    if (opts.inTransaction) await opts.inTransaction(tx, id)
    return id
  })

  // «Semana tipo» (D-182): its dish types, from the name, tags and main ingredients.
  await refreshRecipeDishTypes(db, recipeId)

  return {
    ok: true,
    recipeId,
    ingredientRowIds,
    warnings: allWarnings,
    nutritionPerServing: aggregate.perServing,
    allergens,
    totalTime,
  }
}
