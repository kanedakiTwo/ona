import type { DayTimeBudget, FitLevel, Meal, RecipeFrequency, Season } from '@ona/shared'
import { FIT_WEIGHT, FREQUENCY_WEIGHT, appliancesIn, classifyEquipment, fitsEverydayWork, fitsTimeBudget, isInSeason, scaleDayTimeBudget } from '@ona/shared'
import { compileRestrictions, violatesRestrictions, type CompiledRestrictions } from './dietaryRestrictions.js'
import type { DietCategory } from './stepDietMentions.js'
import { tasteWeight, type MenuTastes } from './menuTastes.js'
import { isCapricho } from './menuCaprichos.js'

export interface RecipeWithIngredients {
  id: string
  name: string
  meals: string[]
  seasons: string[]
  /**
   * Three-state fit per meal/season. Absent key (or undefined map) means
   * the recipe has only the legacy array tagging — the matcher derives
   * 'perfect' for every entry already in `meals` / `seasons` so existing
   * scoring behaviour is preserved. The numeric weights come from
   * `FIT_WEIGHT` in shared (`mid` = 1, `perfect` = 3).
   */
  mealFit?: Partial<Record<Meal, FitLevel>>
  seasonFit?: Partial<Record<Season, FitLevel>>
  /**
   * Scheduling-frequency hint. Null/undefined = 'normal' (1×). `frequent`
   * doubles the pool weight; `occasional` cuts to 0.4×; `weekends_only`
   * excludes the recipe from Mon-Fri slots entirely (the day-of-week
   * filter happens in `matchRecipes` before scoring).
   */
  frequency?: RecipeFrequency | null
  tags: string[]
  /** Equipment the recipe needs ('horno', 'freidora', 'olla express'…). Empty / undefined = no equipment requirement. */
  equipment?: string[]
  /**
   * Times in minutes, for the time-budget filter (user_memories.time_available,
   * PRO-138): a «total» day compares `totalTime` (else prep + cook), a
   * «trabajo» day compares `activeTime` (else `prepTime`).
   */
  prepTime?: number | null
  cookTime?: number | null
  /** Days it keeps cooked in the fridge (`recipes.fridge_days`); null = not known. */
  fridgeDays?: number | null
  activeTime?: number | null
  totalTime?: number | null
  /** Recipe-level allergen union (recipes.allergens). Checked by the restriction filter. */
  allergens?: string[] | null
  /**
   * PRO-73: what the catalogue quality audit flags on a system recipe (no
   * steps, 2 ingredients or fewer, quantities per serving out of range).
   * Computed in code by `loadMatchableRecipes`; non-empty = the matcher
   * skips it. Absent / empty for users' own recipes.
   */
  catalogAuditIssues?: readonly string[]
  /**
   * PRO-346: meat, fish or allergens the steps name and the ingredients
   * don't. Computed by `loadMatchableRecipes`; the restriction filter counts
   * them as ingredients.
   */
  stepMentions?: ReadonlyArray<{ term: string; category: DietCategory }>
  /**
   * PRO-1142: dislike terms a later «Me apetece» beats for this recipe's
   * name. Computed by `loadMatchableRecipes` (`dishDislikes.ts`).
   */
  dislikesOverridden?: readonly string[]
  /** Internal tags (`tipo:<slug>`, `proteina:<slug>`), for the week rules (PRO-254). */
  internalTags?: string[] | null
  /** `recipes.difficulty` ('easy' | 'medium' | 'hard'), for the cook's level (PRO-1201). */
  difficulty?: string | null
  /** «Semana tipo» (D-182): `DISH_TYPES` keys (`recipes.dish_types`, else `dishTypesOf`). */
  dishTypes?: string[] | null
  /** Cached per-serving nutrition; only `kcal` is read here (the planner's day floor). */
  nutritionPerServing?: { kcal?: number | null } | null
  ingredients: Array<{
    ingredientId: string
    ingredientName: string
    quantity: number
    unit: string
    /** The ingredient's catalogue allergen tags (ingredients.allergen_tags). */
    allergenTags?: string[] | null
    /** What a compound ingredient contains (ingredients.contains_tags, PRO-198). */
    containsTags?: string[] | null
    /** For the week rules' grams per serving (PRO-280): catalogue conversions, the line's note and the aisle. */
    unitWeight?: number | null
    density?: number | null
    edibleFraction?: number | null
    note?: string | null
    aisle?: string | null
    /** Row id + «Cocinar ahora» marks (specs/cook-now.md). */
    rowId?: string
    optional?: boolean
    displayUnit?: string | null
    category?: string | null
    role?: 'essential' | 'secondary' | null
    substituteIngredientIds?: string[]
  }>
  /** Servings the quantities are for (recipes.servings), for the week rules (PRO-280). */
  servings?: number | null
}

