/**
 * What «Cambiar» (`PUT /menu/:menuId/day/:day/meal/:meal`) knows before it
 * re-picks a slot: everyone's allergies and diet (PRO-305), the ficha's
 * dislikes and equipment (PRO-253), cuisines and cooking level (PRO-1201), favourites and «¿Qué tal?» ratings
 * (PRO-111), the week's vetoes and the matchable catalogue. Shared with the
 * review of saved menus when someone's restrictions change (PRO-364), so both
 * pick a replacement the same way. While the household is starting, or once
 * the week has its 2 dishes from outside, it keeps to the `diario` recipes
 * when one fits (PRO-1200, `everydayMenu.ts`).
 *
 * «Cambiar» without a dish (the app's and Mimo's `swap_meal`, 2026-11-19:
 * a khachapuri of 151 min for a Tuesday dinner, a sweet mutabbaq as a
 * Sunday dinner, higadillos twice the same week, hummus for a household that
 * said no legumes) also keeps what the household said about its menu
 * (`menuRules.ts`: weekly limits, light meals), a reasonable time on a
 * working day and, while one fits, a dish whose main food isn't elsewhere in
 * the week and, as a single dish, has protein (`pickForSlot`).
 *
 * PRO-1340: and, with the week, no other capricho once the week has the
 * household's quota of them (`menuCaprichos.ts`); changing the capricho
 * itself may bring another one.
 */
import type { Course, DayMenu, LockedSlots, Meal } from '@ona/shared'
import { EVERYDAY_WORK_MINUTES, detectSeason, weekHolidays } from '@ona/shared'
import { eq } from 'drizzle-orm'
import { db } from '../db/connection.js'
import { userFavorites, users } from '../db/schema.js'
import { mergeRestrictions } from './dietaryRestrictions.js'
import { everydayPolicy, loadIsStarting, slotEveryday } from './everydayMenu.js'
import { loadHouseholdRestrictions, loadSaidPending, withHouseholdRestrictions } from './householdAllergies.js'
import { loadHouseholdRatingSets, withHouseholdRatings } from './householdRatings.js'
import { loadMatchableRecipes } from './matchableRecipes.js'
import { regionFromMemory, slotTimeBudget } from './menuHolidays.js'
import { findForCourse } from './courseAwareMatcher.js'
import { proteinKind } from './tasteDeck.js'
import { isLightDish, limitCounts, mainFoodKey, withinLimits } from './menuRules.js'
import { countChosenCaprichos, householdCaprichos, isCapricho, lunchesAndDinnersOf, weekCaprichoCap } from './menuCaprichos.js'
import type { RecipeWithCourse } from './matchableRecipes.js'
import { loadFichaMenuConstraints, withFichaFilters } from './profile/reader.js'
import { normaliseEquipment, withWorkCapFallback } from './recipeMatcher.js'
import { memoryTastes } from './menuTastes.js'
import { loadHouseholdRepertoireSets } from './tasteStore.js'
import { hasRepertoire } from './menuFavoriteShare.js'
import { schoolDinnerPool } from './schoolMenu.js'
import { resolveScope, scopeWhere } from './scopeResolver.js'
import { getMemoryForUser } from './userMemoryStore.js'

export interface SlotPickMenu {
  userId: string
  householdId: string | null
  weekStart: string
  bannedRecipeIds: string[] | null
  /** Meals chosen by hand (PRO-1175, `LockedSlots`): their caprichos don't count (PRO-1340). */
  locked?: unknown
}

export type SlotPickContext = Awaited<ReturnType<typeof loadSlotPickContext>>

/**
 * The owner's memory and the allergies and diet of the whole household (PRO-305), like the weekly menu.
 * PRO-1378: `strict` (a dish changed on its own) throws on a read error instead of a shorter list.
 */
