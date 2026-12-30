/**
 * Recipe API routes — Task 11.
 *
 * The route handlers are thin: parse → call service → respond. The
 * heavy lifting (schema validation, lint, nutrition aggregation, allergen
 * union, transactional write) lives in `services/recipePersistence.ts` so
 * the same pipeline is reused by POST/PUT/extract-from-image and the apply
 * script.
 *
 * Tag visibility (spec/recipes.md "Tag Visibility"):
 *   - Public responses NEVER include `internalTags` or notes/tips/etc.;
 *     the detail for its author or an admin carries notes/tips/
 *     substitutions/storage/course (PRO-1259, for «Editar receta»).
 *   - The card list filters tags via `publicTagsOf` so reserved values
 *     (meal/season/difficulty/internal) never leak.
 */
import { Router, type NextFunction, type Response } from 'express'
import { eq, and, sql, asc, arrayContains, inArray, isNull, notInArray } from 'drizzle-orm'
import multer from 'multer'
import crypto from 'crypto'
import { db } from '../db/connection.js'
import {
  recipes,
  recipeIngredients,
  recipeSteps,
  ingredients,
  userFavorites,
  recipeNotes,
  type CatalogSourceInfo,
} from '../db/schema.js'
import { env } from '../config/env.js'
import {
  imageGenerationConfigured,
  writeRecipeImage,
  AikitNotConfiguredError,
  AikitGenerationError,
} from '../services/recipeImageGenerator.js'
import { loadDish, makeHouseImage, scheduleHouseImage } from '../services/recipeHouseImage.js'
import {
  OWN_IMAGE_MAX_BYTES,
  UnreadableImageError,
  canChangeRecipeImage,
  isAcceptedImageType,
  saveOwnRecipeImage,
} from '../services/recipeOwnImage.js'
import { recipeShoppingIssues } from '../services/recipeShoppability.js'
import { isInternalCall, requestChannel, trackEvent } from '../services/usageEvents.js'
import {
  authMiddleware,
  optionalAuthMiddleware,
  type AuthRequest,
} from '../middleware/auth.js'
import { validate } from '../middleware/validate.js'
import {
  createRecipeSchema,
  updateRecipeSchema,
  MEALS,
  SEASONS,
  DIFFICULTIES,
  RETIRED_RECIPE_TAG,
  BASE_RECIPE_TAG,
  PLAN_GRATIS_IMPORTS_MESSAGE,
  baseChoiceProblem,
  baseSlug,
  isBaseRecipe,
  isDishType,
  recipeSearchRank,
  type Course,
  type Difficulty,
  type Meal,
  type Recipe,
  type RecipeIngredient,
  type RecipeStep,
  type Season,
  type SourceType,
  type Unit,
} from '@ona/shared'
import { extractRecipeFromImage } from '../services/recipeExtractor.js'
import { sortCatalog, type CatalogOrderRow } from '../services/recipeCatalogOrder.js'
import { recipeNameSearch } from '../services/recipeSearch.js'
import { saveExtractedRecipe } from '../services/recipeImport.js'
import { requirePaidPlan } from '../services/accountAccess.js'
import { AnthropicProvider } from '../services/providers/anthropic.js'
import { runWithCostUser } from '../services/costLedger.js'
import {
  persistRecipe,
  type RecipeWriteInput,
} from '../services/recipePersistence.js'
import { scaleRecipe } from '../services/recipeScaler.js'
import {
  extractRecipeFromUrl,
  NotARecipeError,
  NeedsScreenshotError,
} from '../services/recipeUrlExtractor.js'
import { NoExtractableContentError } from '../services/sources/youtube.js'
import { PageFetchError, UnsafeUrlError } from '../services/net/publicFetch.js'
import { getPrimaryHouseholdId, resolveScope, scopeWhere } from '../services/scopeResolver.js'
import { loadHouseholdRepertoireSets, repertoireMarkOf } from '../services/tasteStore.js'
import { sanitizeCustomTags } from '../services/recipeNotesStore.js'
import { chosenFromIds, findRecipesWithWhatIHave, loadUserRestrictions, MAX_CHOSEN_INGREDIENTS } from '../services/withWhatIHave.js'
import { recipeIdsNamedByDislikes } from '../services/dishDislikes.js'
import { loadFichaMenuConstraints, withFichaFilters } from '../services/profile/reader.js'
import { loadMatchableRecipes } from '../services/matchableRecipes.js'
import { compileRestrictions, recipeIdsBreakingRestrictions } from '../services/dietaryRestrictions.js'
import { isCoeliacHousehold, recipeDietNotices } from '../services/glutenFreeCharcuterie.js'
import { hiddenIngredientNotices, unlistedHiddenIngredients } from '../services/stepHiddenIngredients.js'
import { isVegetarianHousehold, rennetNotices } from '../services/animalRennetCheese.js'
import { effectiveAllergens, recipeAllergenDoubts } from '../services/nutrition/allergens.js'
import { canOpenDrafts, canViewRecipe, isHiddenDraft, PUBLISHED } from '../services/recipeVisibility.js'
import { requestCatalogPhotos } from '../services/catalogImageOnDemand.js'
import { catalogSourceCredit } from '../services/catalogImport.js'
import { isBookRecipe, loadSitemapRecipes } from '../services/recipeSeo.js'
import { loadRecipeSideUses, setSideSkipped } from '../services/recipeSides.js'
import { loadBaseInfo, loadRecipeBaseUses, setBaseChoice } from '../services/recipeBases.js'
import { recheckMenusForRecipe } from '../services/menuRecipeRecheck.js'
import { moveMenusToCopy, originalOnMenu } from '../services/recipeCopyMenu.js'
import { ingredientMarksOf } from '../services/ingredientRoles.js'
import { z } from 'zod'
import { estimateRecipeTimes } from '../services/catalogRecipeTimes.js'
import { TIMES_ESTIMATED_TAG } from '../services/householdRecipeTimes.js'
import { requireSpendCapacity } from '../middleware/spendCap.js'
import { requireRecipeId, resolveRecipeRef } from '../middleware/recipeId.js'
import { ingredientIdsNamed, loadSeasonalProduce, madridMonth } from '../services/seasonalProduce.js'
import { babiesWithoutSalt, withBabySaltStep } from '../services/babySaltStep.js'
import { loadHouseholdFicha } from '../services/profile/reader.js'

const router = Router()

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp']
    cb(null, allowed.includes(file.mimetype))
  },
})

// ─── Tag visibility helpers ───────────────────────────────────────

/** Lowercased reserved values that must never appear in public tags. */
const RESERVED_TAG_VALUES: ReadonlySet<string> = new Set<string>([
  ...MEALS.map((m) => m.toLowerCase()),
  ...SEASONS.map((s) => s.toLowerCase()),
  ...DIFFICULTIES.map((d) => d.toLowerCase()),
])

/**
 * Public-facing tag list for a recipe. Strips any tag that:
 *   - appears in `internalTags` (compartida, auto-extracted, …)
 *   - duplicates a meal / season / difficulty value (would leak in cards)
 *
 * Used by every route that returns public tags. Exported so tests and
 * the frontend can use the same filter.
 */
export function publicTagsOf(recipe: {
  tags?: string[] | null
  internalTags?: string[] | null
}): string[] {
  const tags = recipe.tags ?? []
  const internal = new Set((recipe.internalTags ?? []).map((t) => t.toLowerCase()))
  return tags.filter((t) => {
    const lower = t.toLowerCase()
    if (RESERVED_TAG_VALUES.has(lower)) return false
    if (internal.has(lower)) return false
    return true
  })
}

// ─── Card / detail shaping helpers ───────────────────────────────

interface RecipeRow {
  id: string
  name: string
  authorId: string | null
  /** 'draft' | 'published' (PRO-154): catalogue drafts open only for admins. */
  status?: string | null
  imageUrl: string | null
  servings: number
  /** DB column added in PR 2 migration; absent on pre-migration rows — default 'explicit'. */
  servingsConfidence?: 'explicit' | 'estimated' | null
  yieldText: string | null
  prepTime: number | null
  cookTime: number | null
  activeTime: number | null
  totalTime: number | null
  difficulty: string | null
  meals: string[]
  seasons: string[]
  mealFit: Record<string, 'mid' | 'perfect'> | null
  seasonFit: Record<string, 'mid' | 'perfect'> | null
  frequency: 'frequent' | 'normal' | 'occasional' | 'weekends_only' | null
  equipment: string[] | null
  allergens: string[] | null
  notes: string | null
  tips: string | null
  substitutions: string | null
  storage: string | null
  /** D-1028 (migration 0118); absent on pre-migration rows. */
  moreTime?: string | null
  /** PRO-372 (migration 0097); absent on pre-migration rows. */
  freezable?: boolean | null
  fridgeDays?: number | null
  /** PRO-220 (migration 0071); absent on pre-migration rows. */
  advancePrep?: Array<{ text: string; hoursBefore: number }> | null
  /** PRO-1116: the reviewer's findings kept on the last save (home recipes). */
  reviewNotes?: Array<{ code: string; message: string; path?: string }> | null
  nutritionPerServing: Recipe['nutritionPerServing']
  /** PRO-176 (migration 0065); absent on pre-migration rows. */
  nutritionIncomplete?: boolean | null
  tags: string[] | null
  internalTags: string[] | null
  course?: string | null
  sourceUrl: string | null
  sourceType: string | null
  /** PRO-299: the catalogue recipe a copy was made from. */
  copiedFromRecipeId?: string | null
  /** PRO-154 batch-import source (book, page, batch, audit…). Internal: only its credit line goes out. */
  catalogSource?: CatalogSourceInfo | null
  /** PRO-1341 (migration 0119): «Si no la haces» and «solo casera», on a base. */
  baseBought?: { ingredientId: string; label: string | null; unit: 'g' | 'ml' } | null
  baseHomeMadeOnly?: boolean | null
  createdAt: Date | null
  updatedAt: Date | null
}

