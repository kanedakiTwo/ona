import { eq } from 'drizzle-orm'
import { loadHouseholdRatingSets, withHouseholdRatings } from './householdRatings.js'
import { visibleAuthorIds, visibleRecipeWhere } from './recipeVisibility.js'
import { loadMatchableRecipes, type RecipeWithCourse } from './matchableRecipes.js'
import { mergeRestrictions } from './dietaryRestrictions.js'
import { withHouseholdRestrictions } from './householdAllergies.js'
import { recipesMatchingDishes, weekTimeBudgets } from './onboardingPreferences.js'
import { holidayTimeBudgets, regionFromMemory, workCapForSlot } from './menuHolidays.js'
import { menuMetabolicQuality, recipeMetabolicProfile, type MetabolicProfile } from './metabolicScore.js'
import {
  users,
  recipes,
  userFavorites,
} from '../db/schema.js'
import {
  calculateMenuTargetCalories,
  detectSeason,
  nutrientsToPercentages,
  normalizeDeviation,
  TARGET_MACROS,
  MENU_GENERATION,
  isBaseRecipe,
  isEverydayRecipe,
  isSideRecipe,
} from '@ona/shared'
import type { DayMenu, DayTemplate, DayTimeBudget, Meal, Season, Sex, ActivityLevel, LockedSlots, WeekPlan } from '@ona/shared'
import { applyWeekPlan } from './weekPlan.js'
import { ensureFridgeRecipe, loadFridgeTerms, recipesUsingFridge, rememberFridge } from './fridgeBoost.js'
import { normaliseEquipment, relaxedFind, withWorkCapFallback, type MatcherOptions, type RecipeWithIngredients } from './recipeMatcher.js'
import { findForCourse } from './courseAwareMatcher.js'
import { proteinKind } from './tasteDeck.js'
import { dishCountFor, coursesFor } from './menuDishes.js'
import { getMemoryForUser } from './userMemoryStore.js'
import { loadFichaMenuConstraints, withFichaFilters } from './profile/reader.js'
import { memoryTastes, type MenuTastes } from './menuTastes.js'
import { compileRestrictions } from './dietaryRestrictions.js'
import { applyWeekTypeTapers, writtenDishBreaks, dishTypeNote, markWeekTypeConflicts, missingDishTypes, planWeekType, presetRecipeIds, presetSlots, slotKey, weekTypeFromTemplate, type DishSpec } from './weekTypePlan.js'
import { loadWeekTypeForUser } from './weekType.js'
import { recordCatalogWish } from './catalogWishes.js'
import { getPrimaryHouseholdId } from './scopeResolver.js'
import { resolveScope, scopeWhere } from './scopeResolver.js'
import { calculateMenuCaloriesFromDB } from './calorieCalculator.js'
import { calculateMenuNutrientsFromDB } from './nutrientCalculator.js'
import type { MealDishCounts, Dish, RecipeDish, Course, FoodGroup } from '@ona/shared'
import { dishTypeInfo } from '@ona/shared'
import { loadSchoolDinnerAvoidGroups, withoutFoodGroup } from './schoolMenu.js'
import { everydayPolicy, everydayTries, isDiscovery, loadIsStarting, type EverydayPolicy } from './everydayMenu.js'
import { countsFor, isLightDish, withinLimits, type WeeklyLimit } from './menuRules.js'
import { applySlotRules, pickForSlot, withinWorkday, WORKDAY_MAX_MINUTES } from './menuSlotPick.js'
import { applyBatchWeek, dropOrphanLeftovers } from './menuBatchWeek.js'
import { ensureFavoriteShare, fitsWeekVariety, replaceWeakOutsiders, hasRepertoire, loadFavoriteShare, loadLastWeekRecipes, NEW_IDEAS_PER_WEEK, REPERTOIRE_SHARE, repertoireMainIds, repertoireRestsToday, reserveNewIdea } from './menuFavoriteShare.js'
import { loadHouseholdRepertoire, loadHouseholdRepertoireSets } from './tasteStore.js'
import { hasAllergenDoubt } from './repertoire.js'
import { madridToday } from './usageEvents.js'
import { countCaprichos, countChosenCaprichos, householdCaprichos, isCapricho, lunchesAndDinnersOf, weekCaprichoCap, type CaprichoRule } from './menuCaprichos.js'
import { placementsOf, weekDishRules, type DishRuleNeed, type Placement, type WeekDishRules } from './householdDishRules.js'
import { loadDishRulesWeek } from './householdDishRulesStore.js'

/**
 * What the household said about its menu (2026-11-19, `menuRules.ts`):
 * «arroz como mucho un día a la semana» and «cenas ligeras».
 */
export interface MenuRuleOptions {
  weeklyLimits?: readonly WeeklyLimit[]
  lightMeals?: readonly string[]
}

export { defaultTemplate, normalizeMealTemplate, extractMealDiners, extractMealDishCounts } from './legacyPlantilla.js'

/** Slots of the template that `locks` marks (the week type's preset ones). */
function countLocked(template: DayTemplate[], locks: LockedSlots): number {
  let n = 0
  template.forEach((day, d) => { for (const meal of Object.keys(day)) if (day[meal] && locks[String(d)]?.[meal]) n++ })
  return n
}

/** Two sets of locked slots as one. */
function mergeLocks(a: LockedSlots, b: LockedSlots): LockedSlots {
  const out: LockedSlots = { ...a }
  for (const [d, meals] of Object.entries(b)) out[d] = { ...(out[d] ?? {}), ...meals }
  return out
}

/**
 * Count total meal slots in a template.
 */
function countMealSlots(template: DayTemplate[]): number {
  let count = 0
  for (const day of template) {
    for (const meal of Object.keys(day)) {
      if (day[meal]) count++
    }
  }
  return count
}

/**
 * PRO-238 (2026-10-19): the main protein of a dish for the "not the same at
 * lunch and dinner" rule — `proteinKind` from tasteDeck.ts (carne, pescado,
 * legumbre, huevo); «verdura» is no protein and never blocks. The test
 * households got «lentejas estofadas» for lunch and «lentejas guisadas» for
 * dinner the same Sunday (two recipes, so `usedRecipeIds` let it through).
 */
export function mainProteinOf(recipe: Pick<RecipeWithIngredients, 'name' | 'ingredients'>): string | null {
  const kind = proteinKind({ name: recipe.name, ingredients: recipe.ingredients ?? [] })
  return kind === 'verdura' ? null : kind
}

/**
 * Build a random menu for one iteration.
 */
/**
 * The first recipe found along `tries` (pools in order of preference). With
 * a work cap (D-1028), every pool is tried within it before any is tried
 * without it: a 25-minute dish of the whole catalogue wins over a 50-minute
 * one of the preferred pool.
 */
function firstFound(tries: RecipeWithCourse[][], course: Course | null, opts: MatcherOptions): RecipeWithCourse | undefined {
  return withWorkCapFallback(opts, (o) => {
    for (const p of tries) {
      const found = findForCourse(p, course, o) as RecipeWithCourse | undefined
      if (found) return found
    }
    return undefined
  })
}