export async function loadMenuRestrictions(menu: Pick<SlotPickMenu, 'userId'>, opts: { strict?: boolean } = {}) {
  const [user] = await db
    .select({ restrictions: users.restrictions })
    .from(users)
    .where(eq(users.id, menu.userId))
    .limit(1)
  const memory = opts.strict ? await getMemoryForUser(menu.userId) : await getMemoryForUser(menu.userId).catch(() => null)
  const own = mergeRestrictions(user?.restrictions, memory)
  const restrictions = opts.strict
    ? await withHouseholdRestrictions(own, menu.userId, db, (id, d) => loadHouseholdRestrictions(id, d, { strict: true }), loadSaidPending, { strict: true })
    : await withHouseholdRestrictions(own, menu.userId)
  return { memory, restrictions }
}

/** Everything that doesn't depend on the slot. `requesterId`: who asked (their visible recipes and ratings). */
export async function loadSlotPickContext(menu: SlotPickMenu, requesterId: string) {
  // Restrictions + dislikes from long-term memory.
  const { memory, restrictions } = await loadMenuRestrictions(menu)
  const dislikesValue = memory?.dislikes?.value
  const equipmentValue = memory?.equipment?.value
  // The household's ficha on top (PRO-253): dislikes of every member, equipment missing right now;
  // cuisines and cooking level as weights (PRO-1201).
  const { dislikes, availableEquipment, unavailableEquipment, tastes, weeklyLimits, lightMeals, efforts } = withFichaFilters(
    {
      dislikes: Array.isArray(dislikesValue) ? (dislikesValue as string[]) : [],
      availableEquipment: Array.isArray(equipmentValue) ? new Set<string>((equipmentValue as string[]).map(normaliseEquipment)) : undefined,
      tastes: memoryTastes(memory),
      notes: [memory?.notes?.value, memory?.nutrition_principles?.value].flatMap((v) => (Array.isArray(v) ? v : [])),
    },
    await loadFichaMenuConstraints(menu.userId),
  )

  // Fetch favorites — household-scoped when the flag is on so the
  // matcher boosts recipes any household member has starred.
  const favScope = await resolveScope(menu.userId)
  const favRows = await db
    .select({ recipeId: userFavorites.recipeId })
    .from(userFavorites)
    .where(scopeWhere(userFavorites.userId, userFavorites.householdId, favScope))

  // PRO-1340: the household's favourites never count as the week's capricho.
  const favorites: ReadonlySet<string> = new Set<string>(favRows.map((f: any) => f.recipeId))
  // «¿Qué tal?» ratings (PRO-111): 5 stars boost, 1 star never auto-picked.
  const rated = withHouseholdRatings(
    new Set<string>(favorites),
    new Set(menu.bannedRecipeIds ?? []),
    await loadHouseholdRatingSets(requesterId),
  )

  // Same loader as the weekly generator: visibility, fit maps, frequency, allergens.
  const recipes = await loadMatchableRecipes(requesterId)

  // PRO-1200: «de diario» while starting, at most 2 from outside a week after.
  const everyday = everydayPolicy(recipes, await loadIsStarting(menu.userId, menu.weekStart), [...rated.favoriteRecipeIds, ...rated.likedRecipeIds])

  // D-1037 audit: «Cambiar» tries first the household's repertoire not already in the week.
  const answers = await loadHouseholdRepertoireSets(menu.userId).catch(() => null)
  const repertoire = answers && hasRepertoire(answers.all.size) ? answers.all : new Set<string>()

  return { memory, restrictions, dislikes, availableEquipment, unavailableEquipment, tastes, rated, favorites, recipes, everyday, season: detectSeason(), weeklyLimits, lightMeals, efforts, repertoire }
}

/** A working day's lunch or dinner, when the household said no time: at most this, in total. */
export const WORKDAY_MAX_MINUTES = 60

/** Minutes a recipe takes in total, when known (total, else prep + cook). */
export function totalMinutesOf(r: { totalTime?: number | null; prepTime?: number | null; cookTime?: number | null }): number | null {
  if (r.totalTime && r.totalTime > 0) return r.totalTime
  const sum = (r.prepTime ?? 0) + (r.cookTime ?? 0)
  return sum > 0 ? sum : null
}