export interface MatcherOptions {
  meal: Meal
  season: Season
  usedRecipeIds: Set<string>
  restrictions: string[]
  favoriteRecipeIds: Set<string>
  /**
   * «Me apetece» in «Afina tu menú» (PRO-146): a small extra weight
   * (`LIKE_WEIGHT`), less than a favourite's 2×. Absent = no-op.
   */
  likedRecipeIds?: Set<string>
  /**
   * Recipes the user vetoed for this week. The matcher filters them out
   * before season / restriction checks, so a vetoed favourite is still
   * excluded. Absent / empty set is a no-op (existing call sites stay valid).
   */
  bannedRecipeIds?: Set<string>
  /**
   * Day index (0-6, Mon-Sun) for this slot. Used by the
   * `weekends_only` frequency filter — recipes with that hint are
   * excluded when `dayIndex < 5`. Optional so legacy callers (the
   * assistant skill / one-shot pick paths) still work without it.
   */
  dayIndex?: number
  /**
   * Lowercased ingredient names the user dislikes (from user_memories
   * `dislikes`). Functionally identical to `restrictions` — recipes whose
   * ingredient list contains any of these strings are filtered out — but
   * separated so the digest / UI can surface them differently (dislikes
   * are softer than allergens). Empty array / absent is a no-op.
   */
  dislikes?: string[]
  /**
   * Kitchen equipment the user owns (lowercased; from user_memories
   * `equipment`). Only its appliances count (PRO-1140, the equipment
   * vocabulary in `@ona/shared`): a recipe is filtered out only when it
   * needs an appliance (horno, freidora de aire…) that's NOT in this set.
   * Utensils (sartén, cazuela, bol…) and unknown words never filter.
   * Empty / absent = no filter — useful when the user hasn't completed
   * onboarding yet.
   */
  availableEquipment?: Set<string>
  /**
   * Equipment the household doesn't have right now (normalised; from the
   * ficha's temporary situations, «sin horno hasta nuevo aviso», PRO-253).
   * A recipe that needs any of it is filtered out, with or without an
   * equipment list. Empty / absent = no filter.
   */
  unavailableEquipment?: Set<string>
  /**
   * This slot's day limit (from user_memories `time_available[weekday]`,
   * PRO-138): on the total time or on the hands-on time. A recipe that goes
   * over it — or lacks the time it is about — is excluded. Null/absent = no
   * filter.
   */
  timeBudget?: DayTimeBudget | null
  /** Legacy shape of `timeBudget`: N minutes in total. */
  maxPrepMinutes?: number | null
  /**
   * D-1028 · «30 minutos de tu tiempo como mucho»: the most hands-on
   * minutes (`activeTime`, else `prepTime`) a drawn dish may ask for, on top
   * of the household's own limit (both apply, so the stricter wins). Null on
   * a special occasion (a holiday, a meal with guests). Callers search with
   * it first and without it only when nothing fits (`withWorkCapFallback`).
   */
  workCap?: number | null
  /** D-1028: recipes the household chose itself («mis favoritas»): the cap never takes them out. */
  workCapExempt?: ReadonlySet<string>
  /**
   * D-1037 (simulación del alta, 2026-12-01): the household's repertoire keeps
   * its own time — the day's limit (`timeBudget`, «rápido» entre semana) never
   * takes them out, as the work cap doesn't.
   */
  timeBudgetExempt?: ReadonlySet<string>
  /**
   * Last resort so a meal is never left empty (`relaxedFind`): the season is
   * not checked. Allergies and diets always are.
   */
  anySeason?: boolean
  /**
   * PRO-1340 (`menuCaprichos.ts`): the week has no room for another
   * `precio:capricho` dish (or it is a weekday and the weekend has room).
   * Searched first with it, then without it (`withWorkCapFallback`).
   */
  noCaprichos?: boolean
  /** PRO-1340: what the household chose (its favourites): `noCaprichos` never takes them out. */
  caprichoExempt?: ReadonlySet<string>
  /**
   * PRO-1201: the ficha's cuisines and the cook's level, as weights of the
   * draw (`menuTastes.ts`); they never filter. Absent = as before.
   */
  tastes?: MenuTastes
  /**
   * PRO-1200 (`everydayMenu.ts`): the `diario` recipes plus what the
   * household chose. When any candidate is in it, the draw keeps to those;
   * when none is, it draws from every candidate. Absent = no-op.
   */
  everyday?: ReadonlySet<string>
}