/** Exported for tests (restrictions over the full catalogue, PRO-61). */
export function buildRandomMenu(
  template: DayTemplate[],
  allRecipes: RecipeWithCourse[],
  season: Season,
  restrictions: string[],
  favoriteRecipeIds: Set<string>,
  lockedSlots: LockedSlots,
  existingDays?: DayMenu[],
  bannedRecipeIds?: Set<string>,
  skippedDays?: Set<number>,
  dislikes?: string[],
  availableEquipment?: Set<string>,
  timeBudgetByDay?: Record<number, DayTimeBudget>,
  mealDiners?: Record<Meal, number>[],
  /** Per meal, or per day and meal (the week type's slots). */
  mealDishCounts?: MealDishCounts | MealDishCounts[],
  likedRecipeIds?: Set<string>,
  /** PRO-224: day index → the group the kids ate at school; that dinner avoids it. */
  dinnerAvoidGroups?: Record<number, FoodGroup>,
  unavailableEquipment?: Set<string>,
  /**
   * PRO-377 · «Rehacer la semana con mis favoritas»: every dish comes from
   * these recipes while one fits; a dish none fits takes the catalogue and
   * counts in `favoritesShort`.
   */
  onlyFavoriteIds?: ReadonlySet<string>,
  /**
   * «Semana tipo» (D-182): per slot (`${day}:${meal}`), one spec per dish —
   * a dish type (only recipes of that type), a preset dish (a concrete
   * recipe, something fixed) or free. Slots without one draw as before.
   */
  slotSpecs?: Record<string, DishSpec[]>,
  /** PRO-1201: the ficha's cuisines and cooking level, weights of every draw. */
  tastes?: MenuTastes,
  /**
   * PRO-1200 (`everydayMenu.ts`): while the household is starting, every
   * drawn dish comes from the `diario` recipes when one fits; afterwards, at
   * most `discoveries` from outside. Absent = draw as before.
   */
  everyday?: EverydayPolicy | null,
  /**
   * Weekly limits (never more dishes with that food than said; a slot none
   * fits stays without that food) and light meals (only light dishes there
   * while one fits, `isLightDish`).
   */
  menuRules?: MenuRuleOptions,
  /**
   * D-1028 · «30 minutos de tu tiempo como mucho»: per slot, the most
   * hands-on minutes a drawn dish may ask for, or null on a special occasion
   * (`workCapForSlot`). Searched first with it, then without it when nothing
   * fits. Absent = no cap (as before).
   */
  workCapOf?: (dayIndex: number, meal: string) => number | null,
  /**
   * PRO-1262 · Weekday lunches and dinners within the ficha's time (its
   * `effort`, else `WORKDAY_MAX_MINUTES` in total), as «Cambiar» does: per
   * slot, the most total minutes, or null (a day with its own limit, a
   * holiday, guests, the weekend). Searched first with it, then without it.
   */
  workdayCapOf?: (dayIndex: number, meal: string) => number | null,
  /**
   * PRO-1340 · «Como mucho un capricho por semana» (`menuCaprichos.ts`): at
   * most `cap` drawn `precio:capricho` dishes, on Saturday or Sunday while
   * the weekend has a free lunch or dinner; favourites and special occasions
   * neither capped nor counted. Searched first within it, then without it.
   * Absent = no cap (as before).
   */
  caprichos?: CaprichoRule,
  /**
   * D-1037 audit: the household's repertoire keeps its own time, like «mis
   * favoritas»: out of D-1028's work cap and the weekday's total.
   */
  workCapExemptIds?: ReadonlySet<string>,
  /**
   * «Semana tipo × repertorio»: a slot of a dish type («legumbre el
   * miércoles») tries first the household's repertoire recipes of that type
   * not yet in the week (every usual filter, never one that `rests` that day:
   * `repertoireRestsToday`), then draws as before. Absent = as before.
   */
  weekTypeRepertoire?: { ids: ReadonlySet<string>; rests?: (recipeId: string, dayIndex: number) => boolean },
  /**
   * PRO-1030 · The household's rules for each dish (`householdDishRules.ts`):
   * their meals and months over the catalogue's, never where one forbids it,
   * and what the week needs of them (a crema each week, the lentejas due)
   * placed before the draw, over its own rules. Absent = as before.
   */
  dishRules?: WeekDishRules,
): { days: DayMenu[]; warnings: string[]; favoritesShort: number; ruleSlots: string[] } {
  const capExempt = onlyFavoriteIds ?? workCapExemptIds
  // PRO-373: a base (sofrito, verduras asadas…) is never a dish of the menu,
  // whatever pool the caller passes (`loadMatchableRecipes` already drops them).
  // PRO-1342: nor a side (arroz blanco, patatas panaderas): it comes with its dish.
  const linkedOnly = (r: Parameters<typeof isBaseRecipe>[0]) => isBaseRecipe(r) || isSideRecipe(r)
  if (allRecipes.some(linkedOnly)) allRecipes = allRecipes.filter((r) => !linkedOnly(r))
  // PRO-1030: the household's meals and months over the catalogue's; every dish of the week, for its rules.
  const withRules = !!dishRules?.rules.length
  if (withRules) allRecipes = dishRules!.withOverrides(allRecipes)
  const ruled = withRules ? new Set(allRecipes.filter((r) => dishRules!.rulesFor(r).length).map((r) => r.id)) : new Set<string>()
  const week: Placement[] = []
  const place = (dayIndex: number, meal: string, r: { id: string; name: string } | undefined) => { if (r && withRules) week.push({ dayIndex, meal, recipeId: r.id, name: r.name }) }
  const ruleOk = <T extends RecipeWithCourse>(p: T[], dayIndex: number, meal: string): T[] =>
    withRules ? p.filter((r) => !ruled.has(r.id) || dishRules!.allows(r, dayIndex, meal, week)) : p
  // Slots a rule's dish holds (placed for a need, or drawn and counting for one): the steps after the draw keep them.
  const ruleSlots = new Set<string>()
  const countsForNeed = (r: { id: string; name: string }) => ruled.has(r.id) && dishRules!.rulesFor(r).some((x) => x.perWeek || x.maxDays || x.perMonth)
  const usedRecipeIds = new Set<string>()
  const days: DayMenu[] = []
  const warnings: string[] = []
  let favoritesShort = 0
  let discoveriesLeft = everyday?.discoveries ?? 0
  const notePick = (id: string) => { if (isDiscovery(everyday, id)) discoveriesLeft-- }
  const proteinById = new Map<string, string | null>()
  let recipeById: Map<string, RecipeWithCourse> | null = null
  const proteinOfId = (id: string): string | null => {
    if (!proteinById.has(id)) {
      recipeById ??= new Map(allRecipes.map((x) => [x.id, x]))
      const r = recipeById.get(id)
      proteinById.set(id, r ? mainProteinOf(r) : null)
    }
    return proteinById.get(id) ?? null
  }
  const recipeOf = (id: string) => (recipeById ??= new Map(allRecipes.map((x) => [x.id, x]))).get(id)
  // Weekly limits: how many dishes of each the week has so far.
  const limits = menuRules?.weeklyLimits ?? []
  const limitCount = limits.map(() => 0)
  const countPick = (r: RecipeWithCourse | undefined) => {
    if (r) limits.forEach((l, i) => { if (countsFor(r, l.target)) limitCount[i]++ })
  }
  const capped = <T extends RecipeWithCourse>(p: T[]): T[] => (limits.length ? withinLimits(p, limits, limitCount) : p)
  // PRO-1262: within the weekday's total time first, as «Cambiar» (unknown times pass; a day with its own limit keeps it).
  const pickWithin = (tries: RecipeWithCourse[][], course: Course | null, opts: MatcherOptions, dayIndex: number, meal: string) => {
    const cap = opts.timeBudget ? null : workdayCapOf?.(dayIndex, meal)
    const within = (p: RecipeWithCourse[]) => (capExempt?.size ? [...withinWorkday(p, cap!), ...p.filter((r) => capExempt.has(r.id) && !withinWorkday([r], cap!).length)] : withinWorkday(p, cap!))
    return (cap ? firstFound(tries.map(within), course, opts) : undefined) ?? firstFound(tries, course, opts)
  }

  // PRO-1340: the caprichos the draw chose so far, and whether the weekend has a lunch or dinner to draw.
  let caprichoCount = 0
  const lockedHere = (d: number, meal: string) => !!(existingDays && lockedSlots[String(d)]?.[meal] && existingDays[d]?.[meal])
  const weekendRoom = !!caprichos && [5, 6].some((d) =>
    !skippedDays?.has(d) && (['lunch', 'dinner'] as const).some((m) => template[d]?.[m] && !lockedHere(d, m) && !caprichos.special?.(d, m)))
  const caprichoOptions = (dayIndex: number, meal: string): Pick<MatcherOptions, 'noCaprichos' | 'caprichoExempt'> =>
    !caprichos || caprichos.special?.(dayIndex, meal)
      ? {}
      : { noCaprichos: caprichoCount >= caprichos.cap || (dayIndex < 5 && weekendRoom), caprichoExempt: caprichos.exempt }
  const noteCapricho = (r: RecipeWithCourse, dayIndex: number, meal: string) => {
    if (caprichos && isCapricho(r) && !caprichos.exempt.has(r.id) && !caprichos.special?.(dayIndex, meal)) caprichoCount++
  }

  // If there are locked slots, pre-fill them and mark as used
  if (existingDays) {
    for (const dayIndexStr of Object.keys(lockedSlots)) {
      const dayIndex = parseInt(dayIndexStr, 10)
      const dayLocks = lockedSlots[dayIndexStr]
      if (!dayLocks || !existingDays[dayIndex]) continue
      for (const meal of Object.keys(dayLocks)) {
        const slot = existingDays[dayIndex][meal]
        if (dayLocks[meal] && slot) {
          // Pre-mark all recipe dishes in locked slots as used
          for (const dish of slot.dishes ?? []) {
            if (dish.kind === 'recipe') {
              usedRecipeIds.add(dish.recipeId)
              if (limits.length) countPick(recipeOf(dish.recipeId))
              if (!dish.leftoverOf && dish.variant !== 'leftover') place(dayIndex, meal, { id: dish.recipeId, name: dish.recipeName ?? recipeOf(dish.recipeId)?.name ?? '' })
            }
          }
        }
      }
    }
  }

  // «Semana tipo» (D-182): the dishes the week type asks for are chosen
  // first, for the whole week, so a free slot earlier in the week never takes
  // the only ceviche Thursday asked for. Free positions stay for the draw.
  const prefilled = new Map<string, (Dish | undefined)[]>()
  // A type with no recipe that fits, drawn free there: that dish says so (PRO-1186).
  const missingType = new Map<string, Map<number, string>>()
  let rules: ReturnType<typeof compileRestrictions> | null = null
  for (const [key, specs] of Object.entries(slotSpecs ?? {})) {
    const [d, meal] = key.split(':')
    const dayIndex = Number(d)
    if (!template[dayIndex]?.[meal] || skippedDays?.has(dayIndex)) continue
    if (existingDays && lockedSlots[d]?.[meal] && existingDays[dayIndex]?.[meal]) continue
    const avoidGroup = meal === 'dinner' ? dinnerAvoidGroups?.[dayIndex] : undefined
    const slotPool = avoidGroup ? withoutFoodGroup(allRecipes, avoidGroup) : allRecipes
    prefilled.set(key, specs.map((spec, position) => {
      if (spec.kind === 'preset') {
        if (spec.dish.kind === 'recipe') {
          usedRecipeIds.add(spec.dish.recipeId)
          if (limits.length) countPick(recipeOf(spec.dish.recipeId))
          place(dayIndex, meal, { id: spec.dish.recipeId, name: spec.dish.recipeName ?? recipeOf(spec.dish.recipeId)?.name ?? '' })
        }
        return { ...spec.dish } as Dish
      }
      if (spec.kind !== 'type') return undefined
      // Only recipes of that type, with every filter as usual (the school menu too) and the weekly limits.
      const typed = ruleOk(capped(slotPool.filter((r) => r.dishTypes?.includes(spec.type))), dayIndex, meal)
      // The household's own dishes of that type first (`weekTypeRepertoire`); none fits → as before.
      const ownOfType = weekTypeRepertoire?.ids.size
        ? typed.filter((r) => weekTypeRepertoire.ids.has(r.id) && !weekTypeRepertoire.rests?.(r.id, dayIndex))
        : []
      const tries = [
        ...(onlyFavoriteIds ? [typed.filter((r) => onlyFavoriteIds.has(r.id))] : []),
        ...(ownOfType.length ? [ownOfType] : []),
        ...everydayTries([typed], everyday, discoveriesLeft),
      ]
      const opts = { meal: meal as Meal, season, usedRecipeIds, restrictions, favoriteRecipeIds, likedRecipeIds, bannedRecipeIds, dayIndex, dislikes, availableEquipment, unavailableEquipment, tastes, timeBudget: timeBudgetByDay?.[dayIndex] ?? null, workCap: workCapOf?.(dayIndex, meal) ?? null, workCapExempt: capExempt, timeBudgetExempt: workCapExemptIds, ...caprichoOptions(dayIndex, meal) }
      // Asked for by name («los martes, guiso»): when the day's time limits leave none, they give way
      // as in a free slot (`relaxedFind`), before writing the type with no recipe (2026-12-10: 30 min
      // in total every day left the household's guisos, pizzas and ceviches always empty).
      const picked = pickWithin(tries, null, opts, dayIndex, meal) ?? relaxedFind(opts, (o) => firstFound(tries, null, o))
      if (picked) {
        if (onlyFavoriteIds && !onlyFavoriteIds.has(picked.id)) favoritesShort++
        noteCapricho(picked, dayIndex, meal)
        usedRecipeIds.add(picked.id)
        notePick(picked.id)
        countPick(picked)
        place(dayIndex, meal, picked)
        if (countsForNeed(picked)) ruleSlots.add(key)
        return { kind: 'recipe', recipeId: picked.id, recipeName: picked.name, course: picked.course ?? null, fromWeekType: { type: spec.type } } as RecipeDish
      }
      warnings.push(`dish_type_missing_${spec.type}_${meal}_d${dayIndex}`)
      // A dish (Pizza, Ceviche…) is written by its name — unless the name
      // itself breaks an allergy or diet; a broad type (Carne, Indio…) is drawn free.
      const note = dishTypeNote(spec.type)
      if (dishTypeInfo(spec.type)?.kind === 'broad' || (note.kind === 'note' && writtenDishBreaks(note.text, (rules ??= compileRestrictions(restrictions))))) {
        ;(missingType.get(key) ?? missingType.set(key, new Map()).get(key)!).set(position, spec.type)
        return undefined
      }
      return { ...note, fromWeekType: { type: spec.type, missing: true } } as Dish
    }))
  }

  /** The courses of a slot's dishes, in order. */
  function slotCourses(dayIndex: number, meal: string): (Course | null)[] {
    const dayCounts = Array.isArray(mealDishCounts) ? mealDishCounts[dayIndex] : mealDishCounts
    const specs = slotSpecs?.[slotKey(dayIndex, meal)]
    // With specs: a type and the free dishes of options together ask for no
    // course; the other free dishes keep the meal's courses.
    return specs
      ? specs.map((sp, k) => (sp.kind === 'type' || (sp.kind === 'free' && sp.anyCourse) || specs.length > 3 ? null : coursesFor(specs.length as 1 | 2 | 3)[k]))
      : coursesFor(dishCountFor(meal as Meal, dayCounts ?? {}))
  }

  // PRO-1030: what the household's rules ask of this week (the crema of every week, the lentejas
  // due, the cocido of the month) goes in first, on a free slot of its days — over the draw's own rules.
  if (withRules) {
    const failed = new Set<string>()
    for (let guard = 0; guard < 28; guard++) {
      const need = dishRules!.needs(week).find((n) => !failed.has(n.rule.id))
      if (!need) break
      if (!placeNeed(need)) {
        failed.add(need.rule.id)
        warnings.push(`dish_rule_short:${need.rule.dish}`)
      }
    }
  }
  function placeNeed(need: DishRuleNeed): boolean {
    // A slot of the week type counts when its dishes are free («lo que salga»), never one it asks a type or a dish for.
    const free = (d: number, meal: string) =>
      !!template[d]?.[meal] && !skippedDays?.has(d) && !lockedHere(d, meal) && !ruleSlots.has(slotKey(d, meal)) &&
      (slotSpecs?.[slotKey(d, meal)] ?? []).every((sp) => sp.kind === 'free')
    const mealOrder = (d: number) => {
      const meals = Object.keys(template[d] ?? {}).filter((m) => free(d, m))
      const main: string[] = meals.filter((m) => m === 'lunch' || m === 'dinner')
      return [...main.sort(() => Math.random() - 0.5), ...meals.filter((m) => !main.includes(m))]
    }
    const days = [...need.days].sort(() => Math.random() - 0.5)
    for (const dayIndex of days) {
      for (const meal of mealOrder(dayIndex)) {
        const courses = slotCourses(dayIndex, meal)
        // The main position first, then the others (a crema may be the starter).
        const positions = courses.map((c, k) => k).sort((a, b) => Number(courses[b] == null || courses[b] === 'main') - Number(courses[a] == null || courses[a] === 'main'))
        const avoidGroup = meal === 'dinner' ? dinnerAvoidGroups?.[dayIndex] : undefined
        const pool = ruleOk((avoidGroup ? withoutFoodGroup(allRecipes, avoidGroup) : allRecipes).filter((r) => dishRules!.rulesFor(r).includes(need.rule)), dayIndex, meal)
        if (!pool.length) continue
        const opts = { meal: meal as Meal, season, usedRecipeIds, restrictions, favoriteRecipeIds, likedRecipeIds, bannedRecipeIds, dayIndex, dislikes, availableEquipment, unavailableEquipment, tastes, timeBudget: timeBudgetByDay?.[dayIndex] ?? null, workCap: workCapOf?.(dayIndex, meal) ?? null, workCapExempt: capExempt, timeBudgetExempt: workCapExemptIds }
        for (const k of positions) {
          if (prefilled.get(slotKey(dayIndex, meal))?.[k]) continue
          const course = courses[k] === 'main' ? null : courses[k]
          const picked = pickWithin([pool], course, opts, dayIndex, meal) ?? relaxedFind(opts, (o) => firstFound([pool], course, o))
          if (!picked) continue
          const dishes: (Dish | undefined)[] = [...(prefilled.get(slotKey(dayIndex, meal)) ?? courses.map(() => undefined))]
          dishes[k] = { kind: 'recipe', recipeId: picked.id, recipeName: picked.name, course: picked.course ?? null } as RecipeDish
          prefilled.set(slotKey(dayIndex, meal), dishes)
          usedRecipeIds.add(picked.id)
          notePick(picked.id)
          countPick(picked)
          noteCapricho(picked, dayIndex, meal)
          place(dayIndex, meal, picked)
          ruleSlots.add(slotKey(dayIndex, meal))
          return true
        }
      }
    }
    return false
  }

  for (let dayIndex = 0; dayIndex < template.length; dayIndex++) {
    const dayTemplate = template[dayIndex]
    const dayMenu: DayMenu = {}

    // Skip days the user marked "sin cocinar" — slots stay empty, the
    // user reactivates the day manually if plans change.
    if (skippedDays?.has(dayIndex)) {
      days.push(dayMenu)
      continue
    }

    // Main proteins already in this day's lunch / dinner (PRO-238), locked
    // slots included, so the other one picks a different protein when it can.
    const dayProteins = new Map<string, Set<string>>()
    const noteProteins = (meal: string, dishes: readonly Dish[] | undefined) => {
      if (meal !== 'lunch' && meal !== 'dinner') return
      for (const d of dishes ?? []) {
        if (d.kind !== 'recipe' || ((d as RecipeDish).course != null && (d as RecipeDish).course !== 'main')) continue
        const k = proteinOfId(d.recipeId)
        if (k) (dayProteins.get(meal) ?? dayProteins.set(meal, new Set()).get(meal)!).add(k)
      }
    }
    for (const meal of Object.keys(dayTemplate)) {
      if (dayTemplate[meal] && existingDays && lockedSlots[String(dayIndex)]?.[meal] && existingDays[dayIndex]?.[meal]) {
        noteProteins(meal, existingDays[dayIndex][meal]?.dishes)
      }
    }

    for (const meal of Object.keys(dayTemplate)) {
      if (!dayTemplate[meal]) continue

      // Check if this slot is locked
      const isLocked =
        existingDays &&
        lockedSlots[String(dayIndex)]?.[meal] &&
        existingDays[dayIndex]?.[meal]

      if (isLocked) {
        dayMenu[meal] = existingDays![dayIndex][meal]
        continue
      }

      const dinerOverride = mealDiners?.[dayIndex]?.[meal as Meal]
      const defaultDinersForSlot = dinerOverride && dinerOverride > 0 ? dinerOverride : undefined

      const wantedCourses = slotCourses(dayIndex, meal)
      const dishes: Dish[] = []

      // Menú del cole (PRO-224): «si comieron lentejas, la cena no es de legumbres».
      const avoidGroup = meal === 'dinner' ? dinnerAvoidGroups?.[dayIndex] : undefined
      const slotPool = avoidGroup ? withoutFoodGroup(allRecipes, avoidGroup) : allRecipes
      const otherMeal = meal === 'lunch' ? 'dinner' : meal === 'dinner' ? 'lunch' : null
      const avoid = otherMeal ? dayProteins.get(otherMeal) : undefined

      for (let k = 0; k < wantedCourses.length; k++) {
        const course = wantedCourses[k]
        // «Semana tipo»: a dish already chosen before the draw (its type, a
        // concrete recipe, something fixed) goes in as it is.
        const chosen = prefilled.get(slotKey(dayIndex, meal))?.[k]
        if (chosen) {
          dishes.push(chosen)
          continue
        }
        // Same main protein as the other meal of the day (PRO-238): only if nothing else fits.
        const pool = avoid?.size && (course === 'main' || course === null)
          ? slotPool.filter((r) => { const k = proteinOfId(r.id); return !k || !avoid.has(k) })
          : slotPool
        const opts = {
          meal: meal as Meal,
          season,
          usedRecipeIds,
          restrictions,
          favoriteRecipeIds,
          likedRecipeIds,
          bannedRecipeIds,
          dayIndex,
          dislikes,
          availableEquipment,
          unavailableEquipment,
          tastes,
          timeBudget: timeBudgetByDay?.[dayIndex] ?? null,
          // D-1028: 30 min of work at most, save a holiday or guests; the favourites of «mis favoritas» never drop.
          workCap: workCapOf?.(dayIndex, meal) ?? null,
          workCapExempt: capExempt,
          // D-1037 (2026-12-01): the repertoire is out of the day's limit too («rápido» entre semana).
          timeBudgetExempt: workCapExemptIds,
          // PRO-1340: at most the week's caprichos, on the weekend while it has room.
          ...caprichoOptions(dayIndex, meal),
        }
        // Favourites first (PRO-377), even over the protein rule, which only
        // asks for another protein when there is one. «De diario» (PRO-1200)
        // also goes before the protein rule.
        // Weekly limits are hard; «cenas ligeras» goes first while a light dish fits.
        const pools = (pool !== slotPool ? [pool, slotPool] : [slotPool]).map((p) => ruleOk(capped(p), dayIndex, meal))
        const triesOf = (ps: RecipeWithCourse[][]) => [...(onlyFavoriteIds ? ps.map((p) => p.filter((r) => onlyFavoriteIds.has(r.id))) : []), ...everydayTries(ps, everyday, discoveriesLeft)]
        const light = course !== 'dessert' && !!menuRules?.lightMeals?.includes(meal)
        const tries = light ? [...triesOf(pools.map((p) => p.filter((r) => isLightDish(r)))), ...triesOf(pools)] : triesOf(pools)
        // 2026-12-01: a lunch or dinner is never left empty while a recipe fits the allergies and diet
        // (`relaxedFind`: the time limits first, then the season and the week's repeats).
        const picked = pickWithin(tries, course, opts, dayIndex, meal)
          ?? (course === 'main' || course === null ? relaxedFind(opts, (o) => firstFound([ruleOk(capped(slotPool), dayIndex, meal)], course, o)) : undefined)
        if (picked && light && !isLightDish(picked)) warnings.push(`light_short_${meal}_d${dayIndex}`)
        if (picked && onlyFavoriteIds && !onlyFavoriteIds.has(picked.id)) favoritesShort++
        if (!picked) {
          warnings.push(`no_${course ?? 'main'}_available_${meal}_d${dayIndex}`)
          continue
        }
        usedRecipeIds.add(picked.id)
        notePick(picked.id)
        countPick(picked)
        noteCapricho(picked, dayIndex, meal)
        place(dayIndex, meal, picked)
        if (countsForNeed(picked)) ruleSlots.add(slotKey(dayIndex, meal))
        const missing = missingType.get(slotKey(dayIndex, meal))?.get(k)
        dishes.push({
          kind: 'recipe',
          recipeId: picked.id,
          recipeName: picked.name,
          course: (picked as RecipeWithCourse).course ?? null,
          ...(missing ? { fromWeekType: { type: missing, missing: true } } : {}),
        } as RecipeDish)
      }

      noteProteins(meal, dishes)

      // Set the new-shape slot (only if we got at least one dish)
      if (dishes.length > 0) {
        dayMenu[meal] = {
          ...(defaultDinersForSlot !== undefined ? { servings: defaultDinersForSlot } : {}),
          dishes,
        }
      }
    }

    days.push(dayMenu)
  }

  return { days, warnings, favoritesShort, ruleSlots: [...ruleSlots] }
}

