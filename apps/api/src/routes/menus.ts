import { Router } from 'express'
import { awaitOnboardingAnalysis } from '../services/onboardingMemoryAnalysis.js'
import { visibleAuthorIds, visibleRecipeWhere } from '../services/recipeVisibility.js'
import { loadMatchableRecipes } from '../services/matchableRecipes.js'
import { requestCatalogPhotos } from '../services/catalogImageOnDemand.js'
import { mergeRestrictions } from '../services/dietaryRestrictions.js'
import { withHouseholdRestrictions } from '../services/householdAllergies.js'
import { keepLockedSlots, loadPreviousWeek, loadWeekIsUnfilled, menuHasDishes, unskipDay } from '../services/menuWeek.js'
import { adjustWeekInPlace } from '../services/weekPlan.js'
import { eq, and, asc, desc, inArray } from 'drizzle-orm'
import { db } from '../db/connection.js'
import { menus, menuEdits, users } from '../db/schema.js'
import { authMiddleware, type AuthRequest } from '../middleware/auth.js'
import { validate } from '../middleware/validate.js'
import { dishKey, slotKey, MENU_CHANGED_CODE, MOVE_CLOSED_CODE, MOVE_CLOSED_TEXT, moveClosedReason, fridgeTextOf, FRIDGE_HEALTH_QUESTION_CODE, type FridgeHealthQuestion, type WeekPlan, generateMenuSchema, weekPlanAdjustSchema, isFixedDish, isTaperDish, lockMealSchema, MEALS, courseSchema, weekTypeSlotAt, isDishType, dishTypeInfo, swapLocks, withLock, weekTypeOptionSchema, pastDayIndexes, isTaperVariant, isValidBatchDate, addDaysIso, BATCH_MAX_DAYS_BEFORE } from '@ona/shared'
import type { DayMenu, DayTemplate, Dish, LockedSlots, Meal, MealSlot, MenuFit, RecipeDish, WeekTypeOption } from '@ona/shared'
import { applyTaper, removeTaper } from '../services/taper.js'
import { loadMoveContext, loadMoveRecipes, moveWarnings } from '../services/menuMoveCheck.js'
import { linkWrittenWeekTypeDishes } from '../services/weekTypeWrittenDish.js'
import { prepareFridgeForMenu } from '../services/fridgeReader.js'
import { currentWeekStart, fromWeekTypeOf, isChildOfHousehold, loadWeekTypeForUser, poolForSwap, poolOfChipType, saveWeekTypeSlots, weekTypeDishTypeAt, weekTypeMealChange, weekTypeSlotSaving } from '../services/weekType.js'
import { planWeekType } from '../services/weekTypePlan.js'
import { currentMenuFit, evaluateAndSaveMenuFit } from '../services/menuFit.js'
import { findRecipeForSlot, normaliseEquipment, relaxedFind, withWorkCapFallback, type RecipeWithIngredients } from '../services/recipeMatcher.js'
import { findForCourse } from '../services/courseAwareMatcher.js'
import { loadHouseholdRatingSets, withHouseholdRatings } from '../services/householdRatings.js'
import { addDish, removeDishAt, patchDish, reorderDish, coursesFor, moveSlotInWeek, isLeftoverSource } from '../services/menuDishes.js'
import { getMemoryForUser } from '../services/userMemoryStore.js'
import { loadFichaMenuConstraints, withFichaFilters } from '../services/profile/reader.js'
import { generateAndSaveMenu } from '../services/menuGenerate.js'
import { autoplanNoticeFor, markAutoplanViewed, noteAutoplanChange, noteAutoplanChangeForMenu } from '../services/weeklyAutoplan.js'
import { loadSlotPickContext, pickForSlot, slotPickOptions } from '../services/menuSlotPick.js'
import { memoryTastes } from '../services/menuTastes.js'
import {
  menuEditWho,
  recordMenuEdits,
  slotDiff,
  slotRemoved,
  slotRecipes,
  moveChanges,
  dishRecipe,
  type MenuEditChange,
} from '../services/menuEdits.js'
import { dayTimeBudget, detectSeason } from '@ona/shared'
import { schoolDinnerPool } from '../services/schoolMenu.js'
import { slotTimeBudget, slotWorkCap } from '../services/menuHolidays.js'
import { requestChannel, setRouteUsageProps } from '../services/usageEvents.js'
import { isCapricho } from '../services/menuCaprichos.js'
import { madridParts } from '../services/madridTime.js'
import { recipeIngredients, ingredients, recipes, userFavorites } from '../db/schema.js'
import { resolveScope, scopeWhere, getPrimaryHouseholdId, canAccessRow } from '../services/scopeResolver.js'
import { loadHouseholdRepertoireSets, repertoireMarkOf } from '../services/tasteStore.js'
import {
  enqueuePrepAlertsForMenu,
  clearPendingForMenu,
} from '../services/notificationScheduler.js'
import { z } from 'zod'

const router = Router()

/**
 * A change by position may carry what it expects to find there (`expect`:
 * `dishKey` / `slotKey` from `@ona/shared`; in the query for DELETE, in the
 * body otherwise). The web sends its changes one after the other while they
 * are already on screen; if one fails, the next one's «position 1» may be
 * another dish (2026-11-10: «Quitar Pan» would have removed Romanescu). When
 * it doesn't hold: 409 `MENU_CHANGED` and nothing is written. Without
 * `expect` (Mimo, an older app) there is no check.
 */
function expectedOf(req: AuthRequest, field = 'expect'): string | null {
  const q = req.query?.[field]
  if (typeof q === 'string' && q !== '') return q
  const b = (req.body as Record<string, unknown> | undefined)?.[field]
  return typeof b === 'string' && b !== '' ? b : null
}
function expectationFails(res: import('express').Response, expected: string | null, actual: string): boolean {
  if (expected == null || expected === actual) return false
  res.status(409).json({ error: 'El menú ha cambiado mientras tanto: vuelve a intentarlo.', code: MENU_CHANGED_CODE })
  return true
}

/**
 * PRO-220: a dish chosen or changed by hand (also late, «a las 13:00 la
 * cena») gets its prep alerts now. Clears the menu's pending ones first so
 * old-recipe alerts disappear. Best-effort, never blocks the response.
 */
function refreshPrepAlerts(menuId: string): void {
  ;(async () => {
    try {
      await clearPendingForMenu(menuId)
      await enqueuePrepAlertsForMenu(menuId)
    } catch (err) {
      console.warn('[menus] re-enqueue prep alerts failed:', err)
    }
  })()
}

/**
 * Allow only the canonical meal types in the slot-mutation routes. Without
 * this, a malicious caller could persist `meal: 'foo'` in the menu jsonb and
 * the shopping list aggregator would skip it silently. PUT keeps its current
 * lenient behavior to avoid breaking clients that already rely on it.
 */
const MEAL_VALUES = new Set<string>(MEALS)
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function isValidUuid(s: unknown): s is string {
  return typeof s === 'string' && UUID_RE.test(s)
}
/** The recipes the week already has, but the one slot that is being changed. */
function usedRecipeIdsBut(days: DayMenu[], dayIndex: number, meal: string): Set<string> {
  const used = new Set<string>()
  days.forEach((day, d) => {
    for (const [m, s] of Object.entries(day ?? {})) {
      if (!s || (d === dayIndex && m === meal)) continue
      for (const dish of s.dishes ?? []) if (dish.kind === 'recipe') used.add(dish.recipeId)
    }
  })
  return used
}

function isValidMeal(meal: string): meal is Meal {
  return MEAL_VALUES.has(meal)
}

/**
 * Resolve `image_url` for every recipe referenced by the menu and attach it
 * to each slot. The JSONB only stores recipeId/name — keeping the URL
 * persisted there would go stale on regenerate-image. Single SELECT for the
 * whole week.
 */
async function hydrateMenuImages<T extends { days: unknown }>(stored: T): Promise<T> {
  // PRO-1367: a dish the week type wrote by the name of one of the household's recipes goes out as it.
  const menu = await linkWrittenWeekTypeDishes(stored)
  const days = (menu.days as DayMenu[] | null | undefined) ?? []
  const ids = new Set<string>()
  for (const day of days) {
    for (const meal of Object.keys(day)) {
      const slot = day[meal] as MealSlot | undefined
      if (!slot) continue
      // New multi-dish shape: iterate dishes[]
      if (Array.isArray(slot.dishes)) {
        for (const dish of slot.dishes) {
          if (dish.kind === 'recipe') ids.add(dish.recipeId)
        }
      }
    }
  }
  if (ids.size === 0) return menu
  const rows = await db
    .select({
      id: recipes.id,
      authorId: recipes.authorId,
      status: recipes.status,
      imageUrl: recipes.imageUrl,
      // PRO-240: dishes saved without a name (Mimo's tápers, the recipes it
      // creates) get it from the recipe.
      name: recipes.name,
      // Hydrating prep + total time so the week-list view can show a time
      // chip on every row without an extra per-recipe fetch. Pulled from
      // the same `recipes` row that already gives us the image URL.
      prepTime: recipes.prepTime,
      totalTime: recipes.totalTime,
      // D-1028: «Esta semana: 2 h 40 min de cocina» sums the work.
      activeTime: recipes.activeTime,
      // Hydrate course so the UI shows the correct "Entrante / Principal /
      // Postre" eyebrow on multi-dish slots, including legacy rows persisted
      // before course tagging existed.
      course: recipes.course,
      // PRO-1186: «Guardar en mi semana tipo» offers the recipe's dish types.
      dishTypes: recipes.dishTypes,
    })
    .from(recipes)
    .where(inArray(recipes.id, [...ids]))
  // PRO-154: a catalogue recipe gets its photo the first time it's in a menu.
  requestCatalogPhotos(rows)
  // «Lo cocináis»: the household's repertoire, for the mark on the menu's cards (left out on a read error).
  const menuOwner = (menu as { userId?: string | null }).userId ?? null
  const repertoire = menuOwner ? await loadHouseholdRepertoireSets(menuOwner).catch(() => null) : null
  const recipeById = new Map(
    rows.map((r) => [
      r.id,
      { name: r.name, imageUrl: r.imageUrl, prepTime: r.prepTime, totalTime: r.totalTime, activeTime: r.activeTime, course: r.course, dishTypes: r.dishTypes ?? null },
    ]),
  )
  const hydratedDays = days.map((day) => {
    const next: DayMenu = {}
    for (const meal of Object.keys(day)) {
      const slot = day[meal] as MealSlot | undefined
      if (!slot) continue
      if (Array.isArray(slot.dishes)) {
        const hydratedDishes: Dish[] = slot.dishes.map((dish) => {
          if (dish.kind !== 'recipe') return dish
          const info = recipeById.get(dish.recipeId)
          const persisted = (dish as { course?: 'starter' | 'main' | 'dessert' | null }).course
          const hydratedCourse: 'starter' | 'main' | 'dessert' | null =
            persisted ??
            (info?.course === 'starter' || info?.course === 'main' || info?.course === 'dessert'
              ? info.course
              : null)
          return {
            ...dish,
            recipeName: dish.recipeName?.trim() ? dish.recipeName : info?.name ?? dish.recipeName,
            imageUrl: info?.imageUrl ?? null,
            prepTime: info?.prepTime ?? null,
            totalTime: info?.totalTime ?? null,
            activeTime: info?.activeTime ?? null,
            dishTypes: info?.dishTypes ?? null,
            // Never persisted: undefined drops a stale one from the JSON.
            repertoire: (repertoire && repertoireMarkOf(repertoire, dish.recipeId)) || undefined,
            // Persisted course (set when the dish was added) wins; otherwise
            // hydrate from the joined recipes.course so the UI eyebrow shows
            // the right label on legacy slots.
            course: hydratedCourse,
          }
        })
        next[meal] = { ...slot, dishes: hydratedDishes }
      } else {
        next[meal] = slot
      }
    }
    return next
  })
  // PRO-1051: the verdict as of the week now, not as it was when made.
  const fit = (menu as { fit?: MenuFit | null }).fit
  if (!fit) return { ...menu, days: hydratedDays }
  const userId = (menu as { userId?: string | null }).userId ?? null
  return { ...menu, days: hydratedDays, fit: await currentMenuFit({ fit, days: hydratedDays, userId }) }
}