/**
 * Filter recipes that match ALL predicates for a meal slot:
 * 1. Recipe's meals array includes the target meal type
 * 2. Recipe's seasons array includes current season (or empty = all seasons)
 * 3. Recipe is not already used in the current menu (no repeats)
 * 4. Recipe doesn't break the user's allergies / diet / dislikes (dietaryRestrictions.ts)
 * 5. Catalogue recipes flagged by the quality audit are skipped (catalogRecipeAudit.ts, PRO-73)
 *
 * Favorites appear with higher probability (duplicated in pool).
 */
/**
 * The generator calls `matchRecipes` hundreds of times per week (every slot,
 * every relaxed pass) with the same restrictions over the same recipe
 * objects: the compiled rules are kept by their text, and each recipe's
 * verdict by recipe object (a WeakMap, so it goes with the request's recipes).
 */
const compiledRules = new Map<string, CompiledRestrictions>()
const violationsByRules = new WeakMap<CompiledRestrictions, WeakMap<object, boolean>>()

function compiledRulesFor(restrictions: readonly string[], dislikes: readonly string[]): CompiledRestrictions {
  const key = JSON.stringify([restrictions, dislikes])
  let rules = compiledRules.get(key)
  if (!rules) {
    if (compiledRules.size >= 2000) compiledRules.clear()
    compiledRules.set(key, (rules = compileRestrictions(restrictions, dislikes)))
  }
  return rules
}

function violationsFor(rules: CompiledRestrictions): WeakMap<object, boolean> {
  let m = violationsByRules.get(rules)
  if (!m) violationsByRules.set(rules, (m = new WeakMap()))
  return m
}

export function matchRecipes(
  recipes: RecipeWithIngredients[],
  options: MatcherOptions,
): RecipeWithIngredients[] {
  const {
    meal,
    season,
    usedRecipeIds,
    restrictions,
    bannedRecipeIds,
    dislikes,
    availableEquipment,
    unavailableEquipment,
    maxPrepMinutes,
    timeBudget,
    dayIndex,
  } = options
  const budget: DayTimeBudget | null =
    timeBudget ?? (maxPrepMinutes != null && maxPrepMinutes > 0 ? { total: maxPrepMinutes } : null)
  const isWeekday = typeof dayIndex === 'number' && dayIndex < 5

  // Restrictions (allergies, diets, free text) + dislikes compile once per
  // call into allergen tags + whole-word ingredient terms
  // (dietaryRestrictions.ts). Before 2026-10-07 this was an exact-name
  // match, so "sin gluten" or "vegetariano" excluded nothing.
  const rules = compiledRulesFor(restrictions, dislikes ?? [])
  const violations = violationsFor(rules)
  const ownedAppliances = availableEquipment && availableEquipment.size > 0 ? new Set(appliancesIn([...availableEquipment])) : null

  return recipes.filter((recipe) => {
    // 0. Veto wins over everything else — a banned favourite is still out.
    if (bannedRecipeIds?.has(recipe.id)) return false

    // 0b'. Catalogue quality gate (PRO-73): a system recipe the audit flags
    //      (no steps, too few ingredients, quantities out of range) is
    //      skipped until Cocina fixes it. Users' own recipes never carry it.
    if (recipe.catalogAuditIssues && recipe.catalogAuditIssues.length > 0) return false

    // 0c. Frequency: hard-filter weekend-only recipes out of Mon-Fri.
    if (recipe.frequency === 'weekends_only' && isWeekday) return false

    // 1. Meal type match (fit-aware). A recipe passes when:
    //    - it carries a fit map AND the entry for this slot is 'mid' or 'perfect', OR
    //    - it has no fit map (legacy) AND `meals` contains the slot — equivalent to 'perfect'.
    if (mealFitFor(recipe, meal) == null) return false

    // 2. Season match (fit-aware, same shape as the meal check).
    if (options.anySeason) {
      // relaxedFind's last steps: any season.
    } else if (seasonFitFor(recipe, season) == null) return false

    // 3. No repeats in the week
    if (usedRecipeIds.has(recipe.id)) return false

    // 4. Restrictions + dislikes: allergen tags (recipe union, ingredient
    //    catalogue tags, name inference) and ingredient terms; dislikes also
    //    against the recipe's name (PRO-1142).
    let violates = violations.get(recipe)
    if (violates === undefined) violations.set(recipe, (violates = violatesRestrictions(recipe, rules)))
    if (violates) return false

    // 5. Equipment check (PRO-1140) — every appliance the recipe needs must
    //    be among the user's. Utensils (sartén, cazuela, bol, olla…) are
    //    taken as owned and unknown words don't filter; before, any word
    //    not in the user's list took the recipe out, so a household with 5
    //    appliances kept 17 recipes. Case- and accent-insensitive.
    if (ownedAppliances && needsMissingAppliance(recipe.equipment, ownedAppliances)) return false
    // 5b. Equipment missing right now (the ficha, PRO-253).
    if (needsUnavailableEquipment(recipe.equipment, unavailableEquipment)) return false

    // 6. Time budget (PRO-138; both limits since 2026-12-15): the day's
    //    «total» against totalTime (else prep + cook), its «trabajo» against
    //    activeTime (else prepTime). With a limit, a recipe without that
    //    time does not pass.
    if (!options.timeBudgetExempt?.has(recipe.id) && !fitsTimeBudget(recipe, budget)) return false
    // 6b. D-1028: no more than `workCap` minutes of the cook's time.
    if (options.workCap && !options.workCapExempt?.has(recipe.id) && !fitsEverydayWork(recipe, options.workCap)) return false
    // 6c. PRO-1340: no other capricho this week (a favourite always passes).
    if (options.noCaprichos && isCapricho(recipe) && !options.caprichoExempt?.has(recipe.id)) return false

    return true
  })
}