/**
 * Score a menu's fitness. Lower is better.
 * fitness = ½·calorieDeviation + macro deviations
 *         + 100·QUALITY_WEIGHT·(1 − metabolic quality) + 100·VARIETY_WEIGHT·(1 − plant variety)
 *         + unmappedPenalty
 *
 * The metabolic terms carry Mimoia's opinion (the former kb/10 mandamientos.md: insulin
 * and inflammation over calories, real food with fibre, many different
 * plants a week). See metabolicScore.ts. Calories still count, at half
 * weight, so menus stay sensible for the household's energy needs.
 *
 * Uses cached `recipe.nutritionPerServing` when available; legacy recipes
 * (whose nutrition is null) still score but get a small penalty so the
 * algorithm prefers fully-mapped alternatives.
 */
const CALORIE_WEIGHT = 0.5
export const QUALITY_WEIGHT = 3
export const VARIETY_WEIGHT = 0.5

async function scoreMenu(
  days: DayMenu[],
  targetCalories: number,
  db: any,
  unmappedRecipeIds: Set<string>,
  metabolic: ReadonlyMap<string, MetabolicProfile>,
): Promise<number> {
  const totalCalories = await calculateMenuCaloriesFromDB(days, db)
  const nutrients = await calculateMenuNutrientsFromDB(days, db)
  const percentages = nutrientsToPercentages(nutrients)

  const calorieDeviation = normalizeDeviation(targetCalories, totalCalories)
  const carbsDeviation = normalizeDeviation(TARGET_MACROS.carbohydrates, percentages.carbohydrates)
  const fatDeviation = normalizeDeviation(TARGET_MACROS.fat, percentages.fat)
  const proteinDeviation = normalizeDeviation(TARGET_MACROS.protein, percentages.protein)

  // Small penalty per unmapped slot to break ties in favor of recipes with
  // cached nutrition. Trivial when all recipes are mapped.
  let unmappedPenalty = 0
  for (const day of days) {
    for (const meal of Object.keys(day)) {
      const slot = day[meal]
      for (const dish of slot?.dishes ?? []) {
        if (dish.kind === 'recipe' && unmappedRecipeIds.has(dish.recipeId)) unmappedPenalty += 0.05
      }
    }
  }

  const { quality01, variety01 } = menuMetabolicQuality(days, metabolic)

  return (
    CALORIE_WEIGHT * calorieDeviation +
    carbsDeviation +
    fatDeviation +
    proteinDeviation +
    // Deviations are in percentage points, so the 0..1 metabolic terms are
    // scaled to points too: a menu 20 points worse in quality costs as much
    // as a macro 20 % off target.
    QUALITY_WEIGHT * 100 * (1 - quality01) +
    VARIETY_WEIGHT * 100 * (1 - variety01) +
    unmappedPenalty
  )
}