// POST /menu/generate - requires auth; a caller may only (re)generate their
// own menu. The `userId` in the body must match the authenticated user — the
// route used to be open (anyone could overwrite any user's week by passing
// their id), which is the IDOR this guard closes.
// The Gratis plan (PRO-385, D-158) generates its week too: no plan guard here.
router.post('/menu/generate', authMiddleware, validate(generateMenuSchema), async (req: AuthRequest, res) => {
  try {
    const { userId, weekStart, customTemplate, empty, force, weekPlan, fromDate, onlyFavorites, auto } = req.body

    if (userId !== req.userId) {
      res.status(403).json({ error: 'No puedes generar el menú de otro usuario.' })
      return
    }

    // PRO-242: right after the sign-up, the AI is still reading «Cuéntanos tu
    // caso» (memory + who eats at home): wait for it, at most 15 s.
    if (!empty) await awaitOnboardingAnalysis(userId)

    // PR 1B: writes dual-populate `household_id` so the column stays
    // consistent; loadPreviousWeek reads by household scope when it's on.
    const householdId = await getPrimaryHouseholdId(userId)

    // Preserve the user's manual shaping across regenerate: locked slots,
    // vetoed recipes and "sin cocinar" days carry into the new row
    // (services/menuWeek.ts). The previous row stays in the DB as history;
    // the new row is what the UI reads.
    const previous = await loadPreviousWeek(userId, weekStart)
    const carryBanned = previous.bannedRecipeIds
    const carrySkipped = previous.skippedDays

    // Empty branch — skip the matcher entirely. Used by "Vaciar semana"
    // and "Empezar de cero". We honour the user's mealTemplate so the
    // slots that appear match what they normally plan.
    if (empty) {
      // Never wipe a week with dishes unless the user confirmed it ("Vaciar
      // semana" sends force). The /menu page auto-creates an empty week when
      // it thinks there's none; a failed GET must not turn into data loss.
      if (!force && menuHasDishes(previous.days)) {
        res.status(409).json({
          error: 'Esta semana ya tiene platos. Confirma que quieres vaciarla.',
          code: 'MENU_NOT_EMPTY',
        })
        return
      }
      // The household's «semana tipo» (D-182): its meals, «no hay» left out.
      const tpl: DayTemplate[] = customTemplate ?? planWeekType((await loadWeekTypeForUser(userId)).days, weekStart, { recipes: [], restrictions: [] }).template
      const days = tpl.map((dayTpl, i) => {
        const day: Record<string, { dishes: [] }> = {}
        // A «sin cocinar» day stays without slots (PRO-115): emptying or
        // healing the week must not bring its meals back as empty holes.
        if (carrySkipped.has(i)) return day
        for (const meal of ['breakfast', 'lunch', 'dinner', 'snack'] as const) {
          if (dayTpl[meal]) day[meal] = { dishes: [] }
        }
        return day
      })
      // Locked slots survive "Vaciar semana" too: a lock means "don't touch".
      keepLockedSlots(days as DayMenu[], previous.days, previous.locked)
      const [menu] = await db
        .insert(menus)
        .values({
          userId,
          householdId,
          weekStart,
          days,
          locked: previous.locked,
          bannedRecipeIds: [...carryBanned],
          skippedDays: [...carrySkipped],
        })
        .returning()
      const hydrated = await hydrateMenuImages(menu)
      res.status(201).json({ ...hydrated, warnings: [] })
      return
    }

    // 2026-12-09 · «La semana tipo, aplicada»: the page opened a week nobody
    // filled. Generated only while that is still true (another phone, the
    // Thursday autopilot or a week emptied on purpose → the week as it is),
    // and with no AI call: nobody asked for it, they only opened the week.
    if (auto) {
      if (previous.menuId && !(await loadWeekIsUnfilled(userId, weekStart))) {
        const [current] = await db.select().from(menus).where(eq(menus.id, previous.menuId)).limit(1)
        if (current) {
          res.status(200).json({ ...(await hydrateMenuImages(current)), warnings: [] })
          return
        }
      }
      const made = await generateAndSaveMenu({ userId, weekStart, previous, shadow: false })
      if (typeof made.caprichos === 'number') setRouteUsageProps(res, 'menu_generated', { caprichos: made.caprichos })
      const hydratedAuto = await hydrateMenuImages(made.menu)
      res.status(201).json({ ...hydratedAuto, warnings: made.warnings })
      return
    }

    // PRO-295 · «¿Qué te queda en la nevera?»: Claude reads the text into
    // foods for the despensa; if it talks about an allergy or intolerance,
    // the week waits until the person says whether to save it (409 with the
    // question; the page asks and sends `weekPlan.fridgeAnswer`).
    let plan: WeekPlan | undefined = weekPlan
    const fridgeText = fridgeTextOf(weekPlan)
    if (fridgeText) {
      const gate = await prepareFridgeForMenu(userId, fridgeText, weekPlan?.fridgeAnswer, 'web')
      if (gate.status !== 'ready') {
        const question: FridgeHealthQuestion = {
          restrictions: gate.restrictions,
          quote: gate.quote,
          needsConsent: gate.status === 'needs_consent' || (gate.status === 'ask' && gate.needsConsent),
        }
        res.status(409).json({
          error: 'En la nevera hablas de una alergia o intolerancia: dime si la guardo antes de generar el menú.',
          code: FRIDGE_HEALTH_QUESTION_CODE,
          question,
        })
        return
      }
      plan = { ...weekPlan, fridgeItems: gate.items }
    }

    // Generate the menu (services/menuGenerate.ts, also Mimo's Thursday week,
    // PRO-381). PRO-244: the first menu starts on the sign-up day — days
    // before `fromDate` are left out of generation (no dishes, nothing on the
    // list); they are not stored as "sin cocinar".
    // PRO-377: `onlyFavorites` — «Rehacer la semana con mis favoritas».
    const { menu, days, warnings, favoritesShort, caprichos } = await generateAndSaveMenu({
      userId,
      weekStart,
      customTemplate,
      weekPlan: plan,
      fromDate,
      onlyFavorites: onlyFavorites === true,
      previous,
    })

    // PRO-1340: how many caprichos the week has, in `menu_generated`.
    if (typeof caprichos === 'number') setRouteUsageProps(res, 'menu_generated', { caprichos })

    // PRO-381: redoing the week Mimo left done on Thursday is changing it.
    noteAutoplanChange(userId, weekStart, menuEditWho(req).channel)

    // «Cuánto ha acertado» (PRO-155): one small Haiku call, stored on the
    // row. Null (no key, error, slow) → the menu goes out without the line.
    const fit = await evaluateAndSaveMenuFit({ userId, menuId: menu.id, days })

    const hydrated = await hydrateMenuImages(menu)
    res.status(201).json({ ...hydrated, fit, warnings, ...(favoritesShort !== undefined ? { favoritesShort } : {}) })
  } catch (err) {
    console.error('Generate menu error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// All remaining routes require auth
router.use(authMiddleware)

// PRO-381 · Piloto automático: the card «Mimo os ha dejado hecha la semana…»
// on /menu (null when there is nothing to show). Declared before the
// `:menuId` routes so «autoplan» is never read as a menu id.
router.get('/menu/autoplan', async (req: AuthRequest, res) => {
  try {
    res.json({ notice: await autoplanNoticeFor(req.userId!) })
  } catch (err) {
    console.error('Autoplan notice error:', err)
    res.json({ notice: null })
  }
})

// The person opened that week: the card goes (once per person, `autoplan_viewed`).
router.post('/menu/autoplan/viewed', async (req: AuthRequest, res) => {
  const weekStart = typeof req.body?.weekStart === 'string' ? req.body.weekStart : ''
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart)) {
    res.status(400).json({ error: 'weekStart (YYYY-MM-DD) es obligatorio.' })
    return
  }
  try {
    res.json({ ok: await markAutoplanViewed(req.userId!, weekStart) })
  } catch (err) {
    console.error('Autoplan viewed error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

/**
 * IDOR guard for every `/menu/:menuId/...` mutation route. The slot routes
 * fetch the menu by id for their own logic, but they used to do so with NO
 * ownership check — any authenticated user could mutate any menu by id. This
 * param middleware runs once per matched `:menuId` route (after authMiddleware
 * has set `req.userId`) and rejects rows the caller can't reach:
 *   - 400 if the id isn't a UUID
 *   - 404 if no such menu
 *   - 403 if it exists but belongs to another user / household
 * Owner-or-same-household access mirrors the shopping list rule.
 */
router.param('menuId', async (req: AuthRequest, res, next, menuId) => {
  try {
    if (typeof menuId !== 'string' || !UUID_RE.test(menuId)) {
      res.status(400).json({ error: 'menuId must be a UUID' })
      return
    }
    const [row] = await db
      .select({ userId: menus.userId, householdId: menus.householdId })
      .from(menus)
      .where(eq(menus.id, menuId))
      .limit(1)
    if (!row) {
      res.status(404).json({ error: 'Menu not found' })
      return
    }
    const scope = await resolveScope(req.userId!)
    if (!canAccessRow(row, req.userId!, scope)) {
      res.status(403).json({ error: 'No tienes acceso a este menú.' })
      return
    }
    next()
  } catch (err) {
    next(err)
  }
})

/**
 * Resolve the read scope for a `:userId`-path route, enforcing that the
 * caller can only read their own menus — or, when household scope is on, those
 * of a fellow household member. The scope is always derived from the *token*
 * (`callerId`), never the path param, so passing someone else's id can never
 * widen what comes back.
 */
async function resolveReadScopeForCaller(callerId: string, pathUserId: string) {
  const scope = await resolveScope(callerId)
  if (callerId === pathUserId) return { scope, allowed: true as const }
  if (scope.kind === 'household') {
    const otherHousehold = await getPrimaryHouseholdId(pathUserId)
    if (otherHousehold && otherHousehold === scope.value) {
      return { scope, allowed: true as const }
    }
  }
  return { scope, allowed: false as const }
}

// GET /menu/:menuId/edits — the menu's change log (PRO-149), oldest first.
// Same access as every `/menu/:menuId` route (param guard above). Declared
// before `/menu/:userId/:weekId`, which would otherwise swallow the path. Read by the
// household's «ficha viva» and by the route smoke test; no UI yet.
router.get('/menu/:menuId/edits', async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(menuEdits)
      .where(eq(menuEdits.menuId, String(req.params.menuId)))
      .orderBy(asc(menuEdits.createdAt))
    res.json(rows)
  } catch (err) {
    console.error('Menu edits error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// GET /menu/:userId/history - list past menus
router.get('/menu/:userId/history', async (req: AuthRequest, res) => {
  try {
    const userId = String(req.params.userId)
    const { scope, allowed } = await resolveReadScopeForCaller(req.userId!, userId)
    if (!allowed) {
      res.status(403).json({ error: 'No tienes acceso a estos menús.' })
      return
    }

    const results = await db
      .select({
        id: menus.id,
        weekStart: menus.weekStart,
        createdAt: menus.createdAt,
      })
      .from(menus)
      .where(scopeWhere(menus.userId, menus.householdId, scope))
      .orderBy(menus.createdAt)

    res.json(results.reverse())
  } catch (err) {
    console.error('Menu history error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// GET /menu/:userId/:weekId
router.get('/menu/:userId/:weekId', async (req: AuthRequest, res) => {
  try {
    const userId = String(req.params.userId)
    const weekId = String(req.params.weekId)
    const { scope, allowed } = await resolveReadScopeForCaller(req.userId!, userId)
    if (!allowed) {
      res.status(403).json({ error: 'No tienes acceso a este menú.' })
      return
    }

    const [menu] = await db
      .select()
      .from(menus)
      .where(and(scopeWhere(menus.userId, menus.householdId, scope), eq(menus.weekStart, weekId)))
      .orderBy(desc(menus.createdAt))
      .limit(1)

    if (!menu) {
      res.status(404).json({ error: 'Menu not found' })
      return
    }

    // 2026-12-09: a week with no dishes says whether it was ever filled (the
    // page fills the empty row of a visit with the semana tipo; never a week
    // emptied on purpose). One more read, only for a week without dishes.
    const neverFilled = menuHasDishes(menu.days as DayMenu[]) ? undefined : await loadWeekIsUnfilled(req.userId!, weekId)
    res.json({ ...(await hydrateMenuImages(menu)), ...(neverFilled ? { neverFilled: true } : {}) })
  } catch (err) {
    console.error('Get menu error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// PUT /menu/:menuId/day/:day/meal/:meal - regenerate one specific meal slot
router.put('/menu/:menuId/day/:day/meal/:meal', async (req: AuthRequest, res) => {
  try {
    const menuId = String(req.params.menuId)
    const day = String(req.params.day)
    const meal = String(req.params.meal)
    const dayIndex = parseInt(day, 10)

    // Fetch existing menu
    const [menu] = await db
      .select()
      .from(menus)
      .where(eq(menus.id, menuId))
      .limit(1)

    if (!menu) {
      res.status(404).json({ error: 'Menu not found' })
      return
    }

    const days = menu.days as DayMenu[]

    if (dayIndex < 0 || dayIndex >= days.length) {
      res.status(400).json({ error: 'Invalid day index' })
      return
    }

    // A locked meal can be changed (PRO-1175): the lock only keeps it when
    // the week is redone. A dish chosen by hand (a recipe or a written dish)
    // locks it (`withLock`); one Mimoia draws leaves the lock as it was.
    const slot = days[dayIndex]?.[meal]
    if (!slot) {
      res.status(404).json({ error: 'Slot not found' })
      return
    }

    // «Usar "<lo escrito>" como plato» (PRO-74): the meal's dishes become
    // that text, keeping «Solo hoy». One write since 2026-11-10; the web used
    // to chain DELETE meal + POST dish + PATCH servings, and a failure in the
    // middle left the meal deleted on the server.
    const noteText = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 120) : ''
    if (noteText) {
      if (expectationFails(res, expectedOf(req), slotKey(slot))) return
      const newDishes: Dish[] = [{ kind: 'note', text: noteText }]
      days[dayIndex][meal] = { servings: slot.servings ?? null, dishes: newDishes }
      const [updated] = await db
        .update(menus)
        .set({ days, locked: withLock(menu.locked as LockedSlots, dayIndex, meal, true), skippedDays: unskipDay(menu.skippedDays, dayIndex) })
        .where(eq(menus.id, menuId))
        .returning()
      await recordMenuEdits(req, menu, slotDiff(dayIndex, meal, slot.dishes, newDishes))
      refreshPrepAlerts(menuId)
      res.json(await hydrateMenuImages(updated))
      return
    }

    // Manual override: if the body carries a `recipeId`, skip the matcher and
    // replace every recipe-dish in the slot with the given recipe. This is the
    // path used by the menu UI's "cambiar plato" picker and by the assistant's
    // swap_meal skill when the user names a specific recipe.
    const manualRecipeId = typeof req.body?.recipeId === 'string' ? req.body.recipeId : null
    if (manualRecipeId) {
      const [chosen] = await db
        .select({ id: recipes.id, name: recipes.name, course: recipes.course })
        .from(recipes)
        .where(and(eq(recipes.id, manualRecipeId), visibleRecipeWhere(await visibleAuthorIds(req.userId!))))
        .limit(1)
      if (!chosen) {
        res.status(404).json({ error: 'Recipe not found' })
        return
      }
      // Replace all recipe-dishes with the chosen recipe; preserve note
      // dishes. When the slot starts empty (`dishes: []` — the empty-mode
      // grid's "+ Añadir" path), `.map` returns `[]` and the recipe is
      // never persisted. Detect that case and APPEND the chosen recipe
      // as the first dish instead.
      // A ficha's fixed dish written as a note (PRO-1141) gives way to the chosen recipe.
      const replaced: Dish[] = slot.dishes.filter((dish) => !(dish.kind === 'note' && isFixedDish(dish))).map((dish) => {
        if (dish.kind !== 'recipe') return dish
        return {
          kind: 'recipe',
          recipeId: chosen.id,
          recipeName: chosen.name,
          course: (chosen.course as any) ?? null,
        } satisfies RecipeDish
      })
      const newDishes: Dish[] = replaced.some((d) => d.kind === 'recipe')
        ? replaced
        : [
            ...replaced,
            {
              kind: 'recipe',
              recipeId: chosen.id,
              recipeName: chosen.name,
              course: (chosen.course as any) ?? null,
            } satisfies RecipeDish,
          ]
      days[dayIndex][meal] = { ...slot, dishes: newDishes }
      const [updated] = await db
        .update(menus)
        .set({ days, locked: withLock(menu.locked as LockedSlots, dayIndex, meal, true), skippedDays: unskipDay(menu.skippedDays, dayIndex) })
        .where(eq(menus.id, menuId))
        .returning()
      await recordMenuEdits(req, menu, slotDiff(dayIndex, meal, slot.dishes, newDishes))
      // Re-enqueue prep alerts after a manual swap — clear the menu's
      // pending rows first so old-recipe alerts disappear, then rebuild.
      // Best-effort: never block the swap response on this.
      ;(async () => {
        try {
          await clearPendingForMenu(menuId)
          await enqueuePrepAlertsForMenu(menuId)
        } catch (err) {
          console.warn('[menus.swap] re-enqueue prep alerts failed:', err)
        }
      })()
      res.json(await hydrateMenuImages(updated))
      return
    }

    const usedRecipeIds = usedRecipeIdsBut(days, dayIndex, meal)

    // Allergies and diet of the whole household, dislikes, equipment,
    // favourites, ratings and the catalogue (shared with PRO-364's review).
    const pickCtx = await loadSlotPickContext(menu, req.userId!)
    // With the week (2026-11-19): weekly limits, light meals, a working day's
    // time, and a main food not already in the week while one fits.
    const pick = await slotPickOptions(pickCtx, menu, dayIndex, meal, usedRecipeIds, days)
    // PRO-1340: `meal_swapped.capricho` when a dish taken out was one.
    if (slot.dishes.some((d) => d.kind === 'recipe' && isCapricho(pickCtx.recipes.find((r) => r.id === d.recipeId)))) setRouteUsageProps(res, 'meal_swapped', { capricho: true })

    // Re-pick a recipe for each existing recipe-dish, preserving the dish's course.
    // Note dishes stay in place unchanged. «Semana tipo» (D-182): a dish the
    // week type asks a type for gets another recipe of that type; one it
    // fixed (a concrete recipe) gets any other.
    // PRO-1175: «Que elija Mimoia» with a type chip of the picker sends
    // `dishType`: the first recipe dish gets a recipe of that type, only
    // (none that fits → 409, nothing written).
    const chipType = isDishType(req.body?.dishType) ? (req.body.dishType as string) : null
    const firstRecipeAt = slot.dishes.findIndex((d) => d.kind === 'recipe')
    const newDishes = [...slot.dishes]
    for (let i = 0; i < slot.dishes.length; i++) {
      const dish = slot.dishes[i]
      if (dish.kind !== 'recipe') continue
      if (chipType && i === firstRecipeAt) {
        const picked = pickForSlot(pick, null, (p) => poolOfChipType(p, chipType, dish.recipeId))
        if (!picked) {
          const label = dishTypeInfo(chipType)?.label ?? chipType
          res.status(409).json({ error: `No hay ninguna receta de «${label}» que encaje con esta comida.`, code: 'NO_RECIPE_OF_TYPE' })
          return
        }
        newDishes[i] = { kind: 'recipe', recipeId: picked.id, recipeName: picked.name, course: picked.course ?? null }
        continue
      }
      const type = await weekTypeDishTypeAt(menu.userId, menu.weekStart, dayIndex, meal, i)
      const currentCourse = type ? null : dish.course ?? null
      // Never the dish it has now (2026-12-03: «Que elija Mimoia» sometimes gave the same one back).
      const picked = pickForSlot(pick, currentCourse, (p) => poolForSwap(p, type, [dish.recipeId]))
      if (!picked) continue  // keep the old recipe if no candidate
      newDishes[i] = {
        kind: 'recipe',
        recipeId: picked.id,
        recipeName: picked.name,
        course: picked.course ?? null,
        ...fromWeekTypeOf(type, picked),
      }
    }

    days[dayIndex][meal] = { ...slot, dishes: newDishes }

    const [updated] = await db
      .update(menus)
      .set({ days })
      .where(eq(menus.id, menuId))
      .returning()
    await recordMenuEdits(req, menu, slotDiff(dayIndex, meal, slot.dishes, newDishes))
    refreshPrepAlerts(menuId)

    res.json(await hydrateMenuImages(updated))
  } catch (err) {
    console.error('Regenerate meal error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// POST /menu/:menuId/day/:day/meal/:meal/week-type { option } — «Guardar en
// mi semana tipo» (PRO-1186, design §4): that day and meal of the household's
// week type take this option every week, and the meal on screen follows it
// now unless it is locked, eaten, a táper or on a day that already went by
// (`weekTypeMealChange`). Answers the week with `weekTypeApplied`: `mark` (it
// already was it: now with its chip), `changed`, `kept` or `missing` (no
// recipe of that type fits this meal: it stays as it is).
const weekTypeSaveSchema = z.object({ option: weekTypeOptionSchema })
router.post('/menu/:menuId/day/:day/meal/:meal/week-type', async (req: AuthRequest, res) => {
  try {
    const menuId = String(req.params.menuId)
    const dayIndex = Number(req.params.day)
    const meal = String(req.params.meal)
    const parsed = weekTypeSaveSchema.safeParse(req.body ?? {})
    if (!Number.isInteger(dayIndex) || dayIndex < 0 || dayIndex > 6 || !isValidMeal(meal) || !parsed.success) {
      res.status(400).json({ error: 'Día, comida u opción no válidos.' })
      return
    }
    let option = parsed.data.option as WeekTypeOption
    if (option.kind !== 'type' && option.kind !== 'recipe' && option.kind !== 'fixed') {
      res.status(400).json({ error: 'Desde el menú se guarda un tipo de plato, una receta o un plato escrito.' })
      return
    }
    const [menu] = await db.select().from(menus).where(eq(menus.id, menuId)).limit(1)
    const days = (menu?.days ?? []) as DayMenu[]
    const slot = days[dayIndex]?.[meal]
    if (!menu || !slot) {
      res.status(404).json({ error: 'Slot not found' })
      return
    }
    const { householdId, days: weekType } = await loadWeekTypeForUser(menu.userId)
    if (!householdId) {
      res.status(404).json({ error: 'No household' })
      return
    }
    if (await isChildOfHousehold(householdId, req.userId!)) {
      res.status(403).json({ error: 'La semana tipo la cambian los adultos de la casa.' })
      return
    }

    // The meal's main recipe (its dish types) and, for a concrete recipe, that one — if this household can see it.
    const mainRecipeId = slot.dishes.find((d): d is RecipeDish => d.kind === 'recipe')?.recipeId
    const ids = [...new Set([mainRecipeId, option.kind === 'recipe' ? option.recipeId : undefined].filter((x): x is string => !!x))]
    const found = ids.length
      ? await db.select({ id: recipes.id, name: recipes.name, course: recipes.course, dishTypes: recipes.dishTypes }).from(recipes)
          .where(and(inArray(recipes.id, ids), visibleRecipeWhere(await visibleAuthorIds(req.userId!))))
      : []
    const byId = new Map(found.map((r) => [r.id, r]))
    const chosen = option.kind === 'recipe' ? byId.get(option.recipeId) : undefined
    if (option.kind === 'recipe') {
      if (!chosen) {
        res.status(404).json({ error: 'Esa receta no está en vuestro catálogo.' })
        return
      }
      option = { ...option, name: chosen.name }
    }

    await saveWeekTypeSlots(
      householdId,
      [{ day: dayIndex, meal, slot: weekTypeSlotSaving(weekType[dayIndex]?.[meal] ?? {}, option, currentWeekStart()) }],
      db,
      { track: { userId: req.userId!, channel: requestChannel(req) } },
    )

    const locked = Boolean((menu.locked as LockedSlots | null)?.[String(dayIndex)]?.[meal])
    // A day of the week on screen that already went by stays as it is: saved for every week, not redone.
    const past = pastDayIndexes(menu.weekStart, madridParts(new Date()).isoDate).includes(dayIndex)
    const change = weekTypeMealChange(slot, option, {
      locked: locked || past,
      dishTypes: mainRecipeId ? byId.get(mainRecipeId)?.dishTypes : null,
      recipe: chosen ? { id: chosen.id, name: chosen.name, course: (chosen.course as RecipeDish['course']) ?? null } : null,
    })
    let applied: 'mark' | 'changed' | 'kept' | 'missing' = change.kind === 'mark' ? 'mark' : change.kind === 'kept' ? 'kept' : 'changed'
    let newDishes: Dish[] | null = change.kind === 'mark' || change.kind === 'put' ? change.dishes : null
    if (change.kind === 'draw') {
      const pickCtx = await loadSlotPickContext(menu, req.userId!)
      const current = slot.dishes[change.at]
      const { pool, options } = await slotPickOptions(pickCtx, menu, dayIndex, meal, usedRecipeIdsBut(days, dayIndex, meal))
      const picked = withWorkCapFallback(options, (o) => findForCourse(poolOfChipType(pool, change.type, current?.kind === 'recipe' ? current.recipeId : null), null, o))
      if (picked) {
        const dish: RecipeDish = { kind: 'recipe', recipeId: picked.id, recipeName: picked.name, course: picked.course ?? null, fromWeekType: { type: change.type } }
        newDishes = change.at < slot.dishes.length ? slot.dishes.map((d, i) => (i === change.at ? dish : d)) : [...slot.dishes, dish]
      } else applied = 'missing'
    }
    let updated = menu
    if (newDishes) {
      days[dayIndex][meal] = { ...slot, dishes: newDishes }
      ;[updated] = await db.update(menus).set({ days }).where(eq(menus.id, menuId)).returning()
      if (applied === 'changed') {
        await recordMenuEdits(req, menu, slotDiff(dayIndex, meal, slot.dishes, newDishes))
        refreshPrepAlerts(menuId)
      }
    }
    res.json({ ...(await hydrateMenuImages(updated)), weekTypeApplied: applied })
  } catch (err) {
    console.error('POST /menu/:menuId/.../week-type error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// POST /menu/:menuId/day/:day/meal/:meal — add a brand-new slot to a day.
//
// Unlike PUT (which regenerates an existing slot), POST creates a slot that
// the user's template didn't include. Use case: user removed `breakfast`
// from their weekly preferences but wants to add one specifically for
// Saturday. Scoped to THIS menu only — does not touch userSettings.template.
//
// Body shape mirrors PUT: optional `{ recipeId }` to pin a specific recipe,
// otherwise the matcher picks one; when nothing fits, the slot is created
// empty (201). Returns 409 if the slot already exists with dishes (use PUT
// to replace it).
router.post('/menu/:menuId/day/:day/meal/:meal', async (req: AuthRequest, res) => {
  try {
    const menuId = String(req.params.menuId)
    const day = String(req.params.day)
    const meal = String(req.params.meal)
    const dayIndex = parseInt(day, 10)

    if (!isValidMeal(meal)) {
      res.status(400).json({ error: 'Invalid meal type' })
      return
    }

    const [menu] = await db
      .select()
      .from(menus)
      .where(eq(menus.id, menuId))
      .limit(1)
    if (!menu) {
      res.status(404).json({ error: 'Menu not found' })
      return
    }

    const days = menu.days as DayMenu[]
    if (dayIndex < 0 || dayIndex >= days.length) {
      res.status(400).json({ error: 'Invalid day index' })
      return
    }
    const existingSlot = days[dayIndex]?.[meal]
    if (existingSlot && existingSlot.dishes && existingSlot.dishes.length > 0) {
      res.status(409).json({ error: 'Slot already exists; use PUT to replace it' })
      return
    }

    const manualRecipeId = typeof req.body?.recipeId === 'string' ? req.body.recipeId : null
    const chipType = !manualRecipeId && isDishType(req.body?.dishType) ? (req.body.dishType as string) : null
    let chosenId: string
    let chosenName: string
    let chosenCourse: string | null = null

    if (manualRecipeId) {
      const [chosen] = await db
        .select({ id: recipes.id, name: recipes.name, course: recipes.course })
        .from(recipes)
        .where(and(eq(recipes.id, manualRecipeId), visibleRecipeWhere(await visibleAuthorIds(req.userId!))))
        .limit(1)
      if (!chosen) {
        res.status(404).json({ error: 'Recipe not found' })
        return
      }
      chosenId = chosen.id
      chosenName = chosen.name
      chosenCourse = chosen.course ?? null
    } else if (chipType) {
      // PRO-1177: «Que elija Mimoia» with a type chip, from the «Sin plato
      // todavía» sheet (an empty meal or one the day lacks): only a recipe of
      // that type, as PUT does; none that fits → 409, nothing written.
      const pickCtx = await loadSlotPickContext(menu, req.userId!)
      const { pool, options } = await slotPickOptions(pickCtx, menu, dayIndex, meal, usedRecipeIdsBut(days, dayIndex, meal))
      const picked = withWorkCapFallback(options, (o) => findForCourse(poolOfChipType(pool, chipType), null, o))
      if (!picked) {
        const label = dishTypeInfo(chipType)?.label ?? chipType
        res.status(409).json({ error: `No hay ninguna receta de «${label}» que encaje con esta comida.`, code: 'NO_RECIPE_OF_TYPE' })
        return
      }
      chosenId = picked.id
      chosenName = picked.name
      chosenCourse = picked.course ?? null
    } else {
      // Run the matcher, same shape as PUT but with a fresh `usedRecipeIds`
      // built from every other slot in the week (so we don't repeat).
      const usedRecipeIds = new Set<string>()
      for (let d = 0; d < days.length; d++) {
        for (const m of Object.keys(days[d])) {
          const s = days[d][m]
          if (!s) continue
          for (const dish of s.dishes ?? []) {
            if (dish.kind === 'recipe') usedRecipeIds.add(dish.recipeId)
          }
        }
      }

      const [user] = await db
        .select({ restrictions: users.restrictions })
        .from(users)
        .where(eq(users.id, menu.userId))
        .limit(1)
      const memory2 = await getMemoryForUser(menu.userId).catch(() => null)
      // PRO-305: every member's allergies and diet, like the weekly menu.
      const restrictions = await withHouseholdRestrictions(mergeRestrictions(user?.restrictions, memory2), menu.userId)
      const dislikesValue2 = memory2?.dislikes?.value
      const equipmentValue2 = memory2?.equipment?.value
      // The household's ficha on top (PRO-253): dislikes of every member, equipment missing right now.
      const { dislikes, availableEquipment, unavailableEquipment: unavailEquip2, tastes: tastes2 } = withFichaFilters(
        {
          dislikes: Array.isArray(dislikesValue2) ? (dislikesValue2 as string[]) : [],
          availableEquipment: Array.isArray(equipmentValue2) ? new Set<string>((equipmentValue2 as string[]).map(normaliseEquipment)) : undefined,
          tastes: memoryTastes(memory2),
        },
        await loadFichaMenuConstraints(menu.userId),
      )
      const timeBudget = slotTimeBudget(memory2, menu.weekStart, dayIndex)

      const favRows = await db
        .select({ recipeId: userFavorites.recipeId })
        .from(userFavorites)
        .where(eq(userFavorites.userId, menu.userId))
      const rated = withHouseholdRatings(
        new Set<string>(favRows.map((f: any) => f.recipeId)),
        new Set(menu.bannedRecipeIds ?? []),
        await loadHouseholdRatingSets(req.userId!),
      )

      // Same loader as the weekly generator: visibility, fit maps, frequency, allergens.
      const recipesWithIngredients = await schoolDinnerPool(await loadMatchableRecipes(req.userId!), menu, dayIndex, meal)

      const newRecipe = withWorkCapFallback({
        meal: meal as Meal,
        season: detectSeason(),
        usedRecipeIds,
        restrictions,
        ...rated,
        dislikes,
        availableEquipment,
        unavailableEquipment: unavailEquip2,
        tastes: tastes2,
        timeBudget,
        // D-1028: 30 min of work at most, save on a holiday.
        workCap: slotWorkCap(memory2, menu.weekStart, dayIndex),
      }, (o) => findRecipeForSlot(recipesWithIngredients, o))
      if (!newRecipe) {
        // Nothing fits (no breakfast in the catalogue, or all used this
        // week): the meal is still added, empty, and the user picks its
        // dish («Añadir plato»). A 404 here left «Añadir comida → Desayuno»
        // doing nothing on screen (Miguel, 2026-10-19).
        days[dayIndex][meal] = { dishes: [] }
        const [updated] = await db.update(menus).set({ days }).where(eq(menus.id, menuId)).returning()
        res.status(201).json(await hydrateMenuImages(updated))
        return
      }
      chosenId = newRecipe.id
      chosenName = newRecipe.name
    }

    const initialDish: RecipeDish = {
      kind: 'recipe',
      recipeId: chosenId,
      recipeName: chosenName,
      course: chosenCourse as any,
    }
    // An empty meal keeps its «Solo hoy» (PRO-1177: its sheet fills it through here).
    days[dayIndex][meal] = { ...(existingSlot?.servings != null ? { servings: existingSlot.servings } : {}), dishes: [initialDish] }
    // A recipe chosen by hand stays when the week is redone (PRO-1175).
    const lockedNow = manualRecipeId ? withLock(menu.locked as LockedSlots, dayIndex, meal, true) : menu.locked
    const [updated] = await db.update(menus).set({ days, locked: lockedNow, skippedDays: unskipDay(menu.skippedDays, dayIndex) }).where(eq(menus.id, menuId)).returning()
    await recordMenuEdits(req, menu, [{ action: 'add', day: dayIndex, meal, after: { id: chosenId, name: chosenName } }])
    res.status(201).json(await hydrateMenuImages(updated))
  } catch (err) {
    console.error('Add meal slot error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// DELETE /menu/:menuId/day/:day/meal/:meal — remove a slot for this week only.
//
// The user's profile template is untouched; only the current menu's `days`
// jsonb loses the slot. Re-running the matcher (or POST above) would bring
// the slot back per the user's saved preferences.
router.delete('/menu/:menuId/day/:day/meal/:meal', async (req: AuthRequest, res) => {
  try {
    const menuId = String(req.params.menuId)
    const day = String(req.params.day)
    const meal = String(req.params.meal)
    const dayIndex = parseInt(day, 10)

    if (!isValidMeal(meal)) {
      res.status(400).json({ error: 'Invalid meal type' })
      return
    }

    const [menu] = await db
      .select()
      .from(menus)
      .where(eq(menus.id, menuId))
      .limit(1)
    if (!menu) {
      res.status(404).json({ error: 'Menu not found' })
      return
    }

    const days = menu.days as DayMenu[]

    if (dayIndex < 0 || dayIndex >= days.length) {
      res.status(400).json({ error: 'Invalid day index' })
      return
    }
    // A locked meal can be removed too (PRO-1175); its lock goes with it.
    if (!days[dayIndex]?.[meal]) {
      res.status(404).json({ error: 'Slot does not exist' })
      return
    }
    if (expectationFails(res, expectedOf(req), slotKey(days[dayIndex][meal]))) return

    const removedSlot = days[dayIndex][meal]
    delete days[dayIndex][meal]
    const [updated] = await db
      .update(menus)
      .set({ days, locked: withLock(menu.locked as LockedSlots, dayIndex, meal, false) })
      .where(eq(menus.id, menuId))
      .returning()
    await recordMenuEdits(req, menu, slotRemoved('remove', dayIndex, meal, removedSlot))
    res.json(await hydrateMenuImages(updated))
  } catch (err) {
    console.error('Delete meal slot error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// POST /menu/:menuId/week-plan — «¿Algo distinto esta semana?» over a week
// already made (2026-12-09): the meals out go and the days with guests get
// their diners, in one write; every other dish stays. Body `{ weekPlan: {
// mealsOut?, guests? } }` (`weekPlanAdjustSchema`). Not in the change log: a
// meal out says nothing about its dish. The fridge is not here: using it
// redoes the week (`POST /menu/generate` with `weekPlan.fridgeText`).
router.post('/menu/:menuId/week-plan', validate(weekPlanAdjustSchema), async (req: AuthRequest, res) => {
  try {
    const menuId = String(req.params.menuId)
    const [menu] = await db.select().from(menus).where(eq(menus.id, menuId)).limit(1)
    if (!menu) {
      res.status(404).json({ error: 'Menu not found' })
      return
    }
    const adjusted = adjustWeekInPlace(menu.days as DayMenu[], menu.locked as LockedSlots, req.body.weekPlan)
    if (adjusted.removed + adjusted.resized === 0) {
      res.json(await hydrateMenuImages(menu))
      return
    }
    const [updated] = await db.update(menus).set({ days: adjusted.days, locked: adjusted.locked }).where(eq(menus.id, menuId)).returning()
    // PRO-381: a change in the week Mimo left done on Thursday.
    noteAutoplanChangeForMenu(menuId, req.userId, menuEditWho(req).channel)
    res.json(await hydrateMenuImages(updated))
  } catch (err) {
    console.error('Week plan adjust error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// POST /menu/:menuId/move-slot — move (or swap) a slot to another day/meal.
//
// Atomic single-write so the drag-and-drop UI in "Vista semana" doesn't have
// to sequence DELETE + POST + handle locked checks twice on the client. Body:
//   { fromDay, fromMeal, toDay, toMeal }
//
// If the target slot is empty the source is moved there (source becomes empty).
// If the target slot is occupied the two slots swap. A locked slot moves too
// and takes its lock with it (PRO-1175: the lock only keeps a meal when the
// week is redone). A day marked «sin cocinar» or a «comida fija» doesn't take
// it: 409 `MOVE_SLOT_CLOSED` (PRO-1031; before, the skipped day came back).
// «Deshacer» is the same move the other way round.
router.post('/menu/:menuId/move-slot', async (req: AuthRequest, res) => {
  try {
    const menuId = String(req.params.menuId)
    const body = req.body as {
      fromDay?: unknown
      fromMeal?: unknown
      toDay?: unknown
      toMeal?: unknown
    }
    const fromDay = Number(body.fromDay)
    const toDay = Number(body.toDay)
    const fromMeal = String(body.fromMeal ?? '')
    const toMeal = String(body.toMeal ?? '')

    if (!Number.isInteger(fromDay) || !Number.isInteger(toDay)) {
      res.status(400).json({ error: 'fromDay/toDay must be integers' })
      return
    }
    if (!isValidMeal(fromMeal) || !isValidMeal(toMeal)) {
      res.status(400).json({ error: 'Invalid meal type' })
      return
    }
    if (fromDay === toDay && fromMeal === toMeal) {
      res.status(400).json({ error: 'Source and target are the same slot' })
      return
    }

    const [menu] = await db.select().from(menus).where(eq(menus.id, menuId)).limit(1)
    if (!menu) {
      res.status(404).json({ error: 'Menu not found' })
      return
    }

    const days = menu.days as DayMenu[]

    if (fromDay < 0 || fromDay >= days.length || toDay < 0 || toDay >= days.length) {
      res.status(400).json({ error: 'Invalid day index' })
      return
    }
    const sourceSlot = days[fromDay]?.[fromMeal]
    if (!sourceSlot || !sourceSlot.dishes || sourceSlot.dishes.length === 0) {
      res.status(404).json({ error: 'Source slot is empty' })
      return
    }
    const targetSlot = days[toDay]?.[toMeal]
    if (expectationFails(res, expectedOf(req, 'expectFrom'), slotKey(sourceSlot))) return
    if (expectationFails(res, expectedOf(req, 'expectTo'), slotKey(targetSlot))) return
    // PRO-1031: a skipped day and a «comida fija» don't take the dish.
    const closed = moveClosedReason(days, menu.skippedDays, { day: fromDay, meal: fromMeal }, { day: toDay, meal: toMeal })
    if (closed) {
      res.status(409).json({ error: MOVE_CLOSED_TEXT[closed], code: MOVE_CLOSED_CODE, reason: closed })
      return
    }

    const moved = moveChanges(
      { day: fromDay, meal: fromMeal, slot: sourceSlot },
      { day: toDay, meal: toMeal, slot: targetSlot },
    )
    // Move (or swap): both slots keep their metadata («Solo hoy») and the
    // leftovers of a moved slot follow it (PRO-102, `moveSlotInWeek`).
    const movedDays = moveSlotInWeek(days, { day: fromDay, meal: fromMeal }, { day: toDay, meal: toMeal })

    const [updated] = await db
      .update(menus)
      .set({
        days: movedDays,
        locked: swapLocks(menu.locked as LockedSlots, { day: fromDay, meal: fromMeal }, { day: toDay, meal: toMeal }),
      })
      .where(eq(menus.id, menuId))
      .returning()
    await recordMenuEdits(req, menu, moved)
    res.json(await hydrateMenuImages(updated))
  } catch (err) {
    console.error('Move meal slot error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// GET /menu/:menuId/move-slot/check?fromDay&fromMeal&toDay&toMeal — what
// moving that meal would bring up, without moving it (PRO-1031): the week's
// warnings, most important first, and `confirm` (an allergy or diet of the
// household: the web asks one tap before moving; Mimo asks too). `closed`:
// the move isn't possible (a skipped day, a «comida fija»).
router.get('/menu/:menuId/move-slot/check', async (req: AuthRequest, res) => {
  try {
    const fromDay = Number(req.query.fromDay)
    const toDay = Number(req.query.toDay)
    const fromMeal = String(req.query.fromMeal ?? '')
    const toMeal = String(req.query.toMeal ?? '')
    if (!Number.isInteger(fromDay) || !Number.isInteger(toDay) || fromDay < 0 || fromDay > 6 || toDay < 0 || toDay > 6) {
      res.status(400).json({ error: 'fromDay/toDay must be 0…6' })
      return
    }
    if (!isValidMeal(fromMeal) || !isValidMeal(toMeal)) {
      res.status(400).json({ error: 'Invalid meal type' })
      return
    }
    const [menu] = await db.select().from(menus).where(eq(menus.id, String(req.params.menuId))).limit(1)
    if (!menu) {
      res.status(404).json({ error: 'Menu not found' })
      return
    }
    const days = menu.days as DayMenu[]
    const from = { day: fromDay, meal: fromMeal }
    const to = { day: toDay, meal: toMeal }
    const closed = moveClosedReason(days, menu.skippedDays, from, to)
    if (closed) {
      res.json({ warnings: [], confirm: null, closed: { reason: closed, text: MOVE_CLOSED_TEXT[closed] } })
      return
    }
    const [recipesById, opts] = await Promise.all([loadMoveRecipes(days), loadMoveContext(menu.userId)])
    res.json({ ...moveWarnings(days, from, to, recipesById, opts), closed: null })
  } catch (err) {
    console.error('Move check error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// PATCH /menu/:menuId/day/:day/meal/:meal — partial update for slot metadata.
//
// Supports `{ servings: number | null }` (per-day diner-count override).
// Null clears the override and the slot reverts to the user's household
// default for shopping-list aggregation.
router.patch('/menu/:menuId/day/:day/meal/:meal', async (req: AuthRequest, res) => {
  try {
    const menuId = String(req.params.menuId)
    const day = String(req.params.day)
    const meal = String(req.params.meal)
    const dayIndex = parseInt(day, 10)

    if (!isValidMeal(meal)) {
      res.status(400).json({ error: 'Invalid meal type' })
      return
    }

    const [menu] = await db
      .select()
      .from(menus)
      .where(eq(menus.id, menuId))
      .limit(1)
    if (!menu) {
      res.status(404).json({ error: 'Menu not found' })
      return
    }

    const days = menu.days as DayMenu[]
    if (dayIndex < 0 || dayIndex >= days.length) {
      res.status(400).json({ error: 'Invalid day index' })
      return
    }
    const slot = days[dayIndex]?.[meal]
    if (!slot) {
      res.status(404).json({ error: 'Slot does not exist' })
      return
    }

    if ('servings' in (req.body ?? {})) {
      const raw = req.body.servings
      if (raw === null) {
        delete slot.servings
      } else {
        const n = typeof raw === 'number' ? raw : parseInt(raw, 10)
        if (!Number.isFinite(n) || n < 1 || n > 24) {
          res.status(400).json({ error: 'servings must be an integer between 1 and 24' })
          return
        }
        slot.servings = n
      }
    }

    // PRO-185: «Marcar como cocinada» / «Desmarcar» from the web — the same
    // `eaten` / `eatenAt` Mimo's `mark_meal_eaten` writes.
    if ('eaten' in (req.body ?? {})) {
      if (typeof req.body.eaten !== 'boolean') {
        res.status(400).json({ error: 'eaten must be a boolean' })
        return
      }
      if (req.body.eaten) {
        slot.eaten = true
        slot.eatenAt = new Date().toISOString()
      } else {
        delete slot.eaten
        delete slot.eatenAt
      }
    }

    days[dayIndex][meal] = slot
    const [updated] = await db.update(menus).set({ days }).where(eq(menus.id, menuId)).returning()
    res.json(await hydrateMenuImages(updated))
  } catch (err) {
    console.error('Patch meal slot error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// PUT /menu/:menuId/day/:day/meal/:meal/lock - toggle locked status
router.put(
  '/menu/:menuId/day/:day/meal/:meal/lock',
  validate(lockMealSchema),
  async (req: AuthRequest, res) => {
    try {
      const menuId = String(req.params.menuId)
      const day = String(req.params.day)
      const meal = String(req.params.meal)
      const { locked: isLocked } = req.body

      // Fetch existing menu
      const [menu] = await db
        .select()
        .from(menus)
        .where(eq(menus.id, menuId))
        .limit(1)

      if (!menu) {
        res.status(404).json({ error: 'Menu not found' })
        return
      }

      const locked = (menu.locked as LockedSlots) ?? {}

      // Ensure day entry exists
      if (!locked[day]) {
        locked[day] = {}
      }

      locked[day][meal] = isLocked

      const [updated] = await db
        .update(menus)
        .set({ locked })
        .where(eq(menus.id, menuId))
        .returning()

      res.json(await hydrateMenuImages(updated))
    } catch (err) {
      console.error('Lock meal error:', err)
      res.status(500).json({ error: 'Internal server error' })
    }
  },
)

// POST /menu/:menuId/ban — veto a recipe for the rest of this week. Append-
// only set semantics; double-POST is a no-op (idempotent). Body `{ recipeId }`.
// The matcher excludes vetoed ids from every slot in this menu — Aleatorio,
// Añadir, whole-week Regenerar. Scope ends with the week — next menu starts
// with an empty veto list.
router.post('/menu/:menuId/ban', async (req: AuthRequest, res) => {
  try {
    const menuId = String(req.params.menuId)
    const recipeId = req.body?.recipeId
    if (!isValidUuid(recipeId)) {
      res.status(400).json({ error: 'recipeId must be a uuid' })
      return
    }

    const [menu] = await db
      .select()
      .from(menus)
      .where(eq(menus.id, menuId))
      .limit(1)
    if (!menu) {
      res.status(404).json({ error: 'Menu not found' })
      return
    }

    const existing = menu.bannedRecipeIds ?? []
    if (existing.includes(recipeId)) {
      res.json(await hydrateMenuImages(menu))
      return
    }
    const next = [...existing, recipeId]
    const [updated] = await db
      .update(menus)
      .set({ bannedRecipeIds: next })
      .where(eq(menus.id, menuId))
      .returning()
    await recordMenuEdits(req, menu, [{ action: 'ban', before: { id: recipeId, name: null } }])
    res.json(await hydrateMenuImages(updated))
  } catch (err) {
    console.error('Ban recipe error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// DELETE /menu/:menuId/ban/:recipeId — un-veto. Idempotent: returns the
// updated menu whether the id was in the list or not.
router.delete('/menu/:menuId/ban/:recipeId', async (req: AuthRequest, res) => {
  try {
    const menuId = String(req.params.menuId)
    const recipeId = String(req.params.recipeId)
    if (!isValidUuid(recipeId)) {
      res.status(400).json({ error: 'recipeId must be a uuid' })
      return
    }

    const [menu] = await db
      .select()
      .from(menus)
      .where(eq(menus.id, menuId))
      .limit(1)
    if (!menu) {
      res.status(404).json({ error: 'Menu not found' })
      return
    }

    const next = (menu.bannedRecipeIds ?? []).filter((id) => id !== recipeId)
    const [updated] = await db
      .update(menus)
      .set({ bannedRecipeIds: next })
      .where(eq(menus.id, menuId))
      .returning()
    res.json(await hydrateMenuImages(updated))
  } catch (err) {
    console.error('Unban recipe error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// POST /menu/:menuId/day/:day/leftover — clone a previous slot's recipe as
// a leftover into the target slot. Body `{ sourceDay, sourceMeal, targetMeal }`.
// Source slot must exist and not itself be a leftover (no chains); target
// slot must be empty (use DELETE first to clear).
router.post('/menu/:menuId/day/:day/leftover', async (req: AuthRequest, res) => {
  try {
    const menuId = String(req.params.menuId)
    const targetDay = parseInt(String(req.params.day), 10)
    const sourceDay = typeof req.body?.sourceDay === 'number' ? req.body.sourceDay : parseInt(String(req.body?.sourceDay), 10)
    const sourceMeal = String(req.body?.sourceMeal ?? '')
    const targetMeal = String(req.body?.targetMeal ?? '')

    if (!Number.isFinite(targetDay) || targetDay < 0 || targetDay > 6) {
      res.status(400).json({ error: 'Invalid day index' })
      return
    }
    if (!Number.isFinite(sourceDay) || sourceDay < 0 || sourceDay > 6) {
      res.status(400).json({ error: 'Invalid sourceDay' })
      return
    }
    if (!isValidMeal(sourceMeal) || !isValidMeal(targetMeal)) {
      res.status(400).json({ error: 'Invalid sourceMeal or targetMeal' })
      return
    }
    if (sourceDay === targetDay && sourceMeal === targetMeal) {
      res.status(400).json({ error: 'Source and target are the same slot' })
      return
    }

    const [menu] = await db
      .select()
      .from(menus)
      .where(eq(menus.id, menuId))
      .limit(1)
    if (!menu) {
      res.status(404).json({ error: 'Menu not found' })
      return
    }
    const days = menu.days as DayMenu[]

    const sourceSlot = days[sourceDay]?.[sourceMeal]
    if (!sourceSlot || !sourceSlot.dishes || sourceSlot.dishes.length === 0) {
      res.status(404).json({ error: 'Source slot is empty' })
      return
    }
    // Prevent chaining: reject if every recipe-dish in the source is already a leftover.
    const hasPlannedRecipe = sourceSlot.dishes.some(
      // A freezer táper (PRO-82) isn't cooked here either, so it can't be a source.
      (d) => d.kind === 'recipe' && d.variant !== 'leftover' && !isTaperDish(d),
    )
    if (!hasPlannedRecipe) {
      res.status(400).json({ error: 'Cannot chain leftovers — pick a planned source slot' })
      return
    }
    if (days[targetDay]?.[targetMeal]) {
      res.status(409).json({ error: 'Target slot is not empty — quita la receta primero' })
      return
    }

    // Clone only the recipe dishes from the source slot (notes dropped).
    const clonedDishes: RecipeDish[] = []
    sourceSlot.dishes.forEach((d, sourcePos) => {
      if (d.kind !== 'recipe' || isTaperDish(d)) return  // notes and tápers (freezer/fridge) don't propagate as leftovers
      const { batchDate: _batch, ...dish } = d // the source is the one in the batch (PRO-1046)
      clonedDishes.push({
        ...dish,
        variant: 'leftover',
        leftoverOf: { day: sourceDay, meal: sourceMeal, dishPosition: sourcePos },
      })
    })

    if (!days[targetDay]) days[targetDay] = {}
    // No `servings` copy (PRO-75): with «Solo hoy: N» on the source, N already
    // covers the táper; without it, the leftover counts the household's
    // diners (see `withLeftoverBatches` in services/shoppingList.ts).
    days[targetDay][targetMeal] = { dishes: clonedDishes }

    const [updated] = await db
      .update(menus)
      .set({ days, skippedDays: unskipDay(menu.skippedDays, targetDay) })
      .where(eq(menus.id, menuId))
      .returning()
    await recordMenuEdits(
      req,
      menu,
      slotRecipes({ dishes: clonedDishes }).map((r) => ({
        action: 'leftover' as const,
        day: targetDay,
        meal: targetMeal,
        fromDay: sourceDay,
        fromMeal: sourceMeal,
        after: r,
      })),
    )
    res.status(201).json(await hydrateMenuImages(updated))
  } catch (err) {
    console.error('Leftover error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// PRO-223 · «El táper de mañana». POST marks a meal as táper (body
// `{ count?: 1-6 }`, default 1): it becomes the previous day's dinner as a
// leftover with `servings` = count and `taper` = count, so that dinner is
// cooked (and bought) with one more ration per táper. DELETE undoes it and
// leaves the meal empty. Same IDOR guard as every `/menu/:menuId` route.
router.post('/menu/:menuId/day/:day/meal/:meal/taper', async (req: AuthRequest, res) => {
  try {
    const menuId = String(req.params.menuId)
    const day = parseInt(String(req.params.day), 10)
    const meal = String(req.params.meal)
    if (!Number.isFinite(day) || day < 0 || day > 6 || !isValidMeal(meal)) {
      res.status(400).json({ error: 'Invalid day or meal' })
      return
    }
    const count = req.body?.count === undefined ? 1 : Number(req.body.count)
    const [menu] = await db.select().from(menus).where(eq(menus.id, menuId)).limit(1)
    if (!menu) {
      res.status(404).json({ error: 'Menu not found' })
      return
    }
    const before = (menu.days as DayMenu[])[day]?.[meal]
    // Asked for this meal: its lock doesn't stop it (PRO-1175); the generator's week-type tápers still skip locked meals.
    const r = applyTaper(menu.days as DayMenu[], day, meal, count)
    if (!r.ok) {
      res.status(r.status).json({ error: r.error })
      return
    }
    const [updated] = await db.update(menus).set({ days: r.days, skippedDays: unskipDay(menu.skippedDays, day) }).where(eq(menus.id, menuId)).returning()
    const slot = r.days[day][meal]!
    await recordMenuEdits(req, menu, [
      ...slotRecipes(before).map((b) => ({ action: 'remove' as const, day, meal, before: b })),
      ...slotRecipes(slot).map((a) => ({ action: 'leftover' as const, day, meal, fromDay: day - 1, fromMeal: 'dinner', after: a })),
    ])
    res.status(201).json(await hydrateMenuImages(updated))
  } catch (err) {
    console.error('Taper error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

router.delete('/menu/:menuId/day/:day/meal/:meal/taper', async (req: AuthRequest, res) => {
  try {
    const menuId = String(req.params.menuId)
    const day = parseInt(String(req.params.day), 10)
    const meal = String(req.params.meal)
    if (!Number.isFinite(day) || day < 0 || day > 6 || !isValidMeal(meal)) {
      res.status(400).json({ error: 'Invalid day or meal' })
      return
    }
    const [menu] = await db.select().from(menus).where(eq(menus.id, menuId)).limit(1)
    if (!menu) {
      res.status(404).json({ error: 'Menu not found' })
      return
    }
    const before = (menu.days as DayMenu[])[day]?.[meal]
    const r = removeTaper(menu.days as DayMenu[], day, meal)
    if (!r.ok) {
      res.status(r.status).json({ error: r.error })
      return
    }
    const [updated] = await db.update(menus).set({ days: r.days }).where(eq(menus.id, menuId)).returning()
    await recordMenuEdits(req, menu, slotRecipes(before).map((b) => ({ action: 'remove' as const, day, meal, before: b })))
    res.json(await hydrateMenuImages(updated))
  } catch (err) {
    console.error('Taper delete error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// POST /menu/:menuId/day/:day/skip — mark a whole day as "sin cocinar".
//
// Empties every non-locked slot in that day and appends the day index to
// `menus.skipped_days`. Whole-week regeneration leaves skipped days empty
// (the matcher checks the flag before iterating). Unskip via DELETE.
router.post('/menu/:menuId/day/:day/skip', async (req: AuthRequest, res) => {
  try {
    const menuId = String(req.params.menuId)
    const dayIndex = parseInt(String(req.params.day), 10)

    const [menu] = await db
      .select()
      .from(menus)
      .where(eq(menus.id, menuId))
      .limit(1)
    if (!menu) {
      res.status(404).json({ error: 'Menu not found' })
      return
    }

    const days = menu.days as DayMenu[]
    const locked = (menu.locked as LockedSlots) ?? {}

    if (dayIndex < 0 || dayIndex >= days.length) {
      res.status(400).json({ error: 'Invalid day index' })
      return
    }

    // Empty every non-locked slot in this day.
    const dayLocks = locked[String(dayIndex)] ?? {}
    const nextDay: DayMenu = {}
    const skipped: MenuEditChange[] = []
    for (const meal of Object.keys(days[dayIndex] ?? {})) {
      if (dayLocks[meal]) nextDay[meal] = days[dayIndex][meal]
      else skipped.push(...slotRemoved('skip_day', dayIndex, meal, days[dayIndex][meal]))
    }
    days[dayIndex] = nextDay

    const existing = menu.skippedDays ?? []
    // A day with nothing planned still leaves one row: «este día no se cocina» is the signal.
    if (skipped.length === 0 && !existing.includes(dayIndex)) skipped.push({ action: 'skip_day', day: dayIndex })
    const nextSkipped = existing.includes(dayIndex) ? existing : [...existing, dayIndex].sort((a, b) => a - b)

    const [updated] = await db
      .update(menus)
      .set({ days, skippedDays: nextSkipped })
      .where(eq(menus.id, menuId))
      .returning()
    await recordMenuEdits(req, menu, skipped)
    res.json(await hydrateMenuImages(updated))
  } catch (err) {
    console.error('Skip day error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// DELETE /menu/:menuId/day/:day/skip — un-skip. Does NOT auto-refill the
// day's slots; the user adds slots back manually via the existing "+ Añadir
// comida" affordance or regenerates the whole week.
router.delete('/menu/:menuId/day/:day/skip', async (req: AuthRequest, res) => {
  try {
    const menuId = String(req.params.menuId)
    const dayIndex = parseInt(String(req.params.day), 10)
    if (!Number.isFinite(dayIndex) || dayIndex < 0 || dayIndex > 6) {
      res.status(400).json({ error: 'Invalid day index' })
      return
    }
    const [menu] = await db
      .select()
      .from(menus)
      .where(eq(menus.id, menuId))
      .limit(1)
    if (!menu) {
      res.status(404).json({ error: 'Menu not found' })
      return
    }

    const next = (menu.skippedDays ?? []).filter((d) => d !== dayIndex)
    const [updated] = await db
      .update(menus)
      .set({ skippedDays: next })
      .where(eq(menus.id, menuId))
      .returning()
    res.json(await hydrateMenuImages(updated))
  } catch (err) {
    console.error('Unskip day error:', err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// ─── Dish-level routes ───────────────────────────────────────────────────────
// All 4 share the :menuId param middleware (IDOR checks run automatically).

const addDishSchema = z.union([
  z.object({
    kind: z.literal('recipe'),
    recipeId: z.string().uuid(),
    course: courseSchema.optional(),
    /** PRO-82: «Del congelador» — never adds to the shopping list. PRO-276: `cooked`, «lo tengo hecho», from Mimo. */
    variant: z.enum(['planned', 'freezer', 'fridge', 'cooked']).optional(),
  }),
  z.object({
    kind: z.literal('note'),
    text: z.string().min(1).max(120),
  }),
])

/**
 * A recipe dish only with a recipe the caller can see (PRO-1274: another
 * household's private recipe used to go in, and its name, photo and
 * ingredients showed in the menu and the shopping list); null if not.
 * Without a name, it gets its recipe's (PRO-240). Notes pass through.
 */
async function visibleDishWithName(dish: Dish, userId: string): Promise<Dish | null> {
  if (dish.kind !== 'recipe') return dish
  const [row] = await db
    .select({ name: recipes.name })
    .from(recipes)
    .where(and(eq(recipes.id, dish.recipeId), visibleRecipeWhere(await visibleAuthorIds(userId))))
    .limit(1)
  if (!row) return null
  return dish.recipeName?.trim() ? dish : { ...dish, recipeName: row.name }
}

// B.1: POST /menu/:menuId/day/:day/meal/:meal/dish — append a dish to a slot.
router.post('/menu/:menuId/day/:day/meal/:meal/dish', async (req: AuthRequest, res) => {
  try {
    const menuId = String(req.params.menuId)
    const day = Number(req.params.day)
    const meal = String(req.params.meal)
    const parsed = addDishSchema.safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid dish payload', details: parsed.error.issues })
      return
    }
    const [menu] = await db.select().from(menus).where(eq(menus.id, menuId)).limit(1)
    if (!menu) { res.status(404).json({ error: 'Menu not found' }); return }
    const days = menu.days as DayMenu[]
    const slot = days[day]?.[meal] ?? { servings: null, dishes: [] }
    // PRO-240: the dish is stored with its recipe's name (Mimo's tápers
    // came without one and the menu showed «Receta»). PRO-1274: 404, as
    // GET /recipes/:id, when the caller can't see that recipe.
    const named = await visibleDishWithName(parsed.data as Dish, req.userId!)
    if (!named) { res.status(404).json({ error: 'Recipe not found' }); return }
    const next = addDish(slot.dishes, named)
    if (!days[day]) days[day] = {}
    days[day][meal] = { ...slot, dishes: next }
    // A dish added by hand stays when the week is redone (PRO-1175).
    await db
      .update(menus)
      .set({ days: days as any, locked: withLock(menu.locked as LockedSlots, day, meal, true), skippedDays: unskipDay(menu.skippedDays, day) })
      .where(eq(menus.id, menuId))
    const added = dishRecipe(next[next.length - 1])
    if (added) {
      const freezer = parsed.data.kind === 'recipe' && (parsed.data.variant === 'freezer' || parsed.data.variant === 'fridge' || parsed.data.variant === 'cooked')
      await recordMenuEdits(req, menu, [{ action: freezer ? 'freezer' : 'add', day, meal, after: added }])
    }
    refreshPrepAlerts(menuId)
    res.json({ position: next.length - 1, dish: next[next.length - 1] })
  } catch (err: any) {
    res.status(500).json({ error: err.message })
  }
})

// B.2: DELETE /menu/:menuId/day/:day/meal/:meal/dish/:position — remove a dish by position.
router.delete('/menu/:menuId/day/:day/meal/:meal/dish/:position', async (req: AuthRequest, res) => {
  try {
    const menuId = String(req.params.menuId)
    const day = Number(req.params.day)
    const meal = String(req.params.meal)
    const position = Number(req.params.position)
    const [menu] = await db.select().from(menus).where(eq(menus.id, menuId)).limit(1)
    if (!menu) { res.status(404).json({ error: 'Menu not found' }); return }
    const days = menu.days as DayMenu[]
    const slot = days[day]?.[meal]
    if (!slot) { res.status(404).json({ error: 'Slot not found' }); return }
    if (position < 0 || position >= slot.dishes.length) {
      res.status(400).json({ error: 'Position out of range' }); return
    }
    if (expectationFails(res, expectedOf(req), dishKey(slot.dishes[position]))) return
    const removed = dishRecipe(slot.dishes[position])
    const next = removeDishAt(slot.dishes, position)
    days[day][meal] = { ...slot, dishes: next }
    // The last dish out: nothing left to keep, so the lock goes too (PRO-1175).
    const lockedNow = next.length === 0 ? withLock(menu.locked as LockedSlots, day, meal, false) : menu.locked
    await db.update(menus).set({ days: days as any, locked: lockedNow }).where(eq(menus.id, menuId))
    if (removed) await recordMenuEdits(req, menu, [{ action: 'remove', day, meal, before: removed }])
    res.json({ dishes: next })
  } catch (err: any) {
    res.status(500).json({ error: err.message })
  }
})

const patchDishSchema = z.object({
  text: z.string().max(120).optional(),
  newPosition: z.number().int().nonnegative().optional(),
  course: courseSchema.optional(),
  // `cooked` = «Son sobras de otro día»; `freezer` kept for the sheet shipped before it.
  variant: z.enum(['planned', 'freezer', 'cooked']).optional(),
  /** PRO-1046: «se cocina en el lote del domingo» (YYYY-MM-DD, 1 to 6 days before the meal); null = on its own day. */
  batchDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  /** What the dish at `position` should be (`dishKey`); 409 MENU_CHANGED otherwise. */
  expect: z.string().optional(),
})

// B.3: PATCH /menu/:menuId/day/:day/meal/:meal/dish/:position — patch or reorder a dish.
// If `newPosition` is present, ignore other fields and reorder.
router.patch('/menu/:menuId/day/:day/meal/:meal/dish/:position', async (req: AuthRequest, res) => {
  try {
    const menuId = String(req.params.menuId)
    const day = Number(req.params.day)
    const meal = String(req.params.meal)
    const position = Number(req.params.position)
    const parsed = patchDishSchema.safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid patch payload', details: parsed.error.issues })
      return
    }
    const [menu] = await db.select().from(menus).where(eq(menus.id, menuId)).limit(1)
    if (!menu) { res.status(404).json({ error: 'Menu not found' }); return }
    const days = menu.days as DayMenu[]
    const slot = days[day]?.[meal]
    if (!slot) { res.status(404).json({ error: 'Slot not found' }); return }
    if (position < 0 || position >= slot.dishes.length) {
      res.status(400).json({ error: 'Position out of range' }); return
    }
    if (expectationFails(res, parsed.data.expect ?? null, dishKey(slot.dishes[position]))) return
    const body = parsed.data
    let next: Dish[]
    if (body.newPosition !== undefined) {
      if (body.newPosition >= slot.dishes.length) {
        res.status(400).json({ error: 'newPosition out of range' }); return
      }
      next = reorderDish(slot.dishes, position, body.newPosition)
    } else {
      if (body.variant !== undefined) {
        // «Son sobras de otro día» on a dish already in the menu (Miguel, 2026-10-20):
        // only a recipe cooked here; never a leftover, and never the batch other
        // days eat as leftovers — a táper can't be their source (PRO-82).
        const target = slot.dishes[position]
        if (target.kind !== 'recipe' || target.variant === 'leftover') {
          res.status(400).json({ error: 'Only a recipe dish can come from the freezer' }); return
        }
        if (body.variant !== 'planned' && isLeftoverSource(days, day, meal, position)) {
          res.status(409).json({ error: 'This dish feeds planned leftovers' }); return
        }
      }
      if (body.batchDate) {
        // PRO-1046: a recipe cooked here (not a leftover nor a táper), batched 1 to 6 days before.
        const target = slot.dishes[position]
        const variant = body.variant ?? (target.kind === 'recipe' ? target.variant : undefined)
        if (target.kind !== 'recipe' || target.variant === 'leftover' || isTaperVariant(variant)) {
          res.status(400).json({ error: 'Only a recipe cooked for this meal can go in a batch' }); return
        }
        if (!isValidBatchDate(body.batchDate, addDaysIso(menu.weekStart, day))) {
          res.status(400).json({ error: `The batch day must be 1 to ${BATCH_MAX_DAYS_BEFORE} days before the meal` }); return
        }
      }
      next = patchDish(slot.dishes, position, { text: body.text, course: body.course, variant: body.variant, batchDate: body.batchDate })
    }
    days[day][meal] = { ...slot, dishes: next }
    await db.update(menus).set({ days: days as any }).where(eq(menus.id, menuId))
    if (body.variant === 'freezer' || body.variant === 'cooked') {
      const frozen = dishRecipe(next[position])
      if (frozen) await recordMenuEdits(req, menu, [{ action: 'freezer', day, meal, after: frozen }])
    }
    res.json({ dish: next[body.newPosition ?? position] })
  } catch (err: any) {
    res.status(500).json({ error: err.message })
  }
})

// B.4: POST /menu/:menuId/day/:day/meal/:meal/dish/:position/regenerate — re-pick one recipe dish.
router.post('/menu/:menuId/day/:day/meal/:meal/dish/:position/regenerate', async (req: AuthRequest, res) => {
  try {
    const menuId = String(req.params.menuId)
    const day = Number(req.params.day)
    const meal = String(req.params.meal)
    const position = Number(req.params.position)
    const [menu] = await db.select().from(menus).where(eq(menus.id, menuId)).limit(1)
    if (!menu) { res.status(404).json({ error: 'Menu not found' }); return }
    const days = menu.days as DayMenu[]
    const slot = days[day]?.[meal]
    if (!slot) { res.status(404).json({ error: 'Slot not found' }); return }
    if (position < 0 || position >= slot.dishes.length) {
      res.status(400).json({ error: 'Position out of range' }); return
    }
    if (expectationFails(res, expectedOf(req), dishKey(slot.dishes[position]))) return
    const dish = slot.dishes[position]
    if (dish.kind === 'note') {
      res.status(400).json({ error: 'Cannot regenerate a note dish' }); return
    }

    // PRO-1176: «Cambiar este plato» — the recipe chosen in the picker takes
    // this dish only (the meal's other dishes stay) and, chosen by hand, it
    // locks the meal like PUT /meal/:meal { recipeId }.
    const manualRecipeId = typeof req.body?.recipeId === 'string' ? req.body.recipeId : null
    if (manualRecipeId) {
      const [chosen] = await db
        .select({ id: recipes.id, name: recipes.name, course: recipes.course })
        .from(recipes)
        .where(and(eq(recipes.id, manualRecipeId), visibleRecipeWhere(await visibleAuthorIds(req.userId!))))
        .limit(1)
      if (!chosen) { res.status(404).json({ error: 'Recipe not found' }); return }
      const next = [...slot.dishes]
      next[position] = { kind: 'recipe', recipeId: chosen.id, recipeName: chosen.name, course: (chosen.course as RecipeDish['course']) ?? dish.course ?? null }
      days[day][meal] = { ...slot, dishes: next }
      await db.update(menus).set({ days: days as any, locked: withLock(menu.locked as LockedSlots, day, meal, true) }).where(eq(menus.id, menuId))
      await recordMenuEdits(req, menu, slotDiff(day, meal, [dish], [next[position]]))
      refreshPrepAlerts(menuId)
      res.json({ dish: next[position] })
      return
    }

    // Build matcher options — same pattern as PUT /meal/:meal above.
    const usedRecipeIds = new Set<string>()
    for (let d = 0; d < days.length; d++) {
      for (const m of Object.keys(days[d])) {
        const s = days[d][m]
        if (!s) continue
        // Exclude the dish being regenerated from the used set
        s.dishes.forEach((dsh, idx) => {
          if (dsh.kind === 'recipe' && !(d === day && m === meal && idx === position)) {
            usedRecipeIds.add(dsh.recipeId)
          }
        })
      }
    }

    // The same context and rules as «Cambiar» (menuSlotPick.ts): everyone's
    // allergies and diet (PRO-305), the ficha (PRO-253, 2026-11-19: whole
    // categories, weekly limits, light meals), ratings, a working day's time
    // and, while one fits, a main food not already in the week.
    const pickRegen = await slotPickOptions(await loadSlotPickContext(menu, req.userId!), menu, day, meal, usedRecipeIds, days)
    // PRO-1340: `meal_swapped.capricho` when the dish taken out was one.
    const [regenOld] = await db.select({ internalTags: recipes.internalTags }).from(recipes).where(eq(recipes.id, dish.recipeId)).limit(1)
    if (isCapricho(regenOld)) setRouteUsageProps(res, 'meal_swapped', { capricho: true })

    // «Semana tipo» (D-182): another recipe of the type the week type asks for there.
    // PRO-1176: «Que elija Mimoia» in that dish's picker, with its type chip: only that type (none → 409).
    const chipRegen = isDishType(req.body?.dishType) ? (req.body.dishType as string) : null
    const typeRegen = chipRegen ? null : await weekTypeDishTypeAt(menu.userId, menu.weekStart, day, meal, position)
    const picked = chipRegen
      ? pickForSlot(pickRegen, null, (p) => poolOfChipType(p, chipRegen, dish.recipeId))
      : pickForSlot(pickRegen, typeRegen ? null : dish.course ?? null, (p) => poolForSwap(p, typeRegen, [dish.recipeId]))
    if (!picked && chipRegen) {
      const label = dishTypeInfo(chipRegen)?.label ?? chipRegen
      res.status(409).json({ error: `No hay ninguna receta de «${label}» que encaje con este plato.`, code: 'NO_RECIPE_OF_TYPE' })
      return
    }
    if (!picked) {
      res.status(409).json({ error: 'No candidates for this course right now' }); return
    }
    const next = [...slot.dishes]
    next[position] = {
      kind: 'recipe',
      recipeId: picked.id,
      recipeName: picked.name,
      course: picked.course ?? null,
      ...fromWeekTypeOf(typeRegen, picked),
    }
    days[day][meal] = { ...slot, dishes: next }
    await db.update(menus).set({ days: days as any }).where(eq(menus.id, menuId))
    await recordMenuEdits(req, menu, slotDiff(day, meal, [dish], [next[position]]))
    refreshPrepAlerts(menuId)
    res.json({ dish: next[position] })
  } catch (err: any) {
    res.status(500).json({ error: err.message })
  }
})

// B.5 follow-up: POST /menu/:menuId/day/:day/meal/:meal/dish/random — pick a
// random recipe via the matcher and APPEND it to dishes[]. Used by the
// "Aleatorio" option in <AddDishSheet> where the user wants the matcher to
// fill the slot with a sensible main / null-course recipe without typing.
router.post('/menu/:menuId/day/:day/meal/:meal/dish/random', async (req: AuthRequest, res) => {
  try {
    const menuId = String(req.params.menuId)
    const day = Number(req.params.day)
    const meal = String(req.params.meal)
    const [menu] = await db.select().from(menus).where(eq(menus.id, menuId)).limit(1)
    if (!menu) { res.status(404).json({ error: 'Menu not found' }); return }
    const days = menu.days as DayMenu[]
    const slot = days[day]?.[meal] ?? { servings: null, dishes: [] }

    // Used-recipe-ids: every recipe-dish in the menu, so we don't repeat.
    const usedRecipeIds = new Set<string>()
    for (let d = 0; d < days.length; d++) {
      for (const m of Object.keys(days[d] ?? {})) {
        const s = days[d]?.[m]
        if (!s) continue
        for (const dsh of s.dishes) {
          if (dsh.kind === 'recipe') usedRecipeIds.add(dsh.recipeId)
        }
      }
    }

    const [user] = await db
      .select({ restrictions: users.restrictions })
      .from(users)
      .where(eq(users.id, menu.userId))
      .limit(1)
    const memR = await getMemoryForUser(menu.userId).catch(() => null)
    // PRO-305: every member's allergies and diet, like the weekly menu.
    const restrictions = await withHouseholdRestrictions(mergeRestrictions(user?.restrictions, memR), menu.userId)
    const dislikesValR = memR?.dislikes?.value
    const equipValR = memR?.equipment?.value
    // The household's ficha on top (PRO-253): dislikes of every member, equipment missing right now.
    const { dislikes: dislikesR, availableEquipment: availEquipR, unavailableEquipment: unavailEquip4, tastes: tastesR } = withFichaFilters(
      {
        dislikes: Array.isArray(dislikesValR) ? (dislikesValR as string[]) : [],
        availableEquipment: Array.isArray(equipValR) ? new Set<string>((equipValR as string[]).map(normaliseEquipment)) : undefined,
        tastes: memoryTastes(memR),
      },
      await loadFichaMenuConstraints(menu.userId),
    )
    const timeBudgetR = slotTimeBudget(memR, menu.weekStart, day)

    const favScopeR = await resolveScope(menu.userId)
    const favRowsR = await db
      .select({ recipeId: userFavorites.recipeId })
      .from(userFavorites)
      .where(scopeWhere(userFavorites.userId, userFavorites.householdId, favScopeR))
    const ratedR = withHouseholdRatings(
      new Set<string>(favRowsR.map((f: any) => f.recipeId)),
      new Set(menu.bannedRecipeIds ?? []),
      await loadHouseholdRatingSets(req.userId!),
    )

    // Same loader as the weekly generator: visibility, fit maps, frequency, allergens.
    const recipesWithIngredientsR = await schoolDinnerPool(await loadMatchableRecipes(req.userId!), menu, day, meal)

    const matcherOptionsR = {
      meal: meal as Meal,
      season: detectSeason(),
      usedRecipeIds,
      restrictions,
      ...ratedR,
      dislikes: dislikesR,
      availableEquipment: availEquipR,
      unavailableEquipment: unavailEquip4,
      tastes: tastesR,
      timeBudget: timeBudgetR,
      // D-1028: 30 min of work at most, save on a holiday.
      workCap: slotWorkCap(memR, menu.weekStart, day),
    }

    // Decide which course to look for, based on the week type's dishes for
    // that slot and what's already in the slot. The user wants
    // a sensible *next* dish, not just "any main / null".
    //
    // Rules:
    //   - Read expectedCourses = coursesFor(slot's dishes).
    //   - Subtract courses already present in the slot.
    //   - Pick the first missing expected course.
    //   - If all expected are present, fall back to `null` (any main/null) as
    //     a graceful "extra dish" — the user's intent is to grow the slot.
    // The dishes of that slot in the household's «semana tipo» (D-182).
    const wtSlot = weekTypeSlotAt((await loadWeekTypeForUser(menu.userId)).days, day, meal as Meal)
    const expectedCourses = coursesFor(wtSlot.dishes ?? 1)
    const presentCourses = new Set<string | null>(
      slot.dishes
        .filter((d): d is RecipeDish => d.kind === 'recipe')
        .map((d) => d.course ?? null),
    )
    // Find the first expected course not yet present. null counts as "main"
    // for matching purposes (the convention is "main/null → main slot").
    const normalisedPresent = new Set([...presentCourses].map((c) => c ?? 'main'))
    const nextCourse =
      expectedCourses
        .map((c) => (c ?? 'main') as 'starter' | 'main' | 'dessert')
        .find((c) => !normalisedPresent.has(c)) ?? null
    // Also build an ingredient-overlap exclude set to avoid repeats like
    // "carrilleras de ternera + ternera con pimientos" in the same slot.
    const existingIngredientNames = new Set<string>()
    const ingredientsByRecipeR = new Map(recipesWithIngredientsR.map((r) => [r.id, r.ingredients]))
    for (const dish of slot.dishes) {
      if (dish.kind !== 'recipe') continue
      const ing = ingredientsByRecipeR.get(dish.recipeId) ?? []
      for (const i of ing.slice(0, 5)) {
        existingIngredientNames.add((i.ingredientName as string).toLowerCase())
      }
    }
    const diversityFilteredPool = existingIngredientNames.size === 0
      ? recipesWithIngredientsR
      : recipesWithIngredientsR.filter((r) => {
          // Allow up to 1 ingredient overlap so the filter doesn't empty the pool;
          // 2+ overlapping ingredients → drop (likely the "same dish, different name").
          let overlap = 0
          for (const i of (r.ingredients ?? []).slice(0, 5)) {
            if (existingIngredientNames.has((i.ingredientName as string).toLowerCase())) overlap++
            if (overlap >= 2) return false
          }
          return true
        })

    // courseForMatcher: when the slot is empty (no dishes yet), pass null so
    // the matcher's "single-dish convention" (main OR null) applies and we get
    // a versatile recipe. When the slot already has dishes, we want a STRICT
    // course match — a starter+main pairing should produce a real main, not a
    // null-tagged side. Otherwise the second dish often duplicates the
    // protein or has no protein at all (the "2 ternera" / "no protein" bug
    // Miguel reported on 2026-06-08).
    const slotHasDishes = slot.dishes.length > 0
    const courseForMatcher: 'starter' | 'main' | 'dessert' | null =
      slotHasDishes
        ? (nextCourse === 'main' ? 'main' : nextCourse)
        : (nextCourse === 'main' ? null : nextCourse)
    // First try with the diversity filter applied; if no candidates, fall back
    // to the full pool — the user gets *something* rather than nothing.
    // D-1028: both pools within the work cap first, then without it.
    const inThisSlot = new Set(slot.dishes.flatMap((d: any) => (d.kind === 'recipe' ? [d.recipeId as string] : [])))
    const picked = withWorkCapFallback(
      matcherOptionsR,
      (o) => findForCourse(diversityFilteredPool, courseForMatcher, o) ?? findForCourse(recipesWithIngredientsR, courseForMatcher, o),
    )
      // 2026-12-01: like the weekly menu, never «nothing» while a recipe fits the allergies and diet:
      // the time limits, the season and the week's repeats give way (never a dish already in this slot).
      ?? relaxedFind(matcherOptionsR, (o) => findForCourse(recipesWithIngredientsR.filter((r) => !inThisSlot.has(r.id)), courseForMatcher, o))
    if (!picked) {
      res.status(409).json({ error: 'No hay recetas disponibles ahora mismo.' }); return
    }
    const next = [...slot.dishes, {
      kind: 'recipe' as const,
      recipeId: picked.id,
      recipeName: picked.name,
      course: picked.course ?? null,
    }]
    if (!days[day]) days[day] = {}
    days[day][meal] = { ...slot, dishes: next }
    // Drawn by Mimoia: the lock stays as it was (PRO-1175).
    await db.update(menus).set({ days: days as any, skippedDays: unskipDay(menu.skippedDays, day) }).where(eq(menus.id, menuId))
    await recordMenuEdits(req, menu, [{ action: 'add', day, meal, after: { id: picked.id, name: picked.name } }])
    refreshPrepAlerts(menuId)
    res.json({ position: next.length - 1, dish: next[next.length - 1] })
  } catch (err: any) {
    res.status(500).json({ error: err.message })
  }
})

export default router