/** Lightweight card shape per spec — used by GET /recipes. */
interface RecipeCard {
  id: string
  name: string
  /** Null for system / Mimoia-curated recipes; the owning user's id otherwise.
   * The frontend uses this for the scope chips ("Selección Mimoia" /
   * "Mis recetas"; none = todas).
   * Omitting it (the previous behaviour) made every card look authorless
   * to the page logic — badge said Mimoia but the old "Catálogo Mimoia" filter
   * found 0 results, and "Mis recetas" was always empty. */
  authorId: string | null
  imageUrl: string | null
  prepTime: number | null
  cookTime: number | null
  /** D-1028: the card says «25 min de trabajo» first. */
  activeTime: number | null
  totalTime: number | null
  meals: Meal[]
  seasons: Season[]
  servings: number
  difficulty: Difficulty
  tags: string[]
  /** Only `kcal` is exposed on the card (per spec). */
  nutritionPerServing: { kcal: number } | null
  allergens: string[]
  /** PRO-376: for the «Para picar» chip. */
  course: string | null
  /**
   * PRO-376: the importer wasn't sure of the allergens (internal tag
   * `alergenos:duda`, never sent itself); «Sin gluten» leaves it out.
   */
  allergenDoubt: boolean
  /** PRO-1341: a base (salsa, caldo…): the search shows it with its «Base» mark. */
  isBase?: boolean
  /** The signed-in reader marked it (their own heart); absent for anonymous callers. */
  is_favorite?: boolean
  /** «Lo cocináis»: in the reader's household repertoire; absent when not, or for anonymous callers. */
  repertoire?: 'often' | 'sometimes' | 'weekend'
}

/** The recipes among `recipeIds` the user has hearted (their own `user_favorites` rows). */
async function favoriteIdsOf(userId: string | undefined, recipeIds: string[]): Promise<Set<string>> {
  if (!userId || recipeIds.length === 0) return new Set()
  const rows = await db.select({ recipeId: userFavorites.recipeId }).from(userFavorites)
    .where(and(eq(userFavorites.userId, userId), inArray(userFavorites.recipeId, recipeIds)))
  return new Set(rows.map((r) => r.recipeId))
}

/**
 * The reader's own marks for a card: their heart and their household's «Lo
 * cocináis» (`repertoire`, like `is_favorite` only for a signed-in reader).
 * A read error of the repertoire leaves it out, never the list.
 */
async function readerMarksOf(userId: string | undefined, recipeIds: string[]): Promise<(id: string) => { is_favorite?: boolean; repertoire?: 'often' | 'sometimes' | 'weekend' }> {
  if (!userId) return () => ({})
  const [favs, sets] = await Promise.all([
    favoriteIdsOf(userId, recipeIds),
    recipeIds.length ? loadHouseholdRepertoireSets(userId).catch(() => null) : Promise.resolve(null),
  ])
  return (id) => {
    const mark = sets ? repertoireMarkOf(sets, id) : null
    return { is_favorite: favs.has(id), ...(mark ? { repertoire: mark } : {}) }
  }
}

/** Internal tag the catalogue import sets when the allergens are in doubt (`services/catalogImport.ts`). */
const ALLERGEN_DOUBT_TAG = 'alergenos:duda'

function toCard(row: RecipeRow): RecipeCard {
  return {
    id: row.id,
    name: row.name,
    authorId: row.authorId,
    imageUrl: row.imageUrl,
    prepTime: row.prepTime,
    cookTime: row.cookTime,
    activeTime: row.activeTime,
    totalTime: row.totalTime,
    meals: (row.meals ?? []) as Meal[],
    seasons: (row.seasons ?? []) as Season[],
    servings: row.servings,
    difficulty: ((row.difficulty as Difficulty) ?? 'medium') as Difficulty,
    tags: publicTagsOf(row),
    nutritionPerServing:
      row.nutritionPerServing && typeof row.nutritionPerServing.kcal === 'number'
        ? { kcal: row.nutritionPerServing.kcal }
        : null,
    allergens: row.allergens ?? [],
    course: row.course ?? null,
    allergenDoubt: (row.internalTags ?? []).some((t) => t.toLowerCase() === ALLERGEN_DOUBT_TAG),
    ...(isBaseRecipe(row) ? { isBase: true } : {}),
  }
}

/**
 * Catalogue cards for `ids`, in that order, with the reader's hearts — the
 * same card `GET /recipes` lists (used by the collections, PRO-374). The
 * caller has already checked the ids are visible.
 */
export async function recipeCardsByIds(ids: string[], userId: string | undefined): Promise<RecipeCard[]> {
  if (ids.length === 0) return []
  const rows = (await db.select().from(recipes).where(inArray(recipes.id, ids))) as RecipeRow[]
  const byId = new Map(rows.map((r) => [r.id, r]))
  const marks = await readerMarksOf(userId, ids)
  return ids
    .map((id) => byId.get(id))
    .filter((r): r is RecipeRow => r != null)
    .map((r) => ({ ...toCard(r), ...marks(r.id) }))
}

interface IngredientRow {
  id: string
  recipeId: string
  ingredientId: string
  ingredientName: string
  /** The catalogue row's stored tags (PRO-1538: `effectiveAllergens`). */
  ingredientAllergenTags: string[] | null
  section: string | null
  quantity: number
  unit: string
  optional: boolean
  note: string | null
  displayOrder: number
  displayQuantity: number | null
  displayUnit: string | null
}

interface StepRow {
  id: string
  recipeId: string
  index: number
  text: string
  durationMin: number | null
  temperature: number | null
  technique: string | null
  ingredientRefs: string[] | null
}

function toRecipeIngredient(row: IngredientRow): RecipeIngredient {
  const out: RecipeIngredient = {
    id: row.id,
    ingredientId: row.ingredientId,
    ingredientName: row.ingredientName,
    quantity: row.quantity,
    unit: row.unit as Unit,
    optional: row.optional,
    displayOrder: row.displayOrder,
  }
  if (row.section != null) out.section = row.section
  if (row.note != null) out.note = row.note
  if (row.displayQuantity != null) out.displayQuantity = row.displayQuantity
  if (row.displayUnit != null) out.displayUnit = row.displayUnit
  return out
}

function toRecipeStep(row: StepRow): RecipeStep {
  const out: RecipeStep = {
    index: row.index,
    text: row.text,
    ingredientRefs: row.ingredientRefs ?? [],
  }
  if (row.durationMin != null) out.durationMin = row.durationMin
  if (row.temperature != null) out.temperature = row.temperature
  if (row.technique != null) out.technique = row.technique
  return out
}

/** Build the public detail Recipe payload (always strips internalTags/notes/tips/...). */
function toDetailRecipe(
  row: RecipeRow,
  ings: IngredientRow[],
  steps: StepRow[],
): Recipe {
  const recipeIngredients = [...ings]
    .sort((a, b) => a.displayOrder - b.displayOrder)
    .map(toRecipeIngredient)
  const recipeSteps = [...steps]
    .sort((a, b) => a.index - b.index)
    .map(toRecipeStep)

  const detail: Recipe = {
    id: row.id,
    name: row.name,
    authorId: row.authorId,
    imageUrl: row.imageUrl ?? null,
    servings: row.servings,
    servingsConfidence: row.servingsConfidence ?? 'explicit',
    difficulty: ((row.difficulty as Difficulty) ?? 'medium') as Difficulty,
    meals: (row.meals ?? []) as Meal[],
    seasons: (row.seasons ?? []) as Season[],
    // Three-state fit maps. Legacy rows (created before migration 0024)
    // have null in the column — fall back to "every listed entry is
    // 'perfect'" so the matcher and UI see consistent shape regardless of
    // when the recipe was authored. Re-saving the recipe overwrites with
    // the user-chosen values.
    mealFit: (row.mealFit as Record<string, 'mid' | 'perfect'> | null) ??
      Object.fromEntries(((row.meals ?? []) as string[]).map((m) => [m, 'perfect'])),
    seasonFit: (row.seasonFit as Record<string, 'mid' | 'perfect'> | null) ??
      Object.fromEntries(((row.seasons ?? []) as string[]).map((s) => [s, 'perfect'])),
    frequency: row.frequency ?? null,
    equipment: row.equipment ?? [],
    // Stored union + what the ingredient names say today (PRO-61): fixes
    // stale unions like «Harina de fuerza» without gluten, with no DB write.
    // PRO-1538: with each row's stored tags, a `lactosa` only «Leche sin
    // lactosa» put there reads `leche`.
    allergens: effectiveAllergens(row.allergens, ings.map((i) => i.ingredientName), ings.map((i) => i.ingredientAllergenTags)),
    // PRO-1407: what depends on the brand («Revisa la etiqueta» on the ficha).
    allergenDoubts: recipeAllergenDoubts(row.allergens, ings.map((i) => i.ingredientName), ings.map((i) => i.ingredientAllergenTags)),
    nutritionPerServing: row.nutritionPerServing ?? null,
    nutritionIncomplete: row.nutritionIncomplete === true,
    tags: publicTagsOf(row),
    internalTags: [], // never leak internalTags in public payload
    ingredients: recipeIngredients,
    steps: recipeSteps,
    createdAt: row.createdAt ?? new Date(0),
    updatedAt: row.updatedAt ?? new Date(0),
  }

  if (row.yieldText != null) detail.yieldText = row.yieldText
  if (row.prepTime != null) detail.prepTime = row.prepTime
  if (row.cookTime != null) detail.cookTime = row.cookTime
  if (row.activeTime != null) detail.activeTime = row.activeTime
  if (row.totalTime != null) detail.totalTime = row.totalTime
  if (row.sourceUrl != null) detail.sourceUrl = row.sourceUrl
  if (row.sourceType != null) detail.sourceType = row.sourceType as SourceType
  // D-067: where a catalogue recipe comes from («Receta de la Yaya»,
  // «Inspirada en…»). Only this line — never the rest of catalog_source
  // (file, batch, audit notes).
  detail.sourceCredit = catalogSourceCredit(row.catalogSource)
  // PRO-1077: a book recipe stays out of search engines until Legal's OK.
  if (isBookRecipe(row.catalogSource)) detail.fromBook = true
  if (row.advancePrep?.length) detail.advancePrep = row.advancePrep
  // PRO-372: the ficha's «Se puede congelar» / «Aguanta N días en nevera» seals.
  if (row.freezable != null) detail.freezable = row.freezable
  if (row.fridgeDays != null) detail.fridgeDays = row.fridgeDays
  // D-1028: «Y si tienes más tiempo…», public like the rest of the ficha.
  if (row.moreTime?.trim()) detail.moreTime = row.moreTime
  // notes/tips/substitutions/storage are intentionally NOT exposed on the
  // public detail payload — see spec "Tag Visibility" / "Display Constraints".

  return detail
}