/**
 * Core menu generation algorithm.
 *
 * 1. Fetch user profile, settings template, all eligible recipes, user favorites
 * 2. Calculate target calories using BMR * activity * numberOfMeals
 * 3. Determine current season
 * 4. Filter recipes by user restrictions
 * 5. Boost favorites (higher probability in pool)
 * 6. Run iterative optimization (up to 200 iterations)
 * 7. Return the best menu's days array
 */
export async function generateMenu(
  userId: string,
  weekStart: string,
  customTemplate: DayTemplate[] | undefined,
  db: any,
  lockedSlots: LockedSlots = {},
  existingDays?: DayMenu[],
  bannedRecipeIds?: Set<string>,
  skippedDays?: Set<number>,
  weekPlan?: WeekPlan,
  /**
   * PRO-377: `onlyFavorites` — the week out of the household's favourites.
   * `signupRecipeIds` (2026-12-01, the web sign-up's first menu): recipes of
   * the dishes they said, placed with the generator's rules when the
   * household has no repertoire (`signupPlacement`); never by force.
   */
  options: { onlyFavorites?: boolean; signupRecipeIds?: readonly string[] } = {},
): Promise<{ days: DayMenu[]; warnings: string[]; favoritesShort?: number; caprichos?: number; repertoireIds?: ReadonlySet<string> }> {
  // 1. Fetch user profile
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)

  if (!user) throw new Error('User not found')

  // Fetch all recipes with ingredients
  let allRecipes = await loadMatchableRecipes(userId, db)

  // PRO-229 · «¿Qué te queda en la nevera?»: what was said goes into the
  // despensa (nevera); recipes that use what's in the fridge weigh more.
  // PRO-295: as read by Claude before generating (`prepareFridgeForMenu`).
  await rememberFridge(userId, weekPlan?.fridgeItems, db).catch(() => {})
  const fridgeRecipeIds = recipesUsingFridge(allRecipes, await loadFridgeTerms(userId, db).catch(() => []))

  // Identify recipes whose nutritionPerServing isn't cached yet — they get a
  // tiny fitness penalty so the algorithm prefers fully-mapped alternatives.
  const nutritionRows = await db
    .select({ id: recipes.id, nutritionPerServing: recipes.nutritionPerServing })
    .from(recipes)
    .where(visibleRecipeWhere(await visibleAuthorIds(userId, db)))
  const unmappedRecipeIds = new Set<string>(
    nutritionRows
      .filter((r: any) => !r.nutritionPerServing || (r.nutritionPerServing as any)?.kcal == null)
      .map((r: any) => r.id),
  )

  // Fetch favorites — household-scoped when flag is on so the matcher
  // boosts any starred recipe across the household.
  const favScope = await resolveScope(userId)
  const favRows = await db
    .select({ recipeId: userFavorites.recipeId })
    .from(userFavorites)
    .where(scopeWhere(userFavorites.userId, userFavorites.householdId, favScope))

  const favoriteRecipeIds = new Set<string>(favRows.map((f: any) => f.recipeId))
  // PRO-377: only the starred ones (not the boosts added below).
  const onlyFavoriteIds = options.onlyFavorites ? new Set(favoriteRecipeIds) : undefined
  // PRO-1340: the household's favourites never count as the week's capricho.
  const householdFavorites: ReadonlySet<string> = new Set(favoriteRecipeIds)

  // 2. Calculate target calories
  const sex = (user.sex as Sex) ?? 'male'
  const weight = user.weight ?? 70
  const height = user.height ?? 170
  const age = user.age ?? 30
  const activity = (user.activityLevel as ActivityLevel) ?? 'none'
  // 3. Current season
  const season = detectSeason()

  // 4. Restrictions + dislikes + equipment + time-budget from long-term memory
  const memory = await getMemoryForUser(userId).catch(() => null)
  // PRO-271: and every other member's allergies and diets — the owner's
  // «Generar mi menú» must respect what the person who joined by invitation
  // said (a read error keeps the generating user's own).
  const restrictions = await withHouseholdRestrictions(mergeRestrictions(user.restrictions, memory), userId, db)
  // D-1037 audit: with an allergy or a diet at home, no recipe whose allergens the import doubted.
  if (restrictions.length) allRecipes = allRecipes.filter((r) => !hasAllergenDoubt(r))
  const dislikesValue = memory?.dislikes?.value
  const equipmentValue = memory?.equipment?.value
  // The household's ficha on top (PRO-253): every member's dislikes and
  // equipment missing right now («sin horno hasta nuevo aviso»); the
  // cuisines they like and the cook's level weigh the draw (PRO-1201).
  const ficha = await loadFichaMenuConstraints(userId, { db })
  // D-1037 «Lo que ya cocináis»: the ways of cooking they picked, and the
  // repertoire (only «A menudo» / «A veces» of those cards) of the household.
  const [householdRepertoire, repertoireAnswers] = await Promise.all([
    loadHouseholdRepertoire(userId, db),
    loadHouseholdRepertoireSets(userId, db).catch(() => null),
  ])
  // What the household said about its menu (2026-11-19): «sin legumbres»
  // joins the dislikes (a category counts with every food in it), «arroz como
  // mucho un día a la semana» and «cenas ligeras» are rules of the draw — from
  // the ficha's `menu_rule` and from what was saved as a note.
  const { dislikes, availableEquipment, unavailableEquipment, tastes: fichaTastes, weeklyLimits, lightMeals, efforts } = withFichaFilters(
    {
      dislikes: Array.isArray(dislikesValue) ? (dislikesValue as string[]) : [],
      availableEquipment: Array.isArray(equipmentValue)
        ? new Set<string>((equipmentValue as string[]).map(normaliseEquipment))
        : undefined,
      tastes: memoryTastes(memory),
      notes: [memory?.notes?.value, memory?.nutrition_principles?.value].flatMap((v) => (Array.isArray(v) ? v : [])),
    },
    ficha,
  )
  const menuRules: MenuRuleOptions = { weeklyLimits, lightMeals }
  // D-1037: a recipe of a way of cooking they picked weighs ×1.5 (`tasteWeight`).
  const tastes: MenuTastes | undefined = householdRepertoire.formats.length ? { ...(fichaTastes ?? {}), formats: householdRepertoire.formats } : fichaTastes
  // PRO-1262: the household cooks in batches (`cooking_style` / `batch_cooking`).
  const batchCooking = ficha.batchCooking ?? null
  // Per-day time limits (PRO-138): total or hands-on minutes; «Rapidez» /
  // «Cocino poco» without an answer → ≤ 30 min in total Mon–Fri.
  // Festivos (PRO-226): a weekday holiday of the household's comunidad
  // autónoma takes Saturday's limit (usually none).
  const weekTime = holidayTimeBudgets(
    weekTimeBudgets(memory?.time_available?.value, user),
    weekStart,
    regionFromMemory(memory?.region?.value),
  )
  const timeBudgetByDay = weekTime.budgets
  // D-1028 · «30 minutos de tu tiempo como mucho», every day; a holiday and
  // a meal with guests are a special occasion (no cap).
  const holidayDays = new Set(weekTime.holidays.map((h) => h.dayIndex))
  const workCapOf = (dayIndex: number, meal: string) => workCapForSlot(dayIndex, meal, { holidayDays, guests: weekPlan?.guests })
  // PRO-1262: weekday lunches and dinners within the ficha's time (`effort`, else 60 min in total),
  // as «Cambiar» does; not on a day with its own limit, a holiday nor with guests.
  const workdayCapOf = (dayIndex: number, meal: string): number | null => {
    if (dayIndex >= 5 || (meal !== 'lunch' && meal !== 'dinner') || timeBudgetByDay?.[dayIndex] || workCapOf(dayIndex, meal) == null) return null
    return efforts.find((e) => e.meal === meal && e.days.includes(dayIndex))?.totalMinutes ?? WORKDAY_MAX_MINUTES
  }

  // 5b. Onboarding answers: dishes they love join the favourites weighting;
  // time limits come from weekTimeBudgets (onboardingPreferences.ts).
  for (const id of recipesMatchingDishes(allRecipes, user.favoriteDishes)) favoriteRecipeIds.add(id)
  // PRO-1200: what the household chose never counts as outside «de diario» (the fridge does).
  const chosenIds = new Set(favoriteRecipeIds)
  for (const id of fridgeRecipeIds) favoriteRecipeIds.add(id)

  // 5c. «¿Qué tal?» (PRO-111): 5 stars weigh like a favourite, 1 star never
  // comes out on its own. «Afina tu menú» (PRO-146): «Me encanta» weighs like
  // a favourite, «No para mí» of anyone in the household never comes out,
  // «Me apetece» gets a small extra. Matcher-only sets: the week's vetoes stay as they are.
  const ratingSets = await loadHouseholdRatingSets(userId, db).catch(() => ({ boost: new Set<string>(), exclude: new Set<string>(), like: new Set<string>() }))
  const rated = withHouseholdRatings(favoriteRecipeIds, bannedRecipeIds, ratingSets)
  for (const id of [...ratingSets.boost, ...(ratingSets.like ?? [])]) chosenIds.add(id)

  // PRO-1200: «de diario» while the household is starting, at most 2 from outside after.
  // D-1037: the repertoire in the pool; enough of it → ~90 % of the week and one new idea, «de diario».
  // 2026-12-01 (M2): only the main dishes count — a starter, dessert or side is never served as a dish.
  const repertoireIds = repertoireMainIds(repertoireAnswers?.all ?? [], allRecipes)
  const withRepertoire = !onlyFavoriteIds && hasRepertoire(repertoireIds.size)
  const everyday = everydayPolicy(allRecipes, await loadIsStarting(userId, weekStart, db), chosenIds, { repertoire: withRepertoire })

  // «Semana tipo» (D-182): the household's usual week, whoever generates
  // (before, each person's own plantilla). `customTemplate` (tests, tools)
  // is a plain on/off plantilla with no options.
  const weekType = customTemplate
    ? { householdId: null as string | null, days: weekTypeFromTemplate(customTemplate) }
    : await loadWeekTypeForUser(userId, db)
  const householdId = weekType.householdId ?? (await getPrimaryHouseholdId(userId, db).catch(() => null))

  // PRO-1030: the household's rules for each dish, with its weeks before; their meals and months over the catalogue's.
  const dishRulesData = await loadDishRulesWeek(householdId, userId, weekStart, db).catch(() => null)
  const dishRules = dishRulesData ? weekDishRules(dishRulesData) : undefined
  if (dishRules) allRecipes = dishRules.withOverrides(allRecipes)

  // 5d. Menú del cole (PRO-224): the dinner of a school day avoids the
  // group of the kids' lunch.
  const dinnerAvoidGroups = await loadSchoolDinnerAvoidGroups(householdId, weekStart, db)

  // §5: what each slot asks for this week (the turn's option, or all of them
  // together); a concrete recipe goes through the allergy and diet check.
  const plan = planWeekType(weekType.days, weekStart, { recipes: allRecipes, restrictions, bannedRecipeIds: rated.bannedRecipeIds })
  // PRO-225: «¿Alguna comida fuera?» / «¿Viene alguien?» shape this week
  // only (copies; the week type is never written).
  const { template, mealDiners } = applyWeekPlan(
    plan.template,
    plan.mealDiners,
    weekPlan,
    (d, m) => !!(existingDays?.[d]?.[m] && lockedSlots[String(d)]?.[m]),
  )
  // A concrete recipe of the week type doesn't come out again elsewhere in the week.
  const fixedRecipeIds = presetRecipeIds(plan.specs)
  const drawPool = fixedRecipeIds.size ? allRecipes.filter((r) => !fixedRecipeIds.has(r.id)) : allRecipes
  // Slots whose every dish is preset (something fixed, a concrete recipe)
  // don't count for the calorie target, as the fixed meals didn't before.
  const presets = presetSlots(plan.specs)
  const targetCalories = calculateMenuTargetCalories(sex, weight, height, age, activity, countMealSlots(template) - countLocked(template, presets))

  // PRO-1340 · «Como mucho un capricho por semana»: the household's quota
  // (memory `caprichos_per_week`, 1 by default; 2 in a week of 14 lunches and
  // dinners), never on a special occasion (D-1028's: a holiday, guests).
  const caprichoRule: CaprichoRule = {
    cap: weekCaprichoCap(householdCaprichos(memory?.caprichos_per_week?.value), lunchesAndDinnersOf(template, skippedDays)),
    // D-1037: what the household already cooks is never «a capricho», like its favourites.
    // TODO(test): a repertoire capricho is neither capped nor counted (needs generateMenu with a DB).
    exempt: withRepertoire ? new Set([...householdFavorites, ...repertoireIds]) : householdFavorites,
    special: (dayIndex, meal) => workCapOf(dayIndex, meal) == null,
  }
  const byIdAll = new Map(allRecipes.map((r) => [r.id, r]))
  const isCaprichoId = (id: string) => isCapricho(byIdAll.get(id))

  // Per-recipe metabolic profile, once (scoreMenu runs every iteration).
  const metabolic = new Map(allRecipes.map((r) => [r.id, recipeMetabolicProfile(r.ingredients.map((i) => i.ingredientName), season)]))

  // D-1037 audit: last week's dishes, so a repertoire dish never repeats last week's same day and an
  // «A veces» comes every other week at most — in the week type's slots (drawn first) and in the share.
  const lastWeek = withRepertoire ? await loadLastWeekRecipes(userId, weekStart, db) : []
  const sometimes = repertoireAnswers?.sometimes ?? new Set<string>()
  const weekendOnly = repertoireAnswers?.weekend ?? new Set<string>()
  const weekTypeRepertoire = withRepertoire
    ? { ids: repertoireIds, rests: (id: string, dayIndex: number) => repertoireRestsToday(id, dayIndex, lastWeek, sometimes, weekendOnly) }
    : undefined

  // 6. Iterative optimization
  let bestDays: DayMenu[] | null = null
  let bestFitness: number = MENU_GENERATION.MIN_FITNESS
  let bestWarnings: string[] = []
  let bestShort = Infinity
  // PRO-1030: the slots a rule's dish holds in the best week (kept by every step after the draw).
  let ruleKept = new Set<string>()

  for (let i = 0; i < MENU_GENERATION.MAX_ITERATIONS; i++) {
    const { days: candidateDays, warnings: candidateWarnings, favoritesShort: candidateShort, ruleSlots: candidateRuleSlots } = buildRandomMenu(
      template,
      drawPool,
      season,
      restrictions,
      rated.favoriteRecipeIds,
      lockedSlots,
      existingDays,
      rated.bannedRecipeIds,
      skippedDays,
      dislikes,
      availableEquipment,
      timeBudgetByDay,
      mealDiners,
      plan.dishCounts,
      rated.likedRecipeIds,
      dinnerAvoidGroups,
      unavailableEquipment,
      onlyFavoriteIds,
      plan.specs,
      tastes,
      everyday,
      menuRules,
      workCapOf,
      // «Mis favoritas» keep their own time (D-1028's exemption).
      onlyFavoriteIds ? undefined : workdayCapOf,
      caprichoRule,
      withRepertoire ? repertoireIds : undefined,
      weekTypeRepertoire,
      dishRules,
    )

    // Verify the menu has at least some recipes
    const hasRecipes = candidateDays.some((day) =>
      Object.values(day).some((slot) => (slot?.dishes?.length ?? 0) > 0),
    )
    if (!hasRecipes) continue

    const fitness = await scoreMenu(candidateDays, targetCalories, db, unmappedRecipeIds, metabolic)

    // PRO-377: with «mis favoritas», fewer dishes from outside them wins first.
    if (fitness < MENU_GENERATION.MIN_FITNESS && (candidateShort < bestShort || (candidateShort === bestShort && fitness < bestFitness))) {
      bestFitness = fitness
      bestDays = candidateDays
      bestWarnings = candidateWarnings
      bestShort = candidateShort
      ruleKept = new Set(candidateRuleSlots)
    }

    // Early stop if fitness is good enough
    if (bestFitness < MENU_GENERATION.OPTIMAL_FITNESS) break
  }

  // Preset slots (the week type's) are never where the fridge dish goes, nor a rule's (PRO-1030).
  const fridgeLocks = () => {
    const ruleLocks: LockedSlots = {}
    for (const k of ruleKept) { const [d, m] = k.split(':'); (ruleLocks[d] ??= {})[m] = true }
    return mergeLocks(mergeLocks(lockedSlots, presets), ruleLocks)
  }
  const ruled = (r: RecipeWithCourse) => !!dishRules?.rulesFor(r).length
  // PRO-229: if the draw left out everything that uses the fridge, put one in
  // (first free lunch/dinner it fits, Monday first), with the same matcher rules.
  // Not with «mis favoritas» (PRO-377): it would swap a favourite out.
  const withFridge = (days: DayMenu[]) =>
    onlyFavoriteIds ? days : ensureFridgeRecipe(
      days,
      fridgeRecipeIds,
      (dayIndex, meal, used) =>
        // PRO-1030: never a dish a household rule speaks of (its days are the rule's).
        findForCourse(allRecipes.filter((r) => fridgeRecipeIds.has(r.id) && !ruled(r)), null, {
          meal: meal as Meal,
          season,
          usedRecipeIds: used,
          restrictions,
          favoriteRecipeIds: rated.favoriteRecipeIds,
          likedRecipeIds: rated.likedRecipeIds,
          bannedRecipeIds: rated.bannedRecipeIds,
          dayIndex,
          dislikes,
          availableEquipment,
          tastes,
          timeBudget: timeBudgetByDay?.[dayIndex] ?? null,
          // D-1028: the fridge dish only within the slot's work cap (it replaces a drawn one).
          workCap: workCapOf(dayIndex, meal),
          // PRO-1340: the fridge dish is never another capricho (a favourite may be).
          ...(caprichoRule.special?.(dayIndex, meal) ? {} : { noCaprichos: true, caprichoExempt: caprichoRule.exempt }),
          // PRO-1200: while starting, a fridge recipe «de diario» if one fits.
          everyday: everyday?.discoveries === 0 ? everyday.ids : undefined,
        }),
      fridgeLocks(),
      skippedDays,
    ).days


  // PRO-1262 · What the household does by hand, on the drawn week: its share
  // of chosen recipes (`menuFavoriteShare.ts`) and, when it cooks in batches,
  // the batch of Sunday with its leftovers (`menuBatchWeek.ts`). Never on a
  // locked slot, the week type's preset or táper slots, nor with «mis favoritas».
  const byId = byIdAll
  const notDrawn = (dayIndex: number, meal: string) => !!presets[String(dayIndex)]?.[meal] || plan.tapers.some((t) => t.dayIndex === dayIndex && t.meal === meal) || ruleKept.has(slotKey(dayIndex, meal))
  // 2026-12-01: `budgetExempt` keeps the repertoire out of the day's time limit; `variety` (M3) keeps to
  // what doesn't break the week's variety (`fitsWeekVariety`): only that ('strict') or that first ('prefer').
  const pickFrom = (pool: RecipeWithCourse[], exempt?: ReadonlySet<string>, noWorkdayCap = false, more: { budgetExempt?: ReadonlySet<string>; variety?: 'strict' | 'prefer' } = {}) =>
    (dayIndex: number, meal: string, dish: RecipeDish, days: DayMenu[], used: ReadonlySet<string>): RecipeDish | null => {
      if (more.variety) {
        const varied = pool.filter((r) => fitsWeekVariety(r, dayIndex, meal, days, byId))
        const found = pickFrom(varied, exempt, noWorkdayCap, { budgetExempt: more.budgetExempt })(dayIndex, meal, dish, days, used)
        return found ?? (more.variety === 'prefer' ? pickFrom(pool, exempt, noWorkdayCap, { budgetExempt: more.budgetExempt })(dayIndex, meal, dish, days, used) : null)
      }
      // PRO-1030: never where a household rule forbids it (its meals, months, days between two).
      if (dishRules && pool.some(ruled)) {
        const week = placementsOf(days, (id) => byId.get(id)?.name)
        pool = pool.filter((r) => !ruled(r) || dishRules.allows(r, dayIndex, meal, week))
      }
      const avoidGroup = meal === 'dinner' ? dinnerAvoidGroups?.[dayIndex] : undefined
      const rules = applySlotRules(avoidGroup ? withoutFoodGroup(pool, avoidGroup) : pool, {
        meal, dayIndex, days, weeklyLimits: weeklyLimits ?? [], lightMeals: lightMeals ?? [], workdayCap: noWorkdayCap ? null : workdayCapOf(dayIndex, meal), byId,
      })
      const picked = pickForSlot({
        ...rules,
        options: {
          meal: meal as Meal, season, usedRecipeIds: new Set(used), restrictions, favoriteRecipeIds: rated.favoriteRecipeIds, likedRecipeIds: rated.likedRecipeIds,
          bannedRecipeIds: rated.bannedRecipeIds, dayIndex, dislikes, availableEquipment, unavailableEquipment, tastes,
          timeBudget: timeBudgetByDay?.[dayIndex] ?? null, workCap: workCapOf(dayIndex, meal), workCapExempt: exempt, timeBudgetExempt: more.budgetExempt,
          // PRO-1340: within the week's caprichos, on the weekend.
          ...(caprichoRule.special?.(dayIndex, meal) ? {} : {
            noCaprichos: dayIndex < 5 || countChosenCaprichos(days, isCaprichoId, caprichoRule, { locked: lockedSlots, skip: { dayIndex, meal } }) >= caprichoRule.cap,
            caprichoExempt: caprichoRule.exempt,
          }),
        },
      }, courseForSwap(dish.course))
      return picked ? { kind: 'recipe', recipeId: picked.id, recipeName: picked.name, course: picked.course ?? null } : null
    }
  const chosenPool = drawPool.filter((r) => chosenIds.has(r.id))
  // A whole meal without a protein (greens on their own): swapped first, never left as the new idea.
  const weakDish = (d: RecipeDish) => { const r = byId.get(d.recipeId); return !r || mainProteinOf(r) == null }
  // D-1037: with a repertoire, the share is REPERTOIRE_SHARE of it alone (one slot kept for the new
  // idea), out of the time caps, never on last week's same day, an «A veces» every other week at most.
  const repertoirePool = drawPool.filter((r) => repertoireIds.has(r.id))
  // 2026-12-01 (M3): never breaking the week's variety, even if the share comes out lower.
  const repertoirePick = (dayIndex: number, meal: string, dish: RecipeDish, days: DayMenu[], used: ReadonlySet<string>) =>
    pickFrom(repertoirePool.filter((r) => !repertoireRestsToday(r.id, dayIndex, lastWeek, sometimes, weekendOnly)), repertoireIds, true, { budgetExempt: repertoireIds, variety: 'strict' })(dayIndex, meal, dish, days, used)
  const share = onlyFavoriteIds ? 0 : withRepertoire ? REPERTOIRE_SHARE : await loadFavoriteShare(userId, weekStart, chosenIds, db)
  const withFavorites = (days: DayMenu[]) =>
    withRepertoire
      ? ensureFavoriteShare(days, { share, chosen: repertoireIds, locked: lockedSlots, skippedDays, keep: notDrawn, pick: repertoirePick, reserve: NEW_IDEAS_PER_WEEK, weak: weakDish }).days
      : ensureFavoriteShare(days, { share, chosen: chosenIds, locked: lockedSlots, skippedDays, keep: notDrawn, pick: pickFrom(chosenPool, chosenIds) }).days
  // The new idea: «de diario» (or a «Nunca, pero me apetece») they don't cook yet.
  // M4 (2026-12-01): a proper main with protein first, never greens on their own while there is one.
  // «No, pero me apetece de vez en cuando» (2026-12-03): not two weeks running.
  const wantOften = repertoireAnswers?.want ?? new Set<string>()
  const wantNow = [...(repertoireAnswers?.wantSometimes ?? [])].filter((id) => !lastWeek.some((d) => d.has(id)))
  const want = new Set([...wantOften, ...wantNow])
  const ideaPool = ideaCandidates(drawPool, repertoireIds, want)
  // What stays from outside the repertoire is the household's new idea: never greens on their own.
  const withProperOutsiders = (days: DayMenu[]) =>
    withRepertoire && ideaPool.length
      ? replaceWeakOutsiders(days, { chosen: repertoireIds, weak: weakDish, locked: lockedSlots, skippedDays, keep: notDrawn, pick: pickFrom(ideaPool, undefined, false, { variety: 'prefer' }) }).days
      : days
  const withNewIdea = (days: DayMenu[]) =>
    withRepertoire
      ? reserveNewIdea(days, { count: NEW_IDEAS_PER_WEEK, chosen: repertoireIds, locked: lockedSlots, skippedDays, keep: notDrawn, pick: pickFrom(ideaPool.length ? ideaPool : drawPool.filter((r) => !repertoireIds.has(r.id)), undefined, false, { variety: 'prefer' }) }).days
      : days
  // A1 (2026-12-01): the web sign-up's dishes, without a repertoire, with the generator's rules
  // (season, time, a main, variety first) and never over a batch, the week type's or a locked slot.
  const signupIds = new Set((options.signupRecipeIds ?? []).filter((id) => byId.has(id)))
  const signupPool = drawPool.filter((r) => signupIds.has(r.id))
  const withSignup = (days: DayMenu[]) =>
    !withRepertoire && !onlyFavoriteIds && signupPool.length
      ? ensureFavoriteShare(days, { share: 1, chosen: signupIds, locked: lockedSlots, skippedDays, keep: notDrawn, pick: pickFrom(signupPool, undefined, false, { variety: 'prefer' }) }).days
      : days
  const keepsFor = (recipeId: string, days: number) => {
    const fridgeDays = byId.get(recipeId)?.fridgeDays
    return fridgeDays == null || fridgeDays >= days
  }
  const withBatch = (days: DayMenu[]) =>
    !batchCooking || onlyFavoriteIds
      ? days
      : applyBatchWeek(days, {
          weekStart,
          daysBefore: batchCooking.daysBefore,
          locked: lockedSlots,
          skippedDays,
          keep: notDrawn,
          keeps: keepsFor,
          // A3 (2026-12-01): never dated before today (nor the sign-up day); the substitute from the repertoire first.
          notBefore: madridToday(),
          replace: (dayIndex, meal, dish, keepDays, used) =>
            (withRepertoire
              ? pickFrom(repertoirePool.filter((r) => keepsFor(r.id, keepDays) && !(weekendOnly.has(r.id) && dayIndex < 5)), repertoireIds, true, { budgetExempt: repertoireIds, variety: 'prefer' })(dayIndex, meal, dish, days, used)
              : null) ?? pickFrom(drawPool.filter((r) => keepsFor(r.id, keepDays)))(dayIndex, meal, dish, days, used),
        })
  // The sign-up's dishes, favourites (a batch can cook them), the batch, favourites again where the batch
  // left room, the new idea; and never leftovers of a dish a later step swapped (A3).
  const habits = (days: DayMenu[]) => dropOrphanLeftovers(withProperOutsiders(withNewIdea(withFavorites(withBatch(withFavorites(withSignup(days)))))))

  // Order: the fridge dish (PRO-229) on the drawn week (never on a preset
  // slot), what the household does by hand (PRO-1262), then the «En lugar
  // de …» of a concrete recipe that breaks a restriction, then the week
  // type's tápers (PRO-223).
  // D-1037: the share of its repertoire is measured by whoever saves the week (`trackRepertoireServed`).
  const finish = (days: DayMenu[]) =>
    applyWeekTypeTapers(markWeekTypeConflicts(habits(withFridge(days)), plan.conflicts), plan.tapers, { locked: lockedSlots, skippedDays, template })

  // A dish type with no recipe that fits goes to Cocina's wishes (best effort).
  const wishes = (warnings: string[]) => {
    for (const type of missingDishTypes(warnings)) {
      recordCatalogWish({ dish: dishTypeInfo(type)?.label ?? type, source: 'mimo', userId, householdId }).catch(() => {})
    }
  }

  // PRO-377: dishes of the generated slots not from the favourites (a táper
  // repeats the dinner before; locked slots were not generated).
  // PRO-1340: and how many caprichos the week has (`menu_generated.caprichos`).
  const withShort = (out: { days: DayMenu[]; warnings: string[] }) => ({
    ...(onlyFavoriteIds ? { ...out, favoritesShort: countOutsideFavorites(out.days, onlyFavoriteIds, lockedSlots) } : out),
    caprichos: countCaprichos(out.days, isCaprichoId),
    ...(withRepertoire ? { repertoireIds } : {}),
  })

  if (bestDays) {
    wishes(bestWarnings)
    return withShort({ days: finish(bestDays), warnings: [...plan.warnings, ...bestWarnings] })
  }

  const fallback = buildRandomMenu(
    template,
    drawPool,
    season,
    restrictions,
    rated.favoriteRecipeIds,
    lockedSlots,
    existingDays,
    rated.bannedRecipeIds,
    skippedDays,
    dislikes,
    availableEquipment,
    timeBudgetByDay,
    mealDiners,
    plan.dishCounts,
    rated.likedRecipeIds,
    dinnerAvoidGroups,
    unavailableEquipment,
    onlyFavoriteIds,
    plan.specs,
    tastes,
    everyday,
    menuRules,
    workCapOf,
    onlyFavoriteIds ? undefined : workdayCapOf,
    caprichoRule,
    withRepertoire ? repertoireIds : undefined,
    weekTypeRepertoire,
    dishRules,
  )
  ruleKept = new Set(fallback.ruleSlots)
  wishes(fallback.warnings)
  return withShort({ days: finish(fallback.days), warnings: [...plan.warnings, ...fallback.warnings] })
}