/**
 * Resolve a recipe's fit for a given meal slot. Returns the explicit fit
 * level when present, derives 'perfect' for legacy rows whose `meals`
 * array contains the slot, and null when the recipe shouldn't surface in
 * that slot at all.
 */
export function mealFitFor(
  recipe: RecipeWithIngredients,
  meal: Meal,
): FitLevel | null {
  if (recipe.mealFit) {
    return recipe.mealFit[meal] ?? null
  }
  return recipe.meals.includes(meal) ? 'perfect' : null
}

/**
 * Same as `mealFitFor`, for seasons. No season at all (an empty fit map and
 * no `seasons`) is every season, 'perfect' (PRO-1114: the editor no longer
 * asks for one).
 */
export function seasonFitFor(
  recipe: RecipeWithIngredients,
  season: Season,
): FitLevel | null {
  if (recipe.seasonFit && Object.keys(recipe.seasonFit).length > 0) {
    return recipe.seasonFit[season] ?? null
  }
  return isInSeason(recipe.seasons as Season[], season) ? 'perfect' : null
}

/** «Me apetece» (PRO-146): ×1.5 on top of the rounded weight — a favourite is ×2. */
export const LIKE_WEIGHT = 1.5

/**
 * Pick a random recipe from the filtered pool.
 *
 * Weighting (per slot):
 *   - meal fit:   mid = 1×, perfect = 3×.
 *   - season fit: same scale, multiplicative against meal weight.
 *   - favourite:  2× on top.
 *   - «Me apetece» (PRO-146): ×1.5 on the rounded weight.
 *   - the ficha's tastes (PRO-1201, `tasteWeight`): a cuisine they love ×1.5,
 *     one they don't ×0.15; a hard recipe ×0.1 for an «easy» cook, ×0.7 for
 *     a «medium» one. Also on the rounded weight, so they never vanish.
 *
 * So a perfect-meal / perfect-season favourite weighs 18 against a
 * mid-meal / mid-season non-favourite at 1 — strong but not crushing,
 * matching the user-tested feel of the legacy "favourites get 2× weight"
 * behaviour while letting `mid` fits still appear meaningfully often.
 */
export function pickRandom(
  candidates: RecipeWithIngredients[],
  favoriteRecipeIds: Set<string>,
  ctx?: { meal?: Meal; season?: Season; likedRecipeIds?: Set<string>; tastes?: MenuTastes },
): RecipeWithIngredients | undefined {
  if (candidates.length === 0) return undefined

  // Weighted draw: each recipe's integer weight (as before), «Me apetece» ×1.5.
  const weights: number[] = []
  let total = 0
  for (const recipe of candidates) {
    let weight = 1
    if (ctx?.meal) {
      const fit = mealFitFor(recipe, ctx.meal)
      if (fit) weight *= FIT_WEIGHT[fit]
    }
    if (ctx?.season) {
      const fit = seasonFitFor(recipe, ctx.season)
      if (fit) weight *= FIT_WEIGHT[fit]
    }
    // Frequency hint scales the pool entry — frequent ×2, occasional ×0.4,
    // weekends_only ×1 (it's a filter, not a soft pref), normal/null ×1.
    if (recipe.frequency) {
      weight *= FREQUENCY_WEIGHT[recipe.frequency]
    }
    if (favoriteRecipeIds.has(recipe.id)) weight *= 2
    // Round to an integer weight (as when the pool held copies), with
    // a floor of 1 so an "occasional" recipe still has a non-zero chance
    // when it's the only option.
    const count = Math.max(1, Math.round(weight)) * (ctx?.likedRecipeIds?.has(recipe.id) ? LIKE_WEIGHT : 1) * tasteWeight(recipe, ctx?.tastes)
    weights.push(count)
    total += count
  }

  let r = Math.random() * total
  for (let i = 0; i < candidates.length; i++) {
    r -= weights[i]
    if (r < 0) return candidates[i]
  }
  return candidates[candidates.length - 1]
}