/**
 * PRO-1259: what only the author and admins see on the detail — the texts
 * and the course «Editar receta» loads so a save doesn't drop them.
 */
function withEditorFields(recipe: Recipe, row: RecipeRow): Recipe {
  const out: Recipe = { ...recipe, course: (row.course as Course | null) ?? null }
  if (row.notes != null) out.notes = row.notes
  if (row.tips != null) out.tips = row.tips
  if (row.substitutions != null) out.substitutions = row.substitutions
  if (row.storage != null) out.storage = row.storage
  // PRO-1116: what the reviewer found on the last save («Revisa: …»).
  if (row.reviewNotes?.length) out.reviewNotes = row.reviewNotes
  return out
}

// ─── DB read helpers ──────────────────────────────────────────────

async function fetchIngredientsForRecipes(recipeIds: string[]): Promise<IngredientRow[]> {
  if (recipeIds.length === 0) return []
  const rows = await db
    .select({
      id: recipeIngredients.id,
      recipeId: recipeIngredients.recipeId,
      ingredientId: recipeIngredients.ingredientId,
      ingredientName: ingredients.name,
      ingredientAllergenTags: ingredients.allergenTags,
      section: recipeIngredients.section,
      quantity: recipeIngredients.quantity,
      unit: recipeIngredients.unit,
      optional: recipeIngredients.optional,
      note: recipeIngredients.note,
      displayOrder: recipeIngredients.displayOrder,
      displayQuantity: recipeIngredients.displayQuantity,
      displayUnit: recipeIngredients.displayUnit,
    })
    .from(recipeIngredients)
    .innerJoin(ingredients, eq(recipeIngredients.ingredientId, ingredients.id))
    .where(inArray(recipeIngredients.recipeId, recipeIds))
    .orderBy(asc(recipeIngredients.displayOrder))
  return rows
}

async function fetchStepsForRecipes(recipeIds: string[]): Promise<StepRow[]> {
  if (recipeIds.length === 0) return []
  const rows = await db
    .select({
      id: recipeSteps.id,
      recipeId: recipeSteps.recipeId,
      index: recipeSteps.index,
      text: recipeSteps.text,
      durationMin: recipeSteps.durationMin,
      temperature: recipeSteps.temperature,
      technique: recipeSteps.technique,
      ingredientRefs: recipeSteps.ingredientRefs,
    })
    .from(recipeSteps)
    .where(inArray(recipeSteps.recipeId, recipeIds))
    .orderBy(asc(recipeSteps.index))
  return rows
}

async function fetchRecipeById(id: string): Promise<RecipeRow | null> {
  const [row] = await db.select().from(recipes).where(eq(recipes.id, id)).limit(1)
  return (row as RecipeRow | undefined) ?? null
}

// ─── Routes ───────────────────────────────────────────────────────