/** A working day's lunch or dinner: at most `cap` minutes in total; unknown times pass (the weekly generator too, PRO-1262). */
export function withinWorkday<T extends { totalTime?: number | null; prepTime?: number | null; cookTime?: number | null }>(pool: T[], cap: number): T[] {
  return pool.filter((r) => { const t = totalMinutesOf(r); return t == null || t <= cap })
}

/**
 * Pure: the week's recipes outside one slot (`days`, the menu as it is),
 * looked up in `byId`.
 */
function weekRecipesBut<T>(days: readonly DayMenu[], byId: ReadonlyMap<string, T>, dayIndex: number, meal: string): T[] {
  const out: T[] = []
  days.forEach((day, d) => {
    for (const [m, slot] of Object.entries(day ?? {})) {
      if (d === dayIndex && m === meal) continue
      for (const dish of slot?.dishes ?? []) {
        const r = dish.kind === 'recipe' ? byId.get(dish.recipeId) : undefined
        if (r) out.push(r)
      }
    }
  })
  return out
}

export interface SlotRulesInput {
  meal: string
  dayIndex: number
  /** The week as it is (the slot being changed is left out). */
  days?: readonly DayMenu[]
  weeklyLimits: SlotPickContext['weeklyLimits']
  lightMeals: readonly string[]
  /** Lunch or dinner of a working day (not a holiday) with no time said for it. */
  workdayCap: number | null
  /** Every recipe the week may hold, by id (to read the other slots). */
  byId: ReadonlyMap<string, RecipeWithCourse>
}

/**
 * Pure: the slot's pool with the household's menu rules (a weekly limit
 * already reached, light meals, the working-day time cap; all hard), and the
 * preferred part of it: no main food already elsewhere in the week.
 */
export function applySlotRules<T extends RecipeWithCourse>(pool: T[], i: SlotRulesInput): { pool: T[]; preferred: T[] } {
  const week = i.days ? weekRecipesBut(i.days, i.byId, i.dayIndex, i.meal) : []
  let out = pool
  if (i.weeklyLimits.length) out = withinLimits(out, i.weeklyLimits, limitCounts(i.weeklyLimits, week))
  if (i.lightMeals.includes(i.meal)) out = out.filter((r) => isLightDish(r))
  if (i.workdayCap) out = withinWorkday(out, i.workdayCap)
  const keys = new Set(week.map((r) => mainFoodKey(r)).filter((k): k is string => !!k))
  const preferred = keys.size ? out.filter((r) => { const k = mainFoodKey(r); return !k || !keys.has(k) }) : out
  return { pool: out, preferred }
}

/**
 * Pure: a recipe for one dish of the slot. In order: the preferred pool with
 * a protein (a single dish or a main), the preferred pool, then the whole
 * pool. `narrow` keeps each to a dish type (the week type's, a chip's).
 */
export function pickForSlot<T extends RecipeWithCourse>(
  pick: { pool: T[]; preferred?: T[]; options: Parameters<typeof findForCourse>[2] },
  course: Course | null,
  narrow: (p: T[]) => T[] = (p) => p,
): T | undefined {
  const preferred = pick.preferred ?? pick.pool
  const savoury = (course === null || course === 'main') && (pick.options.meal === 'lunch' || pick.options.meal === 'dinner')
  const tries = [...(savoury ? [preferred.filter((r) => proteinKind({ name: r.name, ingredients: r.ingredients ?? [] }) !== 'verdura')] : []), preferred, pick.pool]
  // D-1028: every pool within the work cap first, then without it.
  return withWorkCapFallback(pick.options, (o) => {
    for (const p of tries) {
      const found = findForCourse(narrow(p), course, o) as T | undefined
      if (found) return found
    }
    return undefined
  })
}

/**
 * Pure (PRO-1340): whether one slot's change may bring a capricho: not once
 * the rest of the week has the household's quota of them (its favourites and
 * the meals chosen by hand left out).
 */