/**
 * Find a matching recipe for a meal slot. Returns undefined if none found.
 */
/**
 * Lowercase + strip accents so "Freidora de Aire" matches "freidora de aire"
 * regardless of how the user or the recipe data is normalised. Used to build
 * the set passed in `availableEquipment` and to look up each recipe's
 * `equipment` entries against it.
 */
export function normaliseEquipment(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .trim()
}

/**
 * Pure (PRO-1140): does the recipe need an appliance outside `owned`
 * (canonical appliance names, `appliancesIn`)? Utensils and unknown
 * equipment words never count.
 */
export function needsMissingAppliance(equipment: readonly string[] | null | undefined, owned: ReadonlySet<string>): boolean {
  return appliancesIn(equipment ?? []).some((a) => !owned.has(a))
}

/**
 * Pure: does the recipe need something the household lacks right now
 * (normalised names from the ficha, «sin horno», PRO-253)? An appliance is
 * compared by its canonical name («Horno precalentado» → «horno»), any
 * other line as written.
 */
export function needsUnavailableEquipment(equipment: readonly string[] | null | undefined, unavailable: ReadonlySet<string> | undefined): boolean {
  if (!unavailable || unavailable.size === 0) return false
  return (equipment ?? []).some((e) => {
    const k = classifyEquipment(e)
    return unavailable.has(k.kind === 'appliance' ? k.name : normaliseEquipment(e))
  })
}

/**
 * D-1028: a search with the everyday work cap (`options.workCap`) and, only
 * when nothing fits, the same search without it, so the cap never leaves a
 * meal without a dish (the household's own limits still apply). PRO-1340:
 * the same for the week's caprichos (`noCaprichos`), loosened last.
 */
export function withWorkCapFallback<T>(options: MatcherOptions, find: (o: MatcherOptions) => T | undefined): T | undefined {
  const withCap = (o: MatcherOptions) => {
    const found = find(o)
    if (found !== undefined || !o.workCap) return found
    return find({ ...o, workCap: null })
  }
  const found = withCap(options)
  if (found !== undefined || !options.noCaprichos) return found
  return withCap({ ...options, noCaprichos: false })
}

/**
 * Simulación del alta (2026-12-01): a vegan household with «rápido» got three
 * empty meals. When `find` finds nothing, the same search again, loosening in
 * this order: the time limits (the day's doubled, then none; the work cap and
 * the caprichos), then
 * the season, then a dish already in the week (`usedRecipeIds`). Allergies,
 * diets, dislikes, vetoes, equipment and the meal stay: with nothing that
 * fits them, still nothing.
 */
export function relaxedFind<T>(options: MatcherOptions, find: (o: MatcherOptions) => T | undefined): T | undefined {
  const found = find(options)
  if (found !== undefined) return found
  // Double the day's limit first (a 50-minute dish before a 140-minute one), then none.
  const budget: DayTimeBudget | null = options.timeBudget ?? (options.maxPrepMinutes ? { total: options.maxPrepMinutes } : null)
  const doubled = budget ? find({ ...options, timeBudget: scaleDayTimeBudget(budget, 2), maxPrepMinutes: null, workCap: null, noCaprichos: false }) : undefined
  if (doubled !== undefined) return doubled
  const noTime: MatcherOptions = { ...options, timeBudget: null, maxPrepMinutes: null, workCap: null, noCaprichos: false }
  return find(noTime) ?? find({ ...noTime, anySeason: true }) ?? find({ ...noTime, anySeason: true, usedRecipeIds: new Set() })
}

export function findRecipeForSlot(
  recipes: RecipeWithIngredients[],
  options: MatcherOptions,
): RecipeWithIngredients | undefined {
  let candidates = matchRecipes(recipes, options)
  const everyday = options.everyday
  if (everyday && candidates.some((r) => everyday.has(r.id))) candidates = candidates.filter((r) => everyday.has(r.id))
  return pickRandom(candidates, options.favoriteRecipeIds, {
    meal: options.meal,
    season: options.season,
    likedRecipeIds: options.likedRecipeIds,
    tastes: options.tastes,
  })
}