// GET /recipes — list with filters; returns lightweight cards per spec.
// Public catalogue: anonymous callers (no Bearer token) see ONLY system
// recipes (`authorId IS NULL`). Authenticated callers keep the existing
// behaviour and see the full catalogue — the frontend then segments by
// scope (todas / Mis recetas / Selección Mimoia) per spec.
router.get('/recipes', optionalAuthMiddleware, async (req: AuthRequest, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page as string) || 1)
    const perPage = Math.min(100, Math.max(1, parseInt(req.query.perPage as string) || 20))
    const meal = req.query.meal as string | undefined
    const season = req.query.season as string | undefined
    const search = req.query.search as string | undefined
    const maxTimeRaw = req.query.maxTime as string | undefined
    const maxTime = maxTimeRaw != null ? parseInt(maxTimeRaw) : null
    // PR 8B-2: filter by custom-tag — only for authed callers (anonymous
    // catalogue has no household scope). Accepts a single ?customTag=
    // or repeated ?customTag=a&customTag=b (intersection).
    const rawCustomTags = req.query.customTag
    const customTagsList = Array.isArray(rawCustomTags)
      ? (rawCustomTags as unknown[])
      : rawCustomTags != null
        ? [rawCustomTags as unknown]
        : []
    const customTags = sanitizeCustomTags(customTagsList)
    // ?fitsMe=1 (PRO-61): hide recipes that break the caller's allergies or
    // diet (profile + memory; ingredient dislikes are not applied — an explicit
    // pick may override a dislike, never an allergy — but a dislike that names
    // the dish is, PRO-1142). Used by the menu's «Elegir otra receta» picker.
    // Anonymous callers: ignored.
    const fitsMe = req.query.fitsMe === '1' || req.query.fitsMe === 'true'
    // ?mine=1 (PRO-299): only the caller's own recipes («Mis recetas»). The
    // web used to filter the first page of the whole catalogue, where the
    // newest copies come last, so one could be missing. Anonymous: nothing.
    const mine = req.query.mine === '1' || req.query.mine === 'true'
    const offset = (page - 1) * perPage

    const conditions = []
    // Catalogue drafts (PRO-154) never list, not even for admins.
    conditions.push(eq(recipes.status, PUBLISHED))
    // Visibility rules:
    //   - Anonymous: system recipes only.
    //   - Authenticated user (incl. admin): system recipes + their own.
    //     Other users' recipes are NEVER returned through this listing.
    //   - If the user has a personal copy of a system recipe (back-ref via
    //     `copied_from_recipe_id`), hide the original so the catalogue
    //     doesn't show two entries for the same dish.
    if (!req.userId) {
      conditions.push(isNull(recipes.authorId))
    } else {
      conditions.push(
        sql`(${recipes.authorId} IS NULL OR ${recipes.authorId} = ${req.userId})`,
      )
      conditions.push(sql`NOT EXISTS (
        SELECT 1 FROM ${recipes} AS copy
        WHERE copy.author_id = ${req.userId}
          AND copy.copied_from_recipe_id = ${recipes.id}
      )`)
    }
    if (mine) conditions.push(req.userId ? eq(recipes.authorId, req.userId) : sql`FALSE`)
    if (meal) conditions.push(arrayContains(recipes.meals, [meal]))
    if (season) conditions.push(arrayContains(recipes.seasons, [season]))
    // Search (2026-11-25): each word, any order, no accents or case (services/recipeSearch.ts).
    const searchWhere = typeof search === 'string' ? recipeNameSearch(search) : null
    if (searchWhere) conditions.push(searchWhere)
    // ?dishType=<clave> (PRO-1175): the type chips of the menu's picker
    // («Legumbres», «Cremas y sopas»…), `recipes.dish_types` (D-182). An
    // unknown key is ignored.
    const dishType = req.query.dishType
    if (isDishType(dishType)) conditions.push(arrayContains(recipes.dishTypes, [dishType]))
    // ?ingredient=<nombre> (PRO-375, «Este mes»): recipes with that
    // ingredient, by normalised name (a calendar product takes its terms:
    // «setas» → champiñón, boletus…).
    const ingredientName = typeof req.query.ingredient === 'string' ? req.query.ingredient.trim() : ''
    if (ingredientName) {
      const ids = await ingredientIdsNamed(ingredientName)
      conditions.push(
        ids.length > 0
          ? inArray(recipes.id, db.selectDistinct({ id: recipeIngredients.recipeId }).from(recipeIngredients).where(inArray(recipeIngredients.ingredientId, ids)))
          : sql`FALSE`,
      )
    }
    if (maxTime != null && Number.isFinite(maxTime) && maxTime > 0) {
      conditions.push(sql`coalesce(${recipes.totalTime}, 999999) <= ${maxTime}`)
    }
    if (req.userId && customTags.length > 0) {
      const householdId = await getPrimaryHouseholdId(req.userId)
      if (householdId) {
        // Inner-join semantics via a correlated subquery: keep recipes
        // whose recipe_notes row in this household contains every
        // requested tag. We hand-build the ARRAY[...] literal so each
        // entry is a bound parameter (sql tag would otherwise serialize
        // the JS array as a single string and Postgres throws
        // "malformed array literal").
        const tagsArr = sql`ARRAY[${sql.join(customTags.map((t) => sql`${t}`), sql`, `)}]::text[]`
        conditions.push(sql`EXISTS (
          SELECT 1 FROM ${recipeNotes}
          WHERE ${recipeNotes.recipeId} = ${recipes.id}
            AND ${recipeNotes.householdId} = ${householdId}
            AND ${recipeNotes.customTags} @> ${tagsArr}
        )`)
      } else {
        // No household, no tags can match — return empty result.
        conditions.push(sql`FALSE`)
      }
    }
    if (req.userId && fitsMe) {
      const { restrictions, dislikes: own } = await loadUserRestrictions(req.userId, db)
      // PRO-1142: and the dishes a dislike of the household names, unless a
      // «Me apetece» came after it.
      const { dislikes } = withFichaFilters({ dislikes: own, availableEquipment: undefined }, await loadFichaMenuConstraints(req.userId, { db }))
      if (restrictions.length > 0 || dislikes.length > 0) {
        const pool = await loadMatchableRecipes(req.userId, db)
        const excluded = [...recipeIdsBreakingRestrictions(pool, restrictions), ...recipeIdsNamedByDislikes(pool, dislikes)]
        if (excluded.length > 0) conditions.push(notInArray(recipes.id, excluded))
      }
    }
    // Retired catalogue recipes (PRO-140) never list; they still open by id.
    conditions.push(sql`NOT (${recipes.authorId} IS NULL AND ${RETIRED_RECIPE_TAG} = ANY(coalesce(${recipes.internalTags}, ARRAY[]::text[])))`)
    // PRO-1341 (D-1033): bases (salsas, caldos…) aren't dishes to pick: they
    // show only when searching («bechamel») and in «Bases y salsas».
    if (!searchWhere) conditions.push(sql`NOT (${BASE_RECIPE_TAG} = ANY(coalesce(${recipes.tags}, ARRAY[]::text[]) || coalesce(${recipes.internalTags}, ARRAY[]::text[])))`)
    const where = conditions.length > 0 ? and(...conditions) : undefined

    // Order (PRO-140, services/recipeCatalogOrder.ts): households with it in
    // favourites, then Miguel's featured list, then oldest first. The
    // catalogue is small, so the order is computed over the matching ids and
    // only the page's rows are loaded.
    const orderRows = (await db
      .select({
        id: recipes.id,
        name: recipes.name,
        createdAt: recipes.createdAt,
        // Raw, table-qualified SQL: drizzle prints bare column names in a
        // one-table select, and a bare "id" would bind to user_favorites.
        favoriteHouseholds: sql<number>`(SELECT count(DISTINCT coalesce(uf.household_id, uf.user_id)) FROM user_favorites uf WHERE uf.recipe_id = "recipes"."id")::int`,
      })
      .from(recipes)
      .where(where)) as CatalogOrderRow[]
    const total = orderRows.length
    const sorted = sortCatalog(orderRows.map((r) => ({ ...r, favoriteHouseholds: Number(r.favoriteHouseholds) })))
    // With a search, names that start with a searched word first (stable: the catalogue order stays inside each group).
    if (searchWhere) sorted.sort((a, b) => recipeSearchRank(a.name, search!) - recipeSearchRank(b.name, search!))
    const pageIds = sorted
      .slice(offset, offset + perPage)
      .map((r) => r.id)

    const pageRows = pageIds.length
      ? ((await db.select().from(recipes).where(inArray(recipes.id, pageIds))) as RecipeRow[])
      : []
    const byId = new Map(pageRows.map((r) => [r.id, r]))
    const rows = pageIds.map((id) => byId.get(id)).filter((r): r is RecipeRow => r != null)

    // The reader's own hearts, so a card shows its favourite after a reload.
    // And their household's «Lo cocináis» (`repertoire`).
    const marks = await readerMarksOf(req.userId, rows.map((r) => r.id))
    const cards = rows.map((r) => ({ ...toCard(r), ...marks(r.id) }))

    res.set('X-Total-Count', String(total))
    res.json(cards)
  } catch (err) {
    console.error('List recipes error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// GET /recipes/seasonal-produce[?month=1-12] — «Este mes» (PRO-375): the
// calendar's products of the month (Madrid by default; the web sends its own)
// used by at least 3 published catalogue recipes, with how many. Public.
// **Must be declared before `/recipes/:id`.**
router.get('/recipes/seasonal-produce', async (req, res) => {
  try {
    const raw = parseInt(String(req.query.month ?? ''), 10)
    const month = raw >= 1 && raw <= 12 ? raw : madridMonth()
    res.json(await loadSeasonalProduce(month))
  } catch (err) {
    console.error('GET /recipes/seasonal-produce error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// GET /recipes/sitemap — the catalogue recipes `sitemap.xml` lists (PRO-1077):
// published Mimoia recipes without the book ones (D-104), `[{ id, name, updatedAt }]`.
// Public. **Must be declared before `/recipes/:id`.**
router.get('/recipes/sitemap', async (_req, res) => {
  try {
    res.json(await loadSitemapRecipes())
  } catch (err) {
    console.error('GET /recipes/sitemap error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// GET /recipes/with-what-i-have?ingredient=<id>[&ingredient=<id>…] — «Con lo
// que tengo» (PRO-31). Auth-only. 1–3 catalogue ingredient ids → visible
// recipes (catalogue + the household's own) that use them, ranked by how many
// they use, each with what's missing (basics and optional ones never count).
// Allergies, diet and dislikes filter like the assistant's suggest_recipes.
// **Must be declared before `/recipes/:id`.**
router.get('/recipes/with-what-i-have', authMiddleware, async (req: AuthRequest, res) => {
  try {
    const raw = req.query.ingredient
    const ids = (Array.isArray(raw) ? raw : raw != null ? [raw] : [])
      .map((v) => String(v).trim())
      .filter((v) => /^[0-9a-f-]{36}$/i.test(v))
    if (ids.length === 0) {
      res.status(400).json({ error: 'Elige al menos un ingrediente' })
      return
    }
    if (new Set(ids).size > MAX_CHOSEN_INGREDIENTS) {
      res.status(400).json({ error: `Elige como mucho ${MAX_CHOSEN_INGREDIENTS} ingredientes` })
      return
    }
    const chosen = await chosenFromIds(ids)
    const hits = await findRecipesWithWhatIHave(req.userId!, chosen)
    res.json(hits.map((h) => ({ ...toCard(h.recipe.row as RecipeRow), uses: h.uses, missing: h.missing })))
  } catch (err) {
    console.error('GET /recipes/with-what-i-have error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// GET /recipes/:id — single recipe with full ingredients + steps; optional ?servings=N scaling.
// Anonymous callers can only fetch system recipes (`authorId IS NULL`);
// requesting another user's recipe returns 404 (same shape as "not found"
// so we don't leak the existence of private recipes).
router.get('/recipes/:id', resolveRecipeRef(), optionalAuthMiddleware, async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id)
    const row = await fetchRecipeById(id)
    if (!row) {
      res.status(404).json({ error: 'Recipe not found' })
      return
    }
    // User recipes: only the author and their household (404, not 403, so we
    // don't confirm that a private recipe exists).
    if (!(await canViewRecipe(req.userId, row.authorId))) {
      res.status(404).json({ error: 'Recipe not found' })
      return
    }
    // A catalogue draft (PRO-154) opens only for an admin (the review sample)
    // or the «revisora» of La mesa de la Yaya (D-1045).
    if (isHiddenDraft(row, canOpenDrafts(req.user?.role))) {
      res.status(404).json({ error: 'Recipe not found' })
      return
    }
    // First time a catalogue recipe without a photo is opened → make it.
    requestCatalogPhotos([row])

    const [ings, steps] = await Promise.all([
      fetchIngredientsForRecipes([id]),
      fetchStepsForRecipes([id]),
    ])

    const isEditor = !!req.userId && (row.authorId === req.userId || req.user?.role === 'admin')
    const recipe = isEditor ? withEditorFields(toDetailRecipe(row, ings, steps), row) : toDetailRecipe(row, ings, steps)
    // PRO-373: «Usa: Sofrito (2 raciones)», with a link to each base;
    // PRO-1341: with «la hago» / «la compro» for the reader's household.
    const viewer = {
      userId: req.userId,
      isAdmin: req.user?.role === 'admin',
      householdId: req.userId ? await getPrimaryHouseholdId(req.userId) : null,
    }
    const bases = await loadRecipeBaseUses(id, viewer)
    // PRO-1342: a linked side is «Acompáñalo con…», not a base («Usa: …»).
    const sides = await loadRecipeSideUses(id, viewer)
    const sideIds = new Set(sides.map((s) => s.id))
    const plainBases = bases.filter((b) => !sideIds.has(b.id))
    if (plainBases.length > 0) recipe.bases = plainBases
    if (sides.length > 0) recipe.sides = sides
    // PRO-1341: a base's ficha — «la usan N platos», a batch, «Si no la haces».
    if (isBaseRecipe(row)) recipe.baseInfo = await loadBaseInfo(row, viewer)
    // The reader's heart (it was never sent, so the button looked dead: it
    // saved the favourite and the refetch said «not favourite» again).
    // And the household's «Lo cocináis» (`repertoire`, «Lo cocinamos en casa» changes it).
    if (req.userId) Object.assign(recipe, (await readerMarksOf(req.userId, [id]))(id))
    // "¿Se puede comprar?" — for whoever can fix the recipe.
    if (isEditor) {
      recipe.shoppingIssues = recipeShoppingIssues(
        ings.map((i) => ({ id: i.id, name: i.ingredientName, quantity: i.quantity, unit: i.unit as Unit, note: i.note, optional: i.optional })),
      )
    }

    // PRO-196: a coeliac household is told to pick gluten-free cured meats.
    // PRO-1362: and a stock offered in a line's note («Agua · o caldo de pollo»).
    // PRO-1072: a vegetarian household is told to check the rennet of a parmesano.
    if (req.userId) {
      const { restrictions } = await loadUserRestrictions(req.userId, db)
      const lines = ings.map((i) => ({ name: i.ingredientName, note: i.note }))
      const notices = [
        ...recipeDietNotices(lines, isCoeliacHousehold(restrictions)),
        ...rennetNotices(lines, isVegetarianHousehold(restrictions)),
        // PRO-1583: a stock, sauce or blend a step names and the lines don't list.
        ...hiddenIngredientNotices(
          unlistedHiddenIngredients(steps.map((s) => s.text ?? ''), lines, row.name),
          compileRestrictions(restrictions).allergens,
        ),
      ]
      if (notices.length > 0) recipe.dietNotices = notices
      // PRO-1582: a baby «sin sal» at home → «Aparta la ración de Leo» before the first salt.
      const babies = babiesWithoutSalt(await loadHouseholdFicha(req.userId).catch(() => null), restrictions)
      if (babies.length > 0) recipe.steps = withBabySaltStep(recipe.steps, babies)
    }

    const servingsParam = req.query.servings
    const target = servingsParam != null ? parseInt(String(servingsParam)) : null
    if (
      target != null &&
      Number.isFinite(target) &&
      target > 0 &&
      target !== recipe.servings
    ) {
      const scaled = scaleRecipe(recipe, target)
      // PRO-1341: the base's grams follow the dish's servings.
      const factor = target / recipe.servings
      if (scaled.bases) scaled.bases = scaled.bases.map((b) => (b.amount != null ? { ...b, amount: Math.round(b.amount * factor) } : b))
      // PRO-1342: the side is one serving per person, so it follows the dish.
      if (scaled.sides) scaled.sides = scaled.sides.map((s) => ({ ...s, servings: Math.round(((s.servings * target) / recipe.servings) * 10) / 10 }))
      res.json({ ...scaled, scaledFrom: scaled.scaledFrom })
      return
    }

    res.json(recipe)
  } catch (err) {
    console.error('Get recipe error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// PUT /recipes/:id/side { skip: boolean } — PRO-1342 (D-1033): «Sin
// acompañamiento» for this dish in the reader's household (`household_buy_prefs`,
// `side:<dish id>`), or back with it. The shopping list follows it.
router.put('/recipes/:id/side', requireRecipeId(), authMiddleware, async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id)
    const row = await fetchRecipeById(id)
    if (!row || !(await canViewRecipe(req.userId, row.authorId)) || isHiddenDraft(row, req.user?.role === 'admin')) {
      res.status(404).json({ error: 'Recipe not found' })
      return
    }
    const skip = req.body?.skip
    if (typeof skip !== 'boolean') {
      res.status(400).json({ error: 'Di si lo quieres con acompañamiento o sin él.', code: 'INVALID_CHOICE' })
      return
    }
    const householdId = await getPrimaryHouseholdId(req.userId!)
    if (!householdId) {
      res.status(400).json({ error: 'No tienes casa todavía.', code: 'NO_HOUSEHOLD' })
      return
    }
    await setSideSkipped(householdId, id, skip)
    res.json({ skip })
  } catch (err) {
    console.error('PUT /recipes/:id/side error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// PUT /recipes/:id/base-choice { choice: 'make' | 'buy', from?: 'ficha' | 'mimo' }
// — PRO-1341 (D-1033): the household's «la hago» / «la compro» for this base,
// for all its dishes (`household_buy_prefs`, `base:<id>`); the shopping list
// follows it. A «solo casera» base or one without «Si no la haces» only takes
// «la hago» (400 BASE_NOT_BUYABLE). Counted as `base_choice_set`.
router.put('/recipes/:id/base-choice', requireRecipeId(), authMiddleware, async (req: AuthRequest, res) => {
  try {
    const id = String(req.params.id)
    const row = await fetchRecipeById(id)
    if (!row || !(await canViewRecipe(req.userId, row.authorId)) || isHiddenDraft(row, req.user?.role === 'admin')) {
      res.status(404).json({ error: 'Recipe not found' })
      return
    }
    const choice = req.body?.choice
    const problem = baseChoiceProblem({ homeMadeOnly: !!row.baseHomeMadeOnly, hasProduct: !!row.baseBought?.ingredientId }, choice)
    if (problem === 'eleccion') {
      res.status(400).json({ error: 'Elige «la hago» o «la compro».', code: 'INVALID_CHOICE' })
      return
    }
    if (problem) {
      res.status(400).json({
        error: problem === 'solo_casera' ? `${row.name} se hace siempre en casa.` : `${row.name} no se vende hecha: solo «la hago».`,
        code: 'BASE_NOT_BUYABLE',
      })
      return
    }
    const householdId = await getPrimaryHouseholdId(req.userId!)
    if (!householdId) {
      res.status(400).json({ error: 'No tienes casa todavía.', code: 'NO_HOUSEHOLD' })
      return
    }
    await setBaseChoice(householdId, id, choice)
    const from = req.body?.from === 'mimo' || isInternalCall(req) ? 'mimo' : 'ficha'
    trackEvent('base_choice_set', { userId: req.userId, householdId, channel: requestChannel(req), props: { base: baseSlug(row.name), choice, from } })
    res.json({ choice })
  } catch (err) {
    console.error('PUT /recipes/:id/base-choice error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Importing recipes (a photo, a link) isn't in the Gratis plan (PRO-385, D-158).
const paidPlanForImports = requirePaidPlan({ message: PLAN_GRATIS_IMPORTS_MESSAGE })

// POST /recipes/extract-from-image — extract from photo (auth required).
router.post(
  '/recipes/extract-from-image',
  authMiddleware,
  paidPlanForImports,
  requireSpendCapacity(),
  upload.single('image'),
  async (req: AuthRequest, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'No se ha proporcionado ninguna imagen' })
        return
      }

      const provider = new AnthropicProvider()
      // multer's stream callbacks drop authMiddleware's cost context; re-enter
      // it so the vision call is billed to this user in the cost ledger.
      const file = req.file
      const extracted = await runWithCostUser(req.userId ?? null, () =>
        extractRecipeFromImage(provider, file.buffer, file.mimetype),
      )

      // Return the extracted draft so the user can review and adjust before
      // persisting through POST /recipes. Auto-persisting here would skip the
      // human-in-the-loop step and ship lint warnings the user never saw.
      res.json(extracted)
    } catch (err: any) {
      console.error('Extract recipe from image error:', err)

      if (err.message?.includes('No se pudo identificar')) {
        res.status(422).json({ error: err.message })
        return
      }
      if (err.status === 429) {
        res.status(429).json({ error: 'Demasiadas peticiones. Intenta en un momento.' })
        return
      }
      if (err.message?.includes('ANTHROPIC_API_KEY')) {
        res.status(503).json({ error: 'Servicio de IA no disponible' })
        return
      }

      res.status(500).json({ error: 'Error al analizar la imagen' })
    }
  },
)

// POST /recipes/extract-from-url — extract from a YouTube video or article URL (auth required).
// `asSystem: true` (admin-only) lands the recipe in the curated Mimoia catalogue
// (`authorId = null`, `internalTags` includes `compartida`) so it shows up
// under "Selección Mimoia" on /recipes and in the public catalogue (/recipes signed out).
// Non-admins requesting asSystem get 403.
const extractFromUrlSchema = z.object({
  url: z.string().url(),
  asSystem: z.boolean().optional(),
})

router.post(
  '/recipes/extract-from-url',
  authMiddleware,
  paidPlanForImports,
  requireSpendCapacity(),
  async (req: AuthRequest, res) => {
    try {
      const parsed = extractFromUrlSchema.safeParse(req.body)
      if (!parsed.success) {
        res.status(400).json({ error: 'URL inválida' })
        return
      }
      const { url, asSystem } = parsed.data

      if (asSystem && req.user?.role !== 'admin') {
        res.status(403).json({
          error: 'Sólo los administradores pueden añadir al catálogo Mimoia.',
          code: 'NOT_ADMIN',
        })
        return
      }

      const provider = new AnthropicProvider()
      const extracted = await extractRecipeFromUrl(url, { provider })

      // System imports get the `compartida` flag so the existing
      // `publicTagsOf` filter hides it from cards (matches the seed pipeline
      // convention). `from-url` + `auto-extracted` mark provenance regardless
      // of catalogue scope.
      const result = await saveExtractedRecipe(extracted, {
        // asSystem: persist as a curated Mimoia recipe (authorId = null) so it
        // surfaces in the public catalogue and under "Selección Mimoia" on /recipes.
        authorId: asSystem ? null : req.userId!,
        internalTags: asSystem
          ? ['compartida', 'auto-extracted', 'from-url']
          : ['auto-extracted', 'from-url'],
        sourceUrl: url,
      })
      if (!result.ok) {
        res.status(422).json({
          errors: result.errors,
          warnings: result.warnings,
          extracted,
        })
        return
      }

      const newRow = await fetchRecipeById(result.recipeId)
      if (!newRow) {
        res.status(500).json({ error: 'Persisted recipe not retrievable' })
        return
      }
      const [ings, steps] = await Promise.all([
        fetchIngredientsForRecipes([result.recipeId]),
        fetchStepsForRecipes([result.recipeId]),
      ])
      res.status(201).json({
        recipe: toDetailRecipe(newRow, ings, steps),
        warnings: result.warnings,
      })
    } catch (err: any) {
      console.error('Extract recipe from URL error:', err)

      // Instagram / TikTok post whose caption doesn't hold the recipe, or a
      // page we aren't let in to read: plan B is a screenshot (photo
      // import). Same sentence as WhatsApp.
      if (err instanceof NeedsScreenshotError) {
        res.status(422).json({ error: err.message, code: 'NEEDS_SCREENSHOT' })
        return
      }
      if (err instanceof NotARecipeError) {
        res.status(422).json({
          error: 'Esta URL no parece contener una receta cocinable.',
          reason: err.reason,
          isRecipe: false,
        })
        return
      }
      if (err instanceof NoExtractableContentError) {
        res.status(422).json({ error: err.message })
        return
      }
      // SSRF guard (services/net/publicFetch.ts): localhost, private ranges…
      if (err instanceof UnsafeUrlError) {
        res.status(400).json({ error: err.message })
        return
      }
      if (err instanceof PageFetchError) {
        res.status(422).json({ error: err.message })
        return
      }
      if (err.status === 429) {
        res.status(429).json({ error: 'Demasiadas peticiones. Intenta en un momento.' })
        return
      }
      if (err.message?.includes('ANTHROPIC_API_KEY')) {
        res.status(503).json({ error: 'Servicio de IA no disponible' })
        return
      }
      if (err.message?.includes('descargar la página')) {
        res.status(502).json({ error: err.message })
        return
      }

      res.status(500).json({ error: 'Error al procesar la URL' })
    }
  },
)

// POST /recipes — create user recipe (auth required, lint-validated).
// `?force=1` (or body `force: true`) downgrades lint errors to warnings,
// persists the recipe, and returns it with `warnings` on the response; they
// stay on the recipe as `reviewNotes`. The web always sends it (PRO-1116: a
// finding never stops the save) with `?askDiet=1` on the first try: a step
// naming meat, fish, shellfish or an allergen not listed answers 422 with
// those questions only; «Guardar así» sends it again without `askDiet`.
/**
 * PRO-1114: a recipe written without times gets them from its steps, like
 * Mimo's `create_recipe` (PRO-308), marked as estimated — without minutes
 * the menu can't respect the time a household has to cook. A time given
 * (preparación or cocción) is kept as it is.
 */
export function withEstimatedTimes<T extends Pick<RecipeWriteInput, 'prepTime' | 'cookTime' | 'activeTime' | 'steps' | 'internalTags'>>(
  body: T,
): T {
  const given = [body.prepTime, body.cookTime].some((n) => typeof n === 'number' && n > 0)
  if (given) return body
  const t = estimateRecipeTimes({}, (body.steps ?? []).map((s) => s.text))
  if (t.totalTime == null) return body
  const tags = body.internalTags ?? []
  return {
    ...body,
    prepTime: t.prepTime,
    cookTime: t.cookTime,
    activeTime: t.activeTime,
    internalTags: tags.includes(TIMES_ESTIMATED_TAG) ? tags : [...tags, TIMES_ESTIMATED_TAG],
  }
}

router.post(
  '/recipes',
  authMiddleware,
  validate(createRecipeSchema),
  async (req: AuthRequest, res) => {
    try {
      const body = withEstimatedTimes(req.body as RecipeWriteInput)
      const force = req.query.force === '1' || (req.body && (req.body as { force?: unknown }).force === true)
      const result = await persistRecipe(body, {
        authorId: req.userId!,
        softLint: force,
        askDiet: req.query.askDiet === '1',
      })
      if (!result.ok) {
        res.status(422).json({ errors: result.errors, warnings: result.warnings })
        return
      }

      const newRow = await fetchRecipeById(result.recipeId)
      if (!newRow) {
        res.status(500).json({ error: 'Persisted recipe not retrievable' })
        return
      }
      const [ings, steps] = await Promise.all([
        fetchIngredientsForRecipes([result.recipeId]),
        fetchStepsForRecipes([result.recipeId]),
      ])
      // Surface the soft-lint warnings so the client can show them on the
      // detail page or via a banner even after a successful save.
      const warnings = result.warnings.map((w) => ({
        code: w.code,
        message: w.message,
        path: w.path,
      }))
      // No photo (or a pasted external URL) → house-style photo in the background,
      // unless the author is about to upload their own (`?ownPhoto=1`, PRO-145:
      // the form sends the file right after this answers).
      const ownPhoto = req.query.ownPhoto === '1'
      scheduleHouseImage(result.recipeId, req.userId!, { isAdmin: req.user?.role === 'admin', currentUrl: body.imageUrl, ownPhoto })
      res.status(201).json({
        ...toDetailRecipe(newRow, ings, steps),
        warnings,
      })
    } catch (err) {
      console.error('Create recipe error:', err)
      res.status(500).json({ error: 'Internal server error' })
    }
  },
)

// PUT /recipes/:id — update (auth required, author only, lint-validated).
/**
 * What a PUT that leaves a field out keeps from the saved recipe (PRO-1259).
 * The edit form never sends `internalTags` (the public payload strips them:
 * `compartida`, `retirada`, `tiempos-pro284`…) nor `substitutions`,
 * `storage`, `activeTime`…, and a save used to set them to NULL. A field
 * sent (even null or '') wins. Not here: `mealFit` / `seasonFit`, derived
 * from `meals` / `seasons` when absent.
 */
export const KEPT_ON_UPDATE = [
  'notes', 'tips', 'substitutions', 'storage', 'moreTime', 'course',
  'yieldText', 'prepTime', 'cookTime', 'activeTime', 'servingsConfidence', 'difficulty',
  'seasons', 'equipment', 'tags', 'internalTags', 'frequency', 'sourceUrl', 'sourceType',
] as const satisfies ReadonlyArray<keyof RecipeWriteInput>

export function withKeptFields<T extends Partial<RecipeWriteInput>>(
  body: T,
  existing: Partial<Record<(typeof KEPT_ON_UPDATE)[number], unknown>>,
): T {
  const out: Record<string, unknown> = { ...body }
  for (const key of KEPT_ON_UPDATE) {
    if (out[key] === undefined && existing[key] !== undefined) out[key] = existing[key]
  }
  return out as T
}

router.put(
  '/recipes/:id',
  requireRecipeId(),
  authMiddleware,
  validate(updateRecipeSchema),
  async (req: AuthRequest, res) => {
    try {
      const recipeId = String(req.params.id)

      const existing = await fetchRecipeById(recipeId)

      if (!existing) {
        res.status(404).json({ error: 'Recipe not found' })
        return
      }

      // System recipes (authorId === null) and recipes owned by another user
      // are normally read-only — except for admins, who can curate the whole
      // catalogue (fixing typos, adding missing steps to Mimoia recipes, etc.).
      const isAdmin = req.user?.role === 'admin'
      if (existing.authorId === null && !isAdmin) {
        res.status(403).json({ error: 'Forbidden: system recipe' })
        return
      }
      if (existing.authorId !== null && existing.authorId !== req.userId && !isAdmin) {
        res.status(403).json({ error: 'Forbidden: not the author' })
        return
      }

      // updateRecipeSchema is `.partial()`; require enough fields to lint.
      // Pragmatic approach: require a full replacement payload (name + ingredients + steps).
      const body = req.body as Partial<RecipeWriteInput>
      if (
        !body.name ||
        !body.servings ||
        !body.ingredients ||
        !body.steps ||
        !body.meals
      ) {
        res.status(422).json({
          error:
            'PUT requires a complete payload (name, servings, meals, ingredients, steps)',
        })
        return
      }

      // Mirror the POST flow: `?force=1` (or body `force: true`) downgrades
      // lint errors to advisory warnings so the user can save a recipe with
      // out-of-range quantities or unbound step references after one round
      // of feedback. The edit UI shows the warnings as "Avisos" and exposes
      // a "Guardar igualmente" submitter.
      const force =
        req.query.force === '1' ||
        (req.body && (req.body as { force?: unknown }).force === true)
      const result = await persistRecipe(withKeptFields(body, existing) as RecipeWriteInput, {
        authorId: existing.authorId,
        recipeId,
        softLint: force,
        // PRO-1116: the edit form asks too (see POST /recipes).
        askDiet: req.query.askDiet === '1',
        // The edit form doesn't carry the hero image URL — that field is
        // managed out-of-band by the "Regenerar imagen" button (which writes
        // directly to `recipes.image_url`). Without this flag a regular
        // "Guardar cambios" wipes the image on save because input.imageUrl
        // is undefined → null. Author-only edits should always preserve.
        preserveExistingImage: true,
      })
      if (!result.ok) {
        res.status(422).json({ errors: result.errors, warnings: result.warnings })
        return
      }
      // PRO-345: the saved menus with this recipe from today on, against each household's allergies and diet.
      recheckMenusForRecipe(recipeId)

      const newRow = await fetchRecipeById(recipeId)
      if (!newRow) {
        res.status(500).json({ error: 'Updated recipe not retrievable' })
        return
      }
      const [ings, steps] = await Promise.all([
        fetchIngredientsForRecipes([recipeId]),
        fetchStepsForRecipes([recipeId]),
      ])
      res.json(withEditorFields(toDetailRecipe(newRow, ings, steps), newRow))
    } catch (err) {
      console.error('Update recipe error:', err)
      res.status(500).json({ error: 'Internal server error' })
    }
  },
)

// POST /recipes/:id/copy — copy a recipe into the user's catalog (auth required).
// Used to "Hacer mi versión" from the Mimoia system catalog. Creates a new
// `recipes` row with `authorId = req.userId` and clones every
// `recipe_ingredients` and `recipe_steps` row. `step.ingredientRefs` UUIDs
// are remapped from the source rows to the freshly-minted ones so step → ingredient
// links stay valid in the copy. The user can edit the copy freely without
// affecting the source.
router.post('/recipes/:id/copy', requireRecipeId(), authMiddleware, async (req: AuthRequest, res) => {
  try {
    const sourceId = String(req.params.id)

    const [source] = await db
      .select()
      .from(recipes)
      .where(eq(recipes.id, sourceId))
      .limit(1)
    // Only what the caller can open (PRO-1273): another household's private
    // recipe is a 404, like GET /recipes/:id, so the copy can't leak it.
    if (
      !source ||
      isHiddenDraft(source, req.user?.role === 'admin') ||
      !(await canViewRecipe(req.userId, source.authorId))
    ) {
      res.status(404).json({ error: 'Recipe not found' })
      return
    }

    // Refuse silently if the user already owns this very row (we'd dup their
    // own recipe). Copying a recipe of someone in your household is fine — it
    // becomes yours from then on.
    if (source.authorId === req.userId) {
      res.status(409).json({ error: 'Esta receta ya es tuya.' })
      return
    }

    const sourceIngredients = await db
      .select()
      .from(recipeIngredients)
      .where(eq(recipeIngredients.recipeId, sourceId))
      .orderBy(asc(recipeIngredients.displayOrder))

    const sourceSteps = await db
      .select()
      .from(recipeSteps)
      .where(eq(recipeSteps.recipeId, sourceId))
      .orderBy(asc(recipeSteps.index))

    // Pre-mint new ingredient row ids and build the old→new map so we can
    // rewrite `step.ingredientRefs`.
    const ingRowIdMap = new Map<string, string>()
    for (const ing of sourceIngredients) {
      ingRowIdMap.set(ing.id, crypto.randomUUID())
    }

    const baseInternalTags = (source.internalTags ?? []).filter(
      (t) => t !== 'compartida' && t !== 'auto-extracted' && t !== 'from-url',
    )
    baseInternalTags.push('copied-from-catalog')

    const newRecipeId = await db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(recipes)
        .values({
          name: source.name,
          authorId: req.userId!,
          imageUrl: source.imageUrl,
          servings: source.servings,
          yieldText: source.yieldText,
          prepTime: source.prepTime,
          cookTime: source.cookTime,
          activeTime: source.activeTime,
          totalTime: source.totalTime,
          difficulty: source.difficulty ?? 'medium',
          meals: source.meals ?? [],
          seasons: source.seasons ?? [],
          equipment: source.equipment ?? [],
          allergens: source.allergens ?? [],
          notes: source.notes,
          tips: source.tips,
          substitutions: source.substitutions,
          storage: source.storage,
          moreTime: source.moreTime ?? null,
          advancePrep: source.advancePrep ?? [],
          nutritionPerServing: source.nutritionPerServing,
          nutritionIncomplete: source.nutritionIncomplete ?? false,
          dishTypes: source.dishTypes ?? null,
          tags: source.tags ?? [],
          internalTags: baseInternalTags,
          sourceUrl: source.sourceUrl,
          // The COPY's provenance is "manual" (user-owned). The fact that it
          // came from the catalog is captured in `internalTags`.
          sourceType: 'manual',
          // Back-reference to the original — used by the catalogue list to
          // hide the source from this user (they already have their own).
          copiedFromRecipeId: source.id,
        })
        .returning({ id: recipes.id })

      if (sourceIngredients.length > 0) {
        await tx.insert(recipeIngredients).values(
          sourceIngredients.map((ing, i) => ({
            id: ingRowIdMap.get(ing.id)!,
            recipeId: inserted.id,
            ingredientId: ing.ingredientId,
            section: ing.section,
            quantity: ing.quantity,
            unit: ing.unit,
            optional: ing.optional,
            note: ing.note,
            displayOrder: ing.displayOrder ?? i,
            ...ingredientMarksOf(ing),
          })),
        )
      }

      if (sourceSteps.length > 0) {
        await tx.insert(recipeSteps).values(
          sourceSteps.map((s) => ({
            recipeId: inserted.id,
            index: s.index,
            text: s.text,
            durationMin: s.durationMin,
            temperature: s.temperature,
            technique: s.technique,
            ingredientRefs: (s.ingredientRefs ?? []).map(
              (oldId: string) => ingRowIdMap.get(oldId) ?? oldId,
            ),
          })),
        )
      }

      return inserted.id
    })

    const newRow = await fetchRecipeById(newRecipeId)
    if (!newRow) {
      res.status(500).json({ error: 'Copied recipe not retrievable' })
      return
    }
    const [ings, steps] = await Promise.all([
      fetchIngredientsForRecipes([newRecipeId]),
      fetchStepsForRecipes([newRecipeId]),
    ])
    res.status(201).json(toDetailRecipe(newRow, ings, steps))
  } catch (err) {
    console.error('Copy recipe error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// GET /recipes/:id/original-on-menu — for the user's own copy («Hacer mi
// versión»), the meals of the household's menus from this week on that still
// have the original (PRO-1571): the copy's page asks «¿La pongo en tu menú…?».
// 404 when the recipe isn't a copy of the user's.
router.get('/recipes/:id/original-on-menu', requireRecipeId(), authMiddleware, async (req: AuthRequest, res) => {
  try {
    const found = await originalOnMenu(db, req.userId!, String(req.params.id))
    if (!found) {
      res.status(404).json({ error: 'Recipe not found' })
      return
    }
    res.json(found)
  } catch (err) {
    console.error('Original on menu error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// POST /recipes/:id/use-in-menu — the household's menus from this week on move
// from the original to the user's copy, as when Mimo copies a recipe to change
// it (PRO-1571). Returns `{ slots }`, the meals that changed.
router.post('/recipes/:id/use-in-menu', requireRecipeId(), authMiddleware, async (req: AuthRequest, res) => {
  try {
    const recipeId = String(req.params.id)
    const slots = await moveMenusToCopy(db, req.userId!, recipeId)
    if (!slots) {
      res.status(404).json({ error: 'Recipe not found' })
      return
    }
    // The copy may break someone's diet or allergy: re-check, as after an edit.
    if (slots.length > 0) recheckMenusForRecipe(recipeId)
    res.json({ slots })
  } catch (err) {
    console.error('Use copy in menu error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// DELETE /recipes/:id — delete (auth required, author only).
// Cascades to recipe_ingredients and recipe_steps via FK ON DELETE CASCADE.
router.delete('/recipes/:id', requireRecipeId(), authMiddleware, async (req: AuthRequest, res) => {
  try {
    const recipeId = String(req.params.id)

    const [existing] = await db
      .select({ authorId: recipes.authorId })
      .from(recipes)
      .where(eq(recipes.id, recipeId))
      .limit(1)

    if (!existing) {
      res.status(404).json({ error: 'Recipe not found' })
      return
    }

    // Admins can delete any recipe (including system ones); everyone else
    // is restricted to the rows they authored.
    const isAdmin = req.user?.role === 'admin'
    if (existing.authorId === null && !isAdmin) {
      res.status(403).json({ error: 'Forbidden: system recipe' })
      return
    }
    if (existing.authorId !== null && existing.authorId !== req.userId && !isAdmin) {
      res.status(403).json({ error: 'Forbidden: not the author' })
      return
    }

    await db.delete(recipes).where(eq(recipes.id, recipeId))
    // PRO-345: no menu keeps a recipe that no longer exists.
    recheckMenusForRecipe(recipeId)

    res.status(204).send()
  } catch (err) {
    console.error('Delete recipe error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/** Give back an image slot — same conditional shape so it never goes negative. */
async function refundImageQuota(userId: string, monthKey: string): Promise<void> {
  await db.execute(sql`
    UPDATE users SET image_gen_count = GREATEST(image_gen_count - 1, 0)
    WHERE id = ${userId}::uuid AND image_gen_month_key = ${monthKey}
  `)
}

// POST /recipes/:id/regenerate-image — author-only AI hero photo (auth required).
//
// Quota model (per-user, monthly): each user has `image_gen_month_key` (the
// YYYY-MM the count belongs to) and `image_gen_count`. We do a single atomic
// UPDATE that bumps the count only if the user is under the limit for the
// current month — when the month rolls over the count resets to 1 implicitly.
// If the AiKit call fails *after* we bumped the quota, we decrement so the
// failed attempt doesn't burn one of the user's 20 monthly slots.
router.post(
  '/recipes/:id/regenerate-image',
  requireRecipeId(),
  authMiddleware,
  requireSpendCapacity(),
  async (req: AuthRequest, res) => {
    try {
      const recipeId = String(req.params.id)
      const userId = req.userId!

      // 1. Lookup the recipe + verify ownership.
      const [recipe] = await db
        .select({
          id: recipes.id,
          name: recipes.name,
          authorId: recipes.authorId,
          meals: recipes.meals,
        })
        .from(recipes)
        .where(eq(recipes.id, recipeId))
        .limit(1)

      if (!recipe) {
        res.status(404).json({ error: 'Recipe not found' })
        return
      }
      // Authors regenerate their own recipes; admins curate the catalogue
      // (system recipes + others' recipes). Everyone else is rejected.
      const isAdmin = req.user?.role === 'admin'
      if (recipe.authorId !== userId && !isAdmin) {
        res.status(403).json({ error: 'Solo el autor puede regenerar la imagen' })
        return
      }

      if (!imageGenerationConfigured()) {
        res.status(503).json({ error: 'Generación de imágenes no configurada' })
        return
      }

      // 2. Atomic quota bump. Returns the new count if the user was under the
      //    limit; returns no rows if they were already at it (or over).
      const monthKey = new Date().toISOString().slice(0, 7) // 'YYYY-MM'
      const limit = env.IMAGE_GEN_MONTHLY_LIMIT
      const bumped = await db.execute(sql`
        UPDATE users SET
          image_gen_count = CASE
            WHEN image_gen_month_key = ${monthKey} THEN image_gen_count + 1
            ELSE 1
          END,
          image_gen_month_key = ${monthKey}
        WHERE id = ${userId}::uuid AND (
          image_gen_month_key IS DISTINCT FROM ${monthKey}
          OR image_gen_count < ${limit}
        )
        RETURNING image_gen_count
      `)
      const newCount = (bumped.rows[0] as { image_gen_count: number } | undefined)?.image_gen_count
      if (newCount == null) {
        res.status(429).json({
          error: 'Has alcanzado tu límite mensual de imágenes generadas con IA',
          quota: { used: limit, limit, monthKey },
        })
        return
      }

      // 3+4. Describe the plated dish → generate in the house style → vision
      //      check (one more try on a miss) → persist. If anything goes wrong
      //      we refund the quota so the user doesn't lose a slot to it.
      try {
        const dish = await loadDish(recipeId)
        const made = dish ? await makeHouseImage(dish) : null
        if (!made?.png) {
          await refundImageQuota(userId, monthKey)
          res.status(502).json({ error: 'La imagen no ha salido bien. Inténtalo de nuevo.' })
          return
        }
        const { imageUrl } = await writeRecipeImage(made.png, `${recipeId}.jpg`)

        await db
          .update(recipes)
          .set({ imageUrl, updatedAt: new Date() })
          .where(eq(recipes.id, recipeId))

        res.json({
          imageUrl,
          quota: { used: newCount, limit, monthKey },
        })
      } catch (genErr) {
        await refundImageQuota(userId, monthKey)
        if (genErr instanceof AikitNotConfiguredError) {
          res.status(503).json({ error: 'Generación de imágenes no configurada' })
        } else if (genErr instanceof AikitGenerationError) {
          console.error('AiKit gen failed:', genErr)
          res.status(502).json({ error: 'El servicio de imágenes falló. Inténtalo de nuevo.' })
        } else {
          throw genErr
        }
      }
    } catch (err) {
      console.error('regenerate-image error:', err)
      res.status(500).json({ error: 'Internal server error' })
    }
  },
)

// POST /recipes/:id/upload-image — "Subir mi foto": the author's (or an
// admin's) own photo as the main one (PRO-145, specs/recipe-images.md →
// "Own photo"). EXIF-rotated, centre-cropped to 4:3, ≤ 1200 px JPEG on the
// volume. Costs nothing and does NOT touch the monthly AI image quota.
// 413 over 10 MB, 415 for a format we can't read, 403 for anyone else.
const ownImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: OWN_IMAGE_MAX_BYTES },
  fileFilter: (_req, file, cb) => {
    if (isAcceptedImageType(file.mimetype)) cb(null, true)
    else cb(new UnsupportedImageTypeError())
  },
})

class UnsupportedImageTypeError extends Error {}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function receiveOwnImage(req: AuthRequest, res: Response, next: NextFunction) {
  ownImageUpload.single('image')(req, res, (err: unknown) => {
    if (!err) return next()
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({ error: 'La foto pesa más de 10 MB. Elige otra o redúcela.' })
      return
    }
    if (err instanceof UnsupportedImageTypeError) {
      res.status(415).json({ error: 'Formato no admitido. Sube una foto JPG, PNG, WebP o HEIC.' })
      return
    }
    next(err)
  })
}

router.post(
  '/recipes/:id/upload-image',
  requireRecipeId(),
  authMiddleware,
  receiveOwnImage,
  async (req: AuthRequest, res) => {
    try {
      const recipeId = String(req.params.id)
      if (!UUID_RE.test(recipeId)) {
        res.status(404).json({ error: 'Recipe not found' })
        return
      }
      const [recipe] = await db
        .select({ authorId: recipes.authorId })
        .from(recipes)
        .where(eq(recipes.id, recipeId))
        .limit(1)
      if (!recipe) {
        res.status(404).json({ error: 'Recipe not found' })
        return
      }
      if (!canChangeRecipeImage(recipe.authorId, { userId: req.userId!, isAdmin: req.user?.role === 'admin' })) {
        res.status(403).json({ error: 'Solo el autor o un admin pueden cambiar la foto' })
        return
      }
      if (!req.file) {
        res.status(400).json({ error: 'Falta el archivo (campo "image")' })
        return
      }

      const { imageUrl } = await saveOwnRecipeImage(recipeId, req.file.buffer)
      res.json({ imageUrl })
    } catch (err) {
      if (err instanceof UnreadableImageError) {
        res.status(415).json({ error: err.message })
        return
      }
      console.error('upload-image error:', err)
      res.status(500).json({ error: 'Internal server error' })
    }
  },
)

// GET /user/:id/recipes — user's own recipes + favorited recipes (cards).
router.get('/user/:id/recipes', authMiddleware, async (req: AuthRequest, res) => {
  try {
    const userId = String(req.params.id)
    if (userId !== req.userId) {
      res.status(403).json({ error: 'No tienes acceso a las recetas de otro usuario.' })
      return
    }

    const ownRows = (await db
      .select()
      .from(recipes)
      .where(eq(recipes.authorId, userId))
      .orderBy(recipes.createdAt)) as RecipeRow[]

    const favRows = (await db
      .select({
        id: recipes.id,
        name: recipes.name,
        authorId: recipes.authorId,
        imageUrl: recipes.imageUrl,
        servings: recipes.servings,
        yieldText: recipes.yieldText,
        prepTime: recipes.prepTime,
        cookTime: recipes.cookTime,
        activeTime: recipes.activeTime,
        totalTime: recipes.totalTime,
        difficulty: recipes.difficulty,
        meals: recipes.meals,
        seasons: recipes.seasons,
        equipment: recipes.equipment,
        allergens: recipes.allergens,
        notes: recipes.notes,
        tips: recipes.tips,
        substitutions: recipes.substitutions,
        storage: recipes.storage,
        nutritionPerServing: recipes.nutritionPerServing,
        tags: recipes.tags,
        internalTags: recipes.internalTags,
        course: recipes.course,
        sourceUrl: recipes.sourceUrl,
        sourceType: recipes.sourceType,
        createdAt: recipes.createdAt,
        updatedAt: recipes.updatedAt,
      })
      .from(userFavorites)
      .innerJoin(recipes, eq(userFavorites.recipeId, recipes.id))
      .where(scopeWhere(
        userFavorites.userId,
        userFavorites.householdId,
        await resolveScope(userId),
      ))) as RecipeRow[]

    res.json({
      // PRO-299: which catalogue recipe a copy comes from (Mimo's notes go to the copy).
      own: ownRows.map((r) => ({ ...toCard(r), copiedFromRecipeId: r.copiedFromRecipeId ?? null })),
      favorites: favRows.map(toCard),
    })
  } catch (err) {
    console.error('Get user recipes error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// POST /user/:id/recipes/:recipeId/favorite — toggle favorite.
router.post(
  '/user/:id/recipes/:recipeId/favorite',
  authMiddleware,
  requireRecipeId('recipeId'),
  async (req: AuthRequest, res) => {
    try {
      if (req.userId !== String(req.params.id)) {
        res.status(403).json({ error: 'Forbidden' })
        return
      }

      const userId = String(req.params.id)
      const recipeId = String(req.params.recipeId)

      const [recipe] = await db
        .select({ id: recipes.id })
        .from(recipes)
        .where(eq(recipes.id, recipeId))
        .limit(1)

      if (!recipe) {
        res.status(404).json({ error: 'Recipe not found' })
        return
      }

      // Toggle is keyed by (user, recipe) regardless of scope — every
      // member toggles their own row. The `householdId` dual-write lets
      // household-scoped reads find any member's favorites.
      const [existing] = await db
        .select({ id: userFavorites.id })
        .from(userFavorites)
        .where(and(eq(userFavorites.userId, userId), eq(userFavorites.recipeId, recipeId)))
        .limit(1)

      if (existing) {
        await db
          .delete(userFavorites)
          .where(and(eq(userFavorites.userId, userId), eq(userFavorites.recipeId, recipeId)))
      } else {
        const householdId = await getPrimaryHouseholdId(userId)
        await db.insert(userFavorites).values({ userId, householdId, recipeId })
      }
      // PRO-1024: `user_favorites` has no date; the event does (Mimo's toggle_favorite counts in the skill runner).
      if (!isInternalCall(req)) trackEvent('favorite_toggled', { userId, channel: 'web', props: { on: !existing } })
      res.json({ favorited: !existing })
    } catch (err) {
      console.error('Toggle favorite error:', err)
      res.status(500).json({ error: 'Internal server error' })
    }
  },
)

export default router