export function slotCaprichoOptions(
  days: readonly DayMenu[],
  dayIndex: number,
  meal: string,
  i: { byId: ReadonlyMap<string, { internalTags?: string[] | null }>; favorites: ReadonlySet<string>; quota: unknown; locked?: LockedSlots | null },
): { noCaprichos: boolean; caprichoExempt: ReadonlySet<string> } {
  const cap = weekCaprichoCap(householdCaprichos(i.quota), lunchesAndDinnersOf(days as ReadonlyArray<Record<string, unknown>>))
  const chosen = countChosenCaprichos(days, (id) => isCapricho(i.byId.get(id)), { exempt: i.favorites }, { locked: i.locked, skip: { dayIndex, meal } })
  return { noCaprichos: chosen >= cap, caprichoExempt: i.favorites }
}

/**
 * The pool and the matcher options for one slot. With `days` (the week as it
 * is), also the household's menu rules and the preferred pool (`applySlotRules`).
 */
export async function slotPickOptions(ctx: SlotPickContext, menu: SlotPickMenu, dayIndex: number, meal: string, usedRecipeIds: Set<string>, days?: readonly DayMenu[]) {
  const school = await schoolDinnerPool(ctx.recipes, menu, dayIndex, meal)
  // The day's limit: what the household said (memory, else an `effort` of the ficha), else a working-day cap.
  const said = slotTimeBudget(ctx.memory, menu.weekStart, dayIndex)
  const effort = ctx.efforts?.find((e) => e.meal === meal && e.days.includes(dayIndex))
  const start = typeof menu.weekStart === 'string' ? menu.weekStart : String(menu.weekStart)
  const holiday = weekHolidays(start.slice(0, 10), regionFromMemory(ctx.memory?.region?.value)).some((h) => h.dayIndex === dayIndex)
  const workdayCap = !said && (meal === 'lunch' || meal === 'dinner') && dayIndex < 5 && !holiday ? effort?.totalMinutes ?? WORKDAY_MAX_MINUTES : null
  const byId = new Map(ctx.recipes.map((r) => [r.id, r as RecipeWithCourse]))
  const { pool, preferred } = applySlotRules(school as RecipeWithCourse[], {
    meal,
    dayIndex,
    days,
    weeklyLimits: ctx.weeklyLimits ?? [],
    lightMeals: ctx.lightMeals ?? [],
    workdayCap,
    byId,
  })
  // D-1037 audit: with the week, the repertoire's recipes not in it (nor in this slot) go first.
  const inSlot = new Set((days?.[dayIndex]?.[meal]?.dishes ?? []).flatMap((d) => (d.kind === 'recipe' ? [d.recipeId] : [])))
  const fromRepertoire = days && ctx.repertoire?.size ? preferred.filter((r) => ctx.repertoire!.has(r.id) && !usedRecipeIds.has(r.id) && !inSlot.has(r.id)) : []
  const options = {
    meal: meal as Meal,
    season: ctx.season,
    usedRecipeIds,
    restrictions: ctx.restrictions,
    ...ctx.rated,
    dislikes: ctx.dislikes,
    availableEquipment: ctx.availableEquipment,
    unavailableEquipment: ctx.unavailableEquipment,
    tastes: ctx.tastes,
    // PRO-138: the day's limit on total or hands-on time.
    timeBudget: said,
    // D-1028: 30 min of the cook's time at most, save on a holiday (`withWorkCapFallback`).
    workCap: holiday ? null : EVERYDAY_WORK_MINUTES,
    // PRO-1200: the rest of the week's dishes say how many from outside are left.
    everyday: slotEveryday(ctx.everyday, usedRecipeIds),
    // PRO-1340: the week's caprichos (not on a holiday), with `withWorkCapFallback`.
    ...(days && !holiday ? slotCaprichoOptions(days, dayIndex, meal, { byId, favorites: ctx.repertoire.size ? new Set([...ctx.favorites, ...ctx.repertoire]) : ctx.favorites, quota: ctx.memory?.caprichos_per_week?.value, locked: (menu.locked ?? null) as LockedSlots | null }) : {}),
  }
  return { pool, options, preferred: fromRepertoire.length ? fromRepertoire : preferred }
}