/** PRO-377: recipe dishes outside the favourites, locked slots, tápers and the ficha's fixed dishes (PRO-1141) left out. */
export function countOutsideFavorites(days: DayMenu[], favoriteIds: ReadonlySet<string>, lockedSlots: LockedSlots = {}): number {
  let n = 0
  days.forEach((day, dayIndex) => {
    for (const [meal, slot] of Object.entries(day ?? {})) {
      if (lockedSlots[String(dayIndex)]?.[meal]) continue
      for (const d of slot?.dishes ?? []) {
        if (d.kind === 'recipe' && !(d as RecipeDish).leftoverOf && !d.fixedDish && !favoriteIds.has(d.recipeId)) n++
      }
    }
  })
  return n
}

/**
 * Pure (D-1037, M4 of 2026-12-01): the recipes the week's new idea is drawn
 * from — «de diario» or a «Nunca, pero me apetece», not in the repertoire,
 * a main (or no course) and not a side. Those with a protein (meat, fish,
 * legumes, egg) when there is any: never «Acelgas rehogadas» as a whole meal
 * while a proper dish fits.
 */
export function ideaCandidates<R extends RecipeWithCourse>(pool: readonly R[], repertoireIds: ReadonlySet<string>, want: ReadonlySet<string>): R[] {
  const ideas = pool.filter((r) => !repertoireIds.has(r.id) && (isEverydayRecipe(r) || want.has(r.id)) && (r.course == null || r.course === 'main') && !isSideRecipe(r))
  const withProtein = ideas.filter((r) => mainProteinOf(r) != null)
  return withProtein.length ? withProtein : ideas
}

/**
 * Pure (2026-12-01, simulación del alta): the course a swapped dish is looked
 * for with. A main is looked for as a single dish (main or no course), so the
 * household's recipes with no course («Macarrones de casa», «Pollo empanado»)
 * can take a drawn main's place; before, only `course: 'main'` could.
 */
export function courseForSwap(course: Course | null | undefined): Course | null {
  return course === 'main' ? null : course ?? null
}
