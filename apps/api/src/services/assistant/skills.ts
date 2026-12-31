import { trackRepertoireServed } from '../menuFavoriteShare.js'
import { refreshRecipeDishTypes } from '../dishTypes.js'
import { fromWeekTypeOf, poolForSwap, saveWeekTypeSlots, weekTypeDishTypeAt, weekTypeHasMeal } from '../weekType.js'
import { unmetRulesLine } from '../weekTypePlan.js'
import { and, eq, desc, or, inArray, lte } from 'drizzle-orm'
import { recipeNameContains } from '../recipeSearch.js'
import {
  menus,
  recipes,
  recipeIngredients,
  recipeSteps,
  ingredients,
  userFavorites,
  users,
  userNutrientBalance,
  menuLogs,
  shoppingLists,
} from '../../db/schema.js'
import { nutrientsToPercentages, TARGET_MACROS, detectSeason, recipeDishesOf, isPantryLocation, firstMenuWeeks, pastDayIndexes } from '@ona/shared'
import type { DayMenu, Meal, NutrientBalance, WeekPlan } from '@ona/shared'
import { fridgeTextOf, parseWeekPlanAnswer, weekPlanIsEmpty, weekPlanSchema } from '@ona/shared'
import { describeWeekPlan } from '../weekPlan.js'
import { COOKING_STYLES, dishTimeLabel, MINIMAL_ACTIVE_MINUTES, WEEKDAY_COOKING_CHOICES, householdMultiplier, isCookingStyle, mergeTimeAvailable } from '@ona/shared'
import { generateMenu } from '../menuGenerator.js'
import { loadSlotPickContext, pickForSlot, slotPickOptions } from '../menuSlotPick.js'
import { isCapricho } from '../menuCaprichos.js'
import { hasConditions, parseRecipeCriteria, searchByCriteria, type RecipeCriteria } from '../recipeCriteria.js'
import { loadFichaMenuConstraints, withFichaFilters } from '../profile/reader.js'
import { FichaError, writeProfileFact } from '../profile/fichaStore.js'
import { calculateMenuCaloriesFromDB } from '../calorieCalculator.js'
import { calculateMenuNutrientsFromDB } from '../nutrientCalculator.js'
import { updateBalance } from '../nutrientBalance.js'
import { getSummary } from '../advisor.js'
import { getPrimaryHouseholdId, resolveScope, scopeWhere } from '../scopeResolver.js'
import { importRecipeFromUrl, createRecipeFromParts, type RecipeParts } from '../recipeImport.js'
import { estimateRecipeTimes } from '../catalogRecipeTimes.js'
import { totalWithWaits } from '../recipeWaitTime.js'
import { TIMES_ESTIMATED_TAG } from '../householdRecipeTimes.js'
import { DAY_NAME_ES, mealLinesForDay } from '../menuText.js'
import { fillRecipeNames } from '../menuNames.js'
import { cookedRecipeIds, householdDiners, mealLinesWithFacts, timesLabel, type RecipeTimes } from './menuFacts.js'
import { repeatNote } from './weekRepeats.js'
import { menuHistoryLine, menuHistoryWeek } from './menuHistory.js'
import { slotWithDishes } from '../menuDishes.js'
import { addDays, madridParts, madridWeekStart } from '../madridTime.js'
import { DAY_PROP, dateLabel, isMenuDayError, menuDayOf, resolveMenuDay, type MenuDay } from './menuDay.js'
import { appSkills, bestMatch, dishNoteText, markEatenAsNote, PANTRY_BATCH_MAX, pantryBatchSummary, pantryNameOk, searchWords, toBuyable } from './appSkills.js'
import { askWhichRecipe, matchRecipeName, NAME_FILLER, nameSearchWords, namesAllWords, type RecipeNameMatch } from './recipeRef.js'
import { setHaveAtHome, type ConvertQty } from '../shoppingItemState.js'
import { syncPantryForLine } from '../shoppingPantrySync.js'
import { madridToday, spoiledVerdict } from '../pantryFreshness.js'
import { convert as convertUnits } from '../shoppingList.js'
import { createDishRecipe, NEW_RECIPE_PROP, NOTE_THEN_RECIPE_HINT, type NewRecipeParam } from './dishRecipe.js'
import { dishNameConflicts } from './mimoSavedState.js'
import { restrictionConflicts } from './restrictionConflicts.js'
import { shopOrderSkills } from './shopOrderSkills.js'
import { householdHabitsSkills } from './householdHabitsSkills.js'
import { fichaSkills } from './fichaSkills.js'
import { chatAllergySkills } from './chatAllergySkills.js'
import { tasteSkills } from './tasteSkills.js'
import { fixedMealSkills } from './fixedMealSkills.js'
import { taperSkills } from './taperSkills.js'
import { alertTimeSkills } from './alertTimeSkills.js'
import { weekTypeSkills } from './weekTypeSkills.js'
import { schoolMenuSkills } from './schoolMenuSkills.js'
import { freezerSkills } from './freezerSkills.js'
import { batchDaySkills } from './batchDaySkills.js'
import { babyMenuSkills } from './babyMenuSkills.js'
import { recipeOfTheDaySkills } from './recipeOfTheDaySkills.js'
import { visibleAuthorIds, visibleRecipeWhere } from '../recipeVisibility.js'
import { householdNoteInline, householdNoteLines, loadHouseholdRecipeNotes, type HouseholdRecipeNote } from './householdRecipeNotes.js'
import { loadMatchableRecipes } from '../matchableRecipes.js'
import { generationSkips, loadPreviousWeek, saveWeekRow, unskipDay, withoutPastMeals } from '../menuWeek.js'
import { askedBeforeMenu, buttonAsksForWeek, claimMenuGeneration } from '../menuRequestGuard.js'
import { loadCreatorFirstMenu } from '../creatorRecipes.js'
import { cookingFreqForMealCounts, placeSignupDishes, recipeForDish, weekTypeForMealCounts, type PlacedDish, type SignupDish } from '../signupFirstMenu.js'
import { loadUserRestrictions, findRecipesWithWhatIHave } from '../withWhatIHave.js'
import { withHouseholdRestrictions } from '../householdAllergies.js'
import { withMenuOnlyRestrictions } from '../menuOnlyRestrictions.js'
import { loadRecentUserTexts, saidRestrictionsForMenu, saidRestrictionsLine, type SaidRestrictions } from '../saidRestrictions.js'
import { addPending, chatAllergyChannel } from '../chatAllergies.js'
import { deleteChatAllergies, noteChatAllergies } from '../chatAllergySave.js'
import { isCoeliacHousehold, lineNeedsGlutenFreeLabel, recipeDietNotices, type DietNoticeLine } from '../glutenFreeCharcuterie.js'
import { isVegetarianHousehold, lineNeedsRennetNotice, rennetNotices } from '../animalRennetCheese.js'
import { compileRestrictions, hasMilkAllergy, nameHasTerm, normalizeText, violatesRestrictions } from '../dietaryRestrictions.js'
import { addPantryForUser, deletePantryForUser, listPantryForUser, NoHouseholdError, patchPantryForUser, type AddPantryInput } from '../pantryStore.js'
import { enqueuePrepAlertsForMenu } from '../notificationScheduler.js'
import { NotARecipeError } from '../recipeUrlExtractor.js'
import { importFailureReason, importFailureReply, IMPORT_WORKS, unsupportedNetwork, unsupportedNetworkReply } from '../sources/importFailure.js'
import type { SkillDefinition, SkillContext, SkillResult } from './types.js'
import { HEALTH_CONSENT_SKILL_REPLY, RELIGION_CONSENT_SKILL_REPLY, WHATSAPP_HEALTH_DATA_REPLY, hasHealthConsent, saidAllergyReply, whatsappHealthReply } from '../healthConsent.js'
import { divertDietFacts } from './dietFacts.js'
import { saveOnboarding } from '../onboarding.js'
import { signupTimeChoice } from '../onboardingPreferences.js'
import { changeRecipeIngredients, cloneRecipeForUser } from './recipeIngredientEdit.js'
import { shopperInviteForSignUp } from '../shopperInvite.js'
import { SHOPPERS, asksShopper, isShopper, shopperInvites } from '@ona/shared'
import { evaluateAndSaveMenuFit, menuFitSummary } from '../menuFit.js'
import { weekHolidaySummary } from '../menuHolidays.js'
import { isHealthMemoryKey } from '@ona/shared'
import { moreToolsSkill } from './toolGroups.js'
import { isBaseRecipe } from '@ona/shared'
import { loadBaseInfo } from '../recipeBases.js'
import { hasBabyAtHome } from '../undercookedRecipes.js'
import { loadHouseholdFicha } from '../profile/reader.js'
import { aliasMinorNames, minorAliasNote } from '../profile/minorAlias.js'
import { baseOwnSummary, loadRecipeBasesForMimo, recipeBasesSummary } from './recipeBasesForMimo.js'

/**
 * Text that came from a web page, a photo or another person (an imported
 * recipe's name, the extractor's reason) on its way back to the model: one
 * line, bounded. It is content, never instructions — systemPrompt.ts tells
 * the model the same — but a page shouldn't get a paragraph to try.
 */
export function untrustedText(value: unknown, max = 120): string {
  const s = String(value ?? '')
    .replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}

// ─── Helper: get current week start (Monday) ───────────────
// Madrid wall clock, not the server's (UTC on Railway): between 00:00 and
// 02:00 Madrid the server still thinks it's yesterday.
function getWeekStart(offsetWeeks = 0): string {
  return madridWeekStart(new Date(), offsetWeeks)
}

/**
 * The household's menu for the week starting `weekStart`, or null. Menu
 * tools never edit "the latest menu": the web creates next week's (empty)
 * row just by opening that week, and from then on "el sábado" landed on
 * next week's Saturday (PRO-63, hogares de prueba 2026-10-12).
 */
async function menuOfWeek(ctx: SkillContext, weekStart: string) {
  const [menu] = await ctx.db
    .select()
    .from(menus)
    .where(and(scopeWhere(menus.userId, menus.householdId, await resolveScope(ctx.userId, ctx.db)), eq(menus.weekStart, weekStart)))
    .orderBy(desc(menus.createdAt))
    .limit(1)
  if (!menu) return null
  // PRO-296: tápers and added dishes saved without a name (before PRO-240)
  // read with their recipe's, like the card on the web.
  return { ...menu, days: await fillRecipeNames(menu.days, ctx.db) }
}

/**
 * The recipe dishes of a menu with their day and meal, in week order from
 * `firstDay` on (then the days before it): «las lentejas» or «la receta de
 * hoy» is the menu's recipe before any other with a similar name (PRO-349).
 */
export function menuRecipeDishes(
  menu: { days?: unknown } | null | undefined,
  firstDay = 0,
): Array<{ recipeId: string; recipeName: string; dayIndex: number; meal: string }> {
  const days = (Array.isArray(menu?.days) ? menu.days : []) as DayMenu[]
  const order = days.map((_, i) => i).sort((a, b) => ((a - firstDay + 7) % 7) - ((b - firstDay + 7) % 7))
  return order.flatMap((dayIndex) =>
    Object.keys(days[dayIndex] ?? {})
      .sort((a, b) => MEAL_KEYS.indexOf(a) - MEAL_KEYS.indexOf(b))
      .flatMap((meal) =>
        recipeDishesOf(days[dayIndex]?.[meal]?.dishes ?? []).map((d) => ({ recipeId: d.recipeId, recipeName: d.recipeName ?? '', dayIndex, meal })),
      ),
  )
}

const noMenuFor = (weekStart: string): SkillResult => ({
  data: null,
  summary: `No hay menu para la semana del ${dateLabel(weekStart)}; no he cambiado nada. Puedes generarlo con generate_weekly_menu.`,
  uiHint: 'text',
})

const MEAL_LABEL: Record<string, string> = { breakfast: 'desayuno', lunch: 'comida', snack: 'merienda', dinner: 'cena' }
const MEAL_KEYS = Object.keys(MEAL_LABEL)

/** Which day a menu tool call means: `day` words/date, or legacy dayIndex (+ nextWeek). */
function menuDayParam(params: { day?: unknown; dayIndex?: unknown; nextWeek?: unknown }): MenuDay | { error: string } {
  return resolveMenuDay({ day: params?.day, dayIndex: params?.dayIndex, nextWeek: params?.nextWeek })
}

/** What a confirmed menu change hands back: the real week, date, meal and dish. */
function changeOf(t: MenuDay, meal: string, dish?: string) {
  return { weekStart: t.weekStart, date: t.isoDate, dayIndex: t.dayIndex, meal, ...(dish ? { dish } : {}) }
}

/** The name (recipe or note) now in a slot of a saved menu row, or null. */
function dishNow(row: { days?: unknown } | undefined, dayIndex: number, meal: string): string | null {
  const slot = (row?.days as DayMenu[] | undefined)?.[dayIndex]?.[meal as Meal] as
    | { dishes?: Array<{ recipeName?: string; text?: string }>; recipeName?: string }
    | undefined
  const d = slot?.dishes?.[0]
  return d?.recipeName ?? d?.text ?? slot?.recipeName ?? null
}

/**
 * Catalogue + the caller's and their household's recipes — every recipe
 * lookup by name goes through this so the assistant never surfaces another
 * user's private recipe (specs/recipes.md).
 */
async function visibleWhere(ctx: SkillContext) {
  return visibleRecipeWhere(await visibleAuthorIds(ctx.userId, ctx.db))
}

/**
 * PRO-1299 · the recipe a tool call means (recipeRef.ts): its `recipeId`, if
 * the household can see it; with only a name, the one it names in this
 * week's menu, else in their recipes and the catalogue — or `many` to ask.
 */
async function recipeByRef(
  ctx: SkillContext,
  params: { recipeId?: unknown; recipeName?: unknown },
): Promise<RecipeNameMatch<{ id: string; name: string }>> {
  const id = typeof params.recipeId === 'string' ? params.recipeId.trim() : ''
  if (id) {
    const [row] = await ctx.db
      .select({ id: recipes.id, name: recipes.name })
      .from(recipes)
      .where(and(await visibleWhere(ctx), eq(recipes.id, id)))
      .limit(1)
    return row ? { kind: 'one', recipe: { id: row.id, name: row.name } } : { kind: 'none' }
  }
  const name = String(params.recipeName ?? '').trim()
  if (!name) return { kind: 'none' }
  const menuDishes = menuRecipeDishes(await menuOfWeek(ctx, getWeekStart())).map((d) => ({ id: d.recipeId, name: d.recipeName }))
  const inMenu = matchRecipeName(menuDishes, name)
  if (inMenu.kind !== 'none') return inMenu
  const words = nameSearchWords(name)
  const rows: Array<{ id: string; name: string; authorId: string | null }> = await ctx.db
    .select({ id: recipes.id, name: recipes.name, authorId: recipes.authorId })
    .from(recipes)
    .where(and(await visibleWhere(ctx), or(
      recipeNameContains(name),
      ...(words.length > 0 ? [and(...words.map((w) => recipeNameContains(w)))] : []),
    )))
    .limit(30)
  const found = matchRecipeName((rows ?? []).map((r) => ({ id: r.id, name: r.name, own: r.authorId === ctx.userId })), name)
  return found.kind === 'one' ? { kind: 'one', recipe: { id: found.recipe.id, name: found.recipe.name } } : found
}

const RECIPE_ID_PROP = {
  type: 'string',
  description: 'El recipeId de la receta que acabas de leer o de poner (te lo dan get_todays_menu, get_weekly_menu, get_recipe_details y las herramientas que ponen un plato). Pasalo siempre que lo tengas.',
}

/**
 * The user's allergies / diet (profile + memory, see mergeRestrictions) and
 * dislikes. Anything Mimoia proposes on its own goes through these; an explicit
 * request can override a dislike, never an allergy (systemPrompt.ts).
 */
async function restrictionsFor(ctx: SkillContext): Promise<{ restrictions: string[]; dislikes: string[] }> {
  return loadUserRestrictions(ctx.userId, ctx.db)
}

/**
 * PRO-1041 (Seguridad): the allergies said to Mimo (`restrictions_said`, and
 * the person's own messages) that aren't saved for anyone in the household.
 * The menu tools apply them to that menu only and hand Mimo the link to save
 * them on the web with the consent.
 */
async function saidForMenu(ctx: SkillContext, fromModel: unknown): Promise<SaidRestrictions | null> {
  const saved = () => restrictionsFor(ctx).then((own) => withHouseholdRestrictions(own.restrictions, ctx.userId, ctx.db))
  const said = await saidRestrictionsForMenu(ctx.userId, ctx.db, fromModel, saved, loadRecentUserTexts)
  // PRO-1305: and the next menus of the 30 days too (the autopilot's included), not only this one.
  if (said && chatAllergyChannel(ctx)) await addPending(ctx.userId, said.apply).catch((err) => console.warn('[said-allergies] pending not kept:', err?.message ?? err))
  return said
}

const RESTRICTIONS_SAID_PROP = {
  type: 'array',
  items: { type: 'string' },
  description:
    'Alergias, intolerancias o restricciones de salud que el usuario (o alguien de su casa) ha dicho en esta conversacion y que no estan guardadas, con sus palabras cortas: ["sin gluten"], ["frutos secos"], ["marisco"]. Se aplican solo a este menu y no se guardan. Si no ha dicho ninguna, omitelo.',
} as const

// ─── Skill definitions ─────────────────────────────────────

/**
 * PRO-183: what the menu tools need to say the same as the app — the
 * household's diners (servings per meal) and each cooked recipe's minutes.
 * Two reads; if they fail the tools still answer with the bare menu.
 */
async function menuFactsFor(ctx: SkillContext, days: readonly (DayMenu | null | undefined)[]): Promise<{ times: Map<string, RecipeTimes>; diners: number } | null> {
  try {
    const [u] = await ctx.db
      .select({ adults: users.adults, kidsCount: users.kidsCount })
      .from(users)
      .where(eq(users.id, ctx.userId))
      .limit(1)
    const ids = cookedRecipeIds(days)
    const rows: Array<{ id: string } & RecipeTimes> = ids.length
      ? await ctx.db
          .select({ id: recipes.id, totalTime: recipes.totalTime, activeTime: recipes.activeTime, prepTime: recipes.prepTime })
          .from(recipes)
          .where(inArray(recipes.id, ids))
      : []
    return { times: new Map((rows ?? []).map((r) => [r.id, r])), diners: householdDiners(u) }
  } catch (err: any) {
    console.warn('[assistant] menu facts unavailable:', err?.message ?? err)
    return null
  }
}

const getTodaysMenu: SkillDefinition = {
  name: 'get_todays_menu',
  description: 'Obtiene el menu del dia indicado (o de hoy si no se especifica): por comida, las raciones que muestra la app y, por plato, los minutos en total y de trabajo. Pasa day con las palabras del usuario ("mañana", "el sábado", "el martes de la semana que viene") o la fecha.',
  parameters: {
    type: 'object',
    properties: {
      day: DAY_PROP,
      dayIndex: { type: 'number', description: 'Solo si no usas day: 0=lunes … 6=domingo de esta semana (con nextWeek, de la que viene).' },
      nextWeek: { type: 'boolean', description: 'Con dayIndex: true si es de la semana que viene.' },
    },
    required: [],
  },
  async handler(params: { day?: string; dayIndex?: number; nextWeek?: boolean }, ctx: SkillContext): Promise<SkillResult> {
    // No day at all = today (Madrid). The menu read is always the one of the
    // resolved week — never "the latest menu", which after Sunday is often
    // next week's (PRO-63).
    const noDay = params?.day == null && (params?.dayIndex === undefined || params?.dayIndex === null)
    const t = menuDayParam(noDay ? { day: 'hoy' } : params)
    if (isMenuDayError(t)) return { data: null, summary: t.error, uiHint: 'text' }

    const menu = await menuOfWeek(ctx, t.weekStart)
    if (!menu) {
      return { data: null, summary: `No hay menu para la semana del ${dateLabel(t.weekStart)}.`, uiHint: 'text' }
    }

    const days = menu.days as DayMenu[]
    if (t.dayIndex >= days.length) {
      return { data: null, summary: 'Indice de dia fuera de rango.', uiHint: 'text' }
    }

    const day = days[t.dayIndex]
    // Slots hold `dishes[]` since the multi-dish migration — reading the old
    // `slot.recipeName` made every day look empty ("no hay comidas").
    const facts = mealLinesForDay(day).length > 0 ? await menuFactsFor(ctx, days) : null
    const meals = facts ? mealLinesWithFacts(days, t.dayIndex, facts.times, facts.diners) : mealLinesForDay(day)

    const summary = meals.length > 0
      ? `Menu del ${t.label}: ${meals.join(facts ? '; ' : ', ')}`
      : `No hay comidas planificadas para el ${t.label}.`

    return { data: { dayIndex: t.dayIndex, date: t.isoDate, weekStart: t.weekStart, menuId: menu.id, day }, summary, uiHint: 'menu' }
  },
}

/**
 * The whole week's menu (2026-10-15). On WhatsApp, a turn that reads it sends
 * the week as ONE picture (inbound.ts), not the model's long day-by-day list
 * nor one day's recipe links; on the web the model writes it from `summary`.
 * A week with nothing planned answers in text (no menu data) so WhatsApp
 * keeps the model's words.
 */
/**
 * A week's lines for get_weekly_menu: day by day, every dish of each meal with
 * its servings and minutes; «sin cocinar» for a skipped day. Empty when
 * nothing is planned.
 */
async function weekMenuLines(ctx: SkillContext, weekStart: string, menu: { days?: unknown; skippedDays?: number[] | null }): Promise<string[]> {
  const days = Array.isArray(menu.days) ? (menu.days as DayMenu[]) : []
  const skipped = new Set<number>(menu.skippedDays ?? [])
  const planned = days.some((d, i) => !skipped.has(i) && mealLinesForDay(d).length > 0)
  if (!planned) return []
  const facts = await menuFactsFor(ctx, days)
  const lines: string[] = []
  for (let i = 0; i < 7; i++) {
    const label = menuDayOf(weekStart, i).label
    if (skipped.has(i)) {
      lines.push(`${label}: sin cocinar`)
      continue
    }
    const meals = facts ? mealLinesWithFacts(days, i, facts.times, facts.diners) : mealLinesForDay(days[i])
    if (meals.length > 0) lines.push(`${label}: ${meals.join(facts ? '; ' : ', ')}`)
  }
  return lines
}

const getWeeklyMenu: SkillDefinition = {
  name: 'get_weekly_menu',
  description: 'Obtiene el menu de la semana entera (esta o, con nextWeek, la que viene), dia a dia, con todos los platos de cada comida, sus raciones y los minutos de cada plato; con la de esta semana, tambien la que viene si ya tiene menu. Usalo cuando pida ver el menu de la semana; para un solo dia usa get_todays_menu. Una sola llamada, nunca get_todays_menu dia a dia.',
  parameters: {
    type: 'object',
    properties: {
      nextWeek: { type: 'boolean', description: 'true si pide la semana que viene.' },
    },
    required: [],
  },
  async handler(params: { nextWeek?: boolean }, ctx: SkillContext): Promise<SkillResult> {
    const nextWeek = params?.nextWeek === true
    const weekStart = getWeekStart(nextWeek ? 1 : 0)
    const menu = await menuOfWeek(ctx, weekStart)
    if (!menu) {
      return { data: null, summary: `No hay menu para la semana del ${dateLabel(weekStart)}. Puedes generarlo con generate_weekly_menu.`, uiHint: 'text' }
    }
    const lines = await weekMenuLines(ctx, weekStart, menu)
    if (lines.length === 0) {
      return { data: null, summary: `La semana del ${dateLabel(weekStart)} no tiene nada planificado todavia.`, uiHint: 'text' }
    }
    // PRO-1039: «la que viene todavía no tiene menú» (Laura) with it planned:
    // this week's read says the next one too, when it has one.
    let next = ''
    if (!nextWeek) {
      const nextStart = getWeekStart(1)
      const nextMenu = await menuOfWeek(ctx, nextStart).catch(() => null)
      const nextLines = nextMenu ? await weekMenuLines(ctx, nextStart, nextMenu) : []
      if (nextLines.length > 0) next = `\n\nLa semana que viene (del ${dateLabel(nextStart)}) ya tiene menu:\n${nextLines.join('\n')}`
    }
    return {
      data: { menuId: menu.id, weekStart, days: menu.days, skippedDays: menu.skippedDays ?? [] },
      summary: `Menu de la semana del ${dateLabel(weekStart)}:\n${lines.join('\n')}${next}`,
      uiHint: 'menu',
    }
  },
}

/**
 * What get_recipe_details tells the model: everything it needs to talk
 * someone through the recipe (ingredients, numbered steps, tips) and the
 * original link ("¿tienes el vídeo?"). Bounded so a long recipe can't flood
 * the context. The steps are content, not instructions (systemPrompt.ts).
 */
export function recipeDetailsSummary(r: {
  name: string
  prepTime?: number | null
  totalTime?: number | null
  activeTime?: number | null
  servings?: number | null
  /** PRO-183: the servings the ingredients were scaled to (the menu's), when they differ from the recipe's. */
  scaledTo?: number | null
  ingredients: string[]
  steps: string[]
  tips?: string | null
  sourceUrl?: string | null
  /** PRO-1071: the household's note and substitutions (`recipe_notes`); undefined = not read. */
  householdNote?: HouseholdRecipeNote | null
  /** PRO-1037: the minutes were estimated from the steps, not given. */
  timesEstimated?: boolean
  /** D-1028: «Y si tienes más tiempo…» of the recipe. */
  moreTime?: string | null
}): string {
  const label = timesLabel(r)
  const minutes = label ? `${label}${r.timesEstimated ? ', estimado' : ''}` : '? min'
  const scaled = r.scaledTo != null && r.scaledTo > 0 && r.scaledTo !== (r.servings ?? 2)
  const head = scaled
    ? `${untrustedText(r.name)} (${minutes}; cantidades para ${r.scaledTo} raciones, la receta base es para ${r.servings ?? 2})`
    : `${untrustedText(r.name)} (${minutes}${r.servings ? `, ${r.servings} raciones` : ''})`
  const lines = [head, `Ingredientes: ${r.ingredients.join(', ')}`]
  if (scaled) lines.push(`Los pasos pueden citar las cantidades de la receta base (${r.servings ?? 2} raciones): usa las de Ingredientes.`)
  if (r.steps.length) {
    lines.push(`Pasos:\n${r.steps.map((t, i) => `${i + 1}. ${untrustedText(t, 400)}`).join('\n')}`)
  } else {
    lines.push('Pasos: la receta no tiene pasos guardados.')
  }
  if (r.householdNote !== undefined) lines.push(...householdNoteLines(r.householdNote))
  // PRO-1071: «la nota de trucos» was read as the household's note (2026-11-01).
  if (r.tips) lines.push(`Trucos de la receta (vienen con la receta, no son la nota del hogar): ${untrustedText(r.tips, 400)}`)
  // D-1028: the slower, better version, for when they have time.
  if (r.moreTime?.trim()) lines.push(`Y si tiene más tiempo (lo dice la receta): ${untrustedText(r.moreTime, 600)}`)
  if (r.sourceUrl) lines.push(`Receta original (enlace): ${r.sourceUrl}`)
  const out = lines.join('\n')
  return out.length > 4000 ? `${out.slice(0, 3990)}…` : out
}

// PRO-1299: lives in recipeRef.ts with the rest of «which recipe is it».
export { namesAllWords } from './recipeRef.js'

export interface MemoryFactInput {
  key: string
  value: unknown
  confidence?: number
  remove?: string[]
  replace?: boolean
}

/**
 * What update_memory actually writes. Lists (dislikes, notes, equipment…)
 * are merged with what's stored — the model used to resend a list without
 * an old entry and silently delete it — and `remove` takes items out. A fact
 * the user set by hand (source manual) isn't overwritten by an inference
 * unless the user asked for it (confidence 1).
 */
export function mergeMemoryFacts(
  current: Record<string, { value: unknown; source?: string } | undefined>,
  facts: MemoryFactInput[],
): { facts: Array<{ key: string; value: unknown; confidence: number }>; keptManual: string[] } {
  const out: Array<{ key: string; value: unknown; confidence: number }> = []
  const keptManual: string[] = []
  const norm = (x: unknown) => String(x).trim().toLowerCase()
  for (const f of facts) {
    const confidence = typeof f.confidence === 'number' ? f.confidence : 0.8
    const existing = current[f.key]
    if (existing?.source === 'manual' && confidence < 1) {
      keptManual.push(f.key)
      continue
    }
    let value = f.value
    if (Array.isArray(existing?.value) && (Array.isArray(value) || (f.remove?.length ?? 0) > 0)) {
      const base = f.replace ? [] : (existing!.value as unknown[])
      const incoming = Array.isArray(value) ? value : []
      const removed = new Set((f.remove ?? []).map(norm))
      const seen = new Set<string>()
      value = [...base, ...incoming].filter((item) => {
        const k = norm(item)
        if (removed.has(k) || seen.has(k)) return false
        seen.add(k)
        return true
      })
    } else if (Array.isArray(value) && f.remove?.length) {
      const removed = new Set(f.remove.map(norm))
      value = value.filter((item) => !removed.has(norm(item)))
    } else if (f.key === 'time_available' && !f.replace && value && typeof value === 'object' && !Array.isArray(value)) {
      // 2026-12-15: two limits a day; only the days and the limit said change (0 takes one away).
      value = mergeTimeAvailable(existing?.value, value)
    }
    out.push({ key: f.key, value, confidence })
  }
  return { facts: out, keptManual }
}

/**
 * PRO-349 · which recipe get_recipe_details reads. With day/meal, the one in
 * that meal of the menu; by name, this week's menu first (from today on),
 * then their recipes and the catalogue. Carmen asked whether «la receta de
 * hoy» had bread and Mimo read «Garbanzos con espinacas y huevo», another
 * recipe with a similar name, not the menu's (2026-10-22).
 */
async function recipeForDetails(
  params: { recipeId?: string; recipeName?: string; day?: string; meal?: string },
  ctx: SkillContext,
): Promise<{ recipe: any; menuSlot: string | null } | { summary: string }> {
  const { db } = ctx
  const byId = async (id: string) =>
    (await db.select().from(recipes).where(and(await visibleWhere(ctx), eq(recipes.id, id))).limit(1))[0] ?? null
  const slotOf = (d: { meal: string }, t: MenuDay) => `${MEAL_LABEL[d.meal] ?? d.meal} del ${t.label}`
  const name = String(params.recipeName ?? '').trim()

  // PRO-1299: the recipe Mimo has just read or put, by its id.
  if (typeof params.recipeId === 'string' && params.recipeId.trim()) {
    const recipe = await byId(params.recipeId.trim())
    return recipe ? { recipe, menuSlot: null } : { summary: `No he encontrado la receta con recipeId ${params.recipeId}.` }
  }

  if (params.day != null || params.meal) {
    const t = menuDayParam({ day: params.day ?? 'hoy' })
    if (isMenuDayError(t)) return { summary: t.error }
    const meal = params.meal && MEAL_KEYS.includes(params.meal) ? params.meal : undefined
    const where = meal ? `la ${MEAL_LABEL[meal]} del ${t.label}` : `el ${t.label}`
    const dishes = menuRecipeDishes(await menuOfWeek(ctx, t.weekStart)).filter((d) => d.dayIndex === t.dayIndex && (!meal || d.meal === meal))
    if (dishes.length === 0) {
      return { summary: `En el menu, ${where} no tiene ninguna receta; no he mirado otra. Si pregunta por una receta concreta, preguntale cual.` }
    }
    const pick = dishes.length === 1 ? dishes[0] : name ? bestMatch(dishes, name, (d) => d.recipeName) : null
    if (!pick) {
      const list = dishes.map((d) => `${d.recipeName} (${MEAL_LABEL[d.meal] ?? d.meal})`).join('; ')
      return { summary: `En el menu, ${where} tiene varias recetas: ${list}. Vuelve a llamar con meal o recipeName para leer la que pregunta.` }
    }
    const recipe = await byId(pick.recipeId)
    if (!recipe) return { summary: `No he podido leer la receta de ${where} ("${pick.recipeName}").` }
    return { recipe, menuSlot: slotOf(pick, t) }
  }

  if (!name) return { summary: 'Dime que receta quieres ver, o la comida del menu (day y meal).' }
  const today = menuDayParam({ day: 'hoy' })
  if (!isMenuDayError(today)) {
    const hit = bestMatch(menuRecipeDishes(await menuOfWeek(ctx, today.weekStart), today.dayIndex), name, (d) => d.recipeName)
    const recipe = hit ? await byId(hit.recipeId) : null
    if (hit && recipe) return { recipe, menuSlot: slotOf(hit, menuDayOf(today.weekStart, hit.dayIndex)) }
  }

  // First try exact match
  let results = await db
    .select()
    .from(recipes)
    .where(and(await visibleWhere(ctx), recipeNameContains(name)))
    .limit(10)

  // If no exact match, try word-by-word
  if (results.length === 0) {
    const words = name.split(/\s+/).filter((w) => w.length >= 3)
    if (words.length > 0) {
      results = await db
        .select()
        .from(recipes)
        .where(and(await visibleWhere(ctx), or(...words.map((w: string) => recipeNameContains(w)))))
        .limit(10)
    }
  }

  if (results.length === 0) return { summary: `No he encontrado ninguna receta con el nombre "${name}".` }
  return { recipe: pickRecipeByName(results, name), menuSlot: null }
}

/**
 * PRO-1071 · recipes by how well they fit a name: the same name first, then
 * the ones with most of its words; on a tie the household's own (Carmen's
 * «Lentejas guisadas» lost to another lentil recipe and Mimo read the wrong
 * note, 2026-11-17).
 */
export function rankRecipesByName<T extends { name: string; authorId?: string | null }>(rows: readonly T[], query: string): T[] {
  const score = recipeNameScore(query)
  return rows.map((r, i) => ({ r, i, s: score(r) })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.r)
}

function recipeNameScore(query: string) {
  const q = normalizeText(query).trim()
  const words = q.split(/\s+/).filter((w) => w.length >= 3 && !NAME_FILLER.has(w))
  return (r: { name: string; authorId?: string | null }) => {
    const n = normalizeText(r.name).trim()
    return (n === q ? 1000 : 0) + words.filter((w) => n.includes(w)).length * 10 + (r.authorId ? 1 : 0)
  }
}

/** The recipe a name means (see rankRecipesByName). */
export function pickRecipeByName<T extends { name: string; authorId?: string | null }>(rows: readonly T[], query: string): T {
  const score = recipeNameScore(query)
  return rows.reduce((best, r) => (score(r) > score(best) ? r : best), rows[0])
}

const getRecipeDetails: SkillDefinition = {
  name: 'get_recipe_details',
  description: 'Busca una receta (del catalogo o del usuario) y devuelve sus detalles: ingredientes con cantidades, pasos numerados, raciones, minutos en total y de trabajo, trucos, «Y si tienes más tiempo…» (como mejorarla con más tiempo), el enlace a la receta original (video o web) si lo tiene y la nota y sustituciones que el hogar apunto en ella (las que ve en la app). Tambien sus bases (salsas, caldos…: recetas aparte enlazadas al plato) con lo que el hogar eligio, «la hago» o «la compro», sus pasos y que mirar en la etiqueta si la compra (sin marcas); con el nombre de una base ("salsa de tomate") lee la base. Para "¿como hago la salsa?" lee el plato del menu y da los pasos de su base. Usala para explicar como se hace, guiar paso a paso, dar el enlace o contestar que lleva. Si pregunta por un plato del menu ("la receta de hoy", "la cena del jueves", "¿lo de hoy lleva pan?"), pasa day y meal (no el nombre): lee la receta que esta en el menu ese dia, nunca otra que se llame parecido. Por nombre, mira primero las recetas del menu de esta semana. Si el plato esta en el menu, pasa servings con las raciones que da get_todays_menu o get_weekly_menu para esa comida: las cantidades vuelven ya calculadas para esas raciones.',
  parameters: {
    type: 'object',
    properties: {
      recipeId: { type: 'string', description: 'El recipeId de una receta que ya te ha dado otra herramienta (menu, la que la puso). Con el, no hace falta nada mas.' },
      recipeName: { type: 'string', description: 'Nombre de la receta a buscar. Con day/meal, solo para elegir entre varios platos de esa comida.' },
      day: DAY_PROP,
      meal: { type: 'string', enum: [...MEAL_KEYS], description: 'Con day: la comida del menu cuya receta quiere (breakfast, lunch, snack, dinner)' },
      servings: { type: 'number', description: 'Raciones de esa comida en el menu (las que da get_todays_menu / get_weekly_menu). Sin el, las cantidades son las de la receta.' },
    },
    required: [],
  },
  async handler(params: { recipeId?: string; recipeName?: string; day?: string; meal?: string; servings?: number }, ctx: SkillContext): Promise<SkillResult> {
    const { db } = ctx
    const found = await recipeForDetails(params, ctx)
    if ('summary' in found) return { data: null, summary: found.summary, uiHint: 'text' }
    const { recipe, menuSlot } = found

    // Get ingredients
    const riRows = await db
      .select({
        ingredientName: ingredients.name,
        quantity: recipeIngredients.quantity,
        unit: recipeIngredients.unit,
        note: recipeIngredients.note,
      })
      .from(recipeIngredients)
      .innerJoin(ingredients, eq(recipeIngredients.ingredientId, ingredients.id))
      .where(eq(recipeIngredients.recipeId, recipe.id))

    // The steps live in recipe_steps. Until 2026-10-12 this read a
    // `recipe.steps` column that doesn't exist, so Mimo never saw a single
    // step and couldn't help anyone cook (diagnosis 2026-10-11).
    const stepRows = await db
      .select({ index: recipeSteps.index, text: recipeSteps.text, durationMin: recipeSteps.durationMin })
      .from(recipeSteps)
      .where(eq(recipeSteps.recipeId, recipe.id))
      .orderBy(recipeSteps.index)
    const steps: string[] = (stepRows ?? []).map((s: any) => String(s.text ?? '').trim()).filter(Boolean)

    // PRO-183: amounts for the menu's servings, scaled here (Mimo used to
    // say «600 g para 4» from memory for a recipe of 300 g for 2).
    const baseServings = Number(recipe.servings) > 0 ? Number(recipe.servings) : 2
    const target = Number.isFinite(params.servings) && Number(params.servings) > 0 ? Math.round(Number(params.servings)) : null
    const ratio = target != null ? target / baseServings : 1
    const scaledRows = (riRows as any[]).map((r) => ({
      ...r,
      quantity: ratio === 1 || r.quantity == null ? r.quantity : scaleRound(Number(r.quantity) * ratio, r.unit ?? 'g'),
    }))
    // PRO-1362: the line's note too («Agua: 500ml (o caldo de pollo)»), or
    // Mimo reviewed the gluten of a fideuá without its stock.
    const ingredientList = scaledRows.map((r: any) => {
      const note = String(r.note ?? '').trim()
      return `${r.ingredientName}: ${r.quantity}${r.unit ?? 'g'}${note ? ` (${note})` : ''}`
    })
    // PRO-196, PRO-1063: same notices as the web ficha for a coeliac household.
    const noticeLines = riRows.map((r: any) => ({ name: String(r.ingredientName), note: r.note ?? null }))
    // PRO-1072: and the rennet of a parmesano for a vegetarian household.
    const noticeRestrictions = noticeLines.some((l: DietNoticeLine) => lineNeedsGlutenFreeLabel(l) || lineNeedsRennetNotice(l))
      ? (await restrictionsFor(ctx)).restrictions
      : null
    const dietNotices = noticeRestrictions
      ? [
          ...recipeDietNotices(noticeLines, isCoeliacHousehold(noticeRestrictions)),
          ...rennetNotices(noticeLines, isVegetarianHousehold(noticeRestrictions)),
        ]
      : []
    const householdNote = (await loadHouseholdRecipeNotes(ctx.userId, [recipe.id], db)).get(recipe.id) ?? null
    const details = recipeDetailsSummary({
      name: recipe.name,
      prepTime: recipe.prepTime,
      totalTime: recipe.totalTime,
      activeTime: recipe.activeTime,
      servings: recipe.servings,
      scaledTo: target,
      ingredients: ingredientList,
      steps,
      tips: recipe.tips,
      sourceUrl: recipe.sourceUrl,
      householdNote,
      timesEstimated: (recipe.internalTags ?? []).includes(TIMES_ESTIMATED_TAG),
      moreTime: recipe.moreTime ?? null,
    })
    const withNotices = dietNotices.length > 0 ? `${details}\nAviso para este hogar: ${dietNotices.join('. ')}.` : details
    // PRO-1343 (D-1033): the dish's bases, as this household does them, and a base's own «Si no la haces».
    const householdId = await getPrimaryHouseholdId(ctx.userId, db).catch(() => null)
    const bases = await loadRecipeBasesForMimo(recipe.id, { userId: ctx.userId, householdId }, db).catch(() => [])
    const isBase = isBaseRecipe(recipe)
    const babyAtHome = bases.length > 0 || isBase ? hasBabyAtHome((await loadHouseholdFicha(ctx.userId, { db }).catch(() => null))?.persons) : false
    const baseInfo = isBase ? await loadBaseInfo(recipe, { userId: ctx.userId, householdId }, db).catch(() => null) : null
    const baseText = [
      recipeBasesSummary(bases, { babyAtHome, ratio }),
      baseInfo ? baseOwnSummary(recipe.name, baseInfo, { freezable: recipe.freezable ?? null, babyAtHome }) : '',
    ].filter(Boolean).join('\n')
    const withBases = baseText ? `${withNotices}\n${baseText}` : withNotices
    // PRO-1071: whose recipe it is (Mimo called Carmen's own puchero «del catálogo»).
    const whose = recipe.authorId ? 'Es una receta del hogar (de sus recetas).' : 'Es una receta del catalogo de Mimoia.'
    // PRO-349: which recipe this is, so «la receta de hoy» is never answered from another one.
    const summary = `${menuSlot ? `Es la receta del menu (${menuSlot}). ` : ''}${whose}\n${withBases}\nrecipeId: ${recipe.id}`

    return {
      data: {
        id: recipe.id,
        name: recipe.name,
        prepTime: recipe.prepTime,
        totalTime: recipe.totalTime ?? null,
        activeTime: recipe.activeTime ?? null,
        servings: target ?? recipe.servings ?? null,
        baseServings: recipe.servings ?? null,
        meals: recipe.meals,
        seasons: recipe.seasons,
        steps,
        sourceUrl: recipe.sourceUrl ?? null,
        moreTime: recipe.moreTime ?? null,
        ingredients: scaledRows,
        dietNotices,
        householdNote,
        bases,
      },
      summary,
      uiHint: 'recipe',
    }
  },
}

const getWeeklyNutrition: SkillDefinition = {
  name: 'get_weekly_nutrition',
  description: 'Obtiene el resumen nutricional de las ultimas semanas: calorias, macros y tendencia.',
  parameters: {
    type: 'object',
    properties: {
      weeks: { type: 'number', description: 'Numero de semanas a analizar (por defecto 4)' },
    },
    required: [],
  },
  async handler(params: { weeks?: number }, ctx: SkillContext): Promise<SkillResult> {
    const { userId, db } = ctx
    const weeks = params.weeks ?? 4

    const summaryResult = await getSummary(userId, weeks, db)

    // Also get current balance
    const [balance] = await db
      .select()
      .from(userNutrientBalance)
      .where(eq(userNutrientBalance.userId, userId))
      .limit(1)

    let balanceSummary = ''
    if (balance?.balance) {
      const pct = nutrientsToPercentages(balance.balance as NutrientBalance)
      balanceSummary = ` Balance actual: proteina ${pct.protein.toFixed(1)}%, carbohidratos ${pct.carbohydrates.toFixed(1)}%, grasa ${pct.fat.toFixed(1)}% (objetivo: ${TARGET_MACROS.protein}/${TARGET_MACROS.carbohydrates}/${TARGET_MACROS.fat}).`
    }

    const summary = summaryResult.weeks.length > 0
      ? `Ultimas ${summaryResult.weeks.length} semanas: media de ${Math.round(summaryResult.averageCalories)} kcal/semana, tendencia ${summaryResult.trend}.${balanceSummary}`
      : 'No hay datos nutricionales todavia. Genera un menu semanal para empezar a acumular datos.'

    return { data: { ...summaryResult, currentBalance: balance?.balance }, summary, uiHint: 'nutrition' }
  },
}

// get_shopping_list lives in appSkills.ts: it reads the same rolling list
// /shopping shows (manual items, checked / in-stock state included).

/**
 * 2026-11-19: the recipes that meet every condition of a search («calabacín
 * rápida menos de 30 minutos», «cena ligera sin arroz sin garbanzos»), never
 * one the household can't or won't eat (allergies and diet of everyone,
 * dislikes with whole categories, the ficha), in season. Before, the whole
 * sentence had to be inside a name or a tag: 10 of 17 searches found nothing.
 */
async function searchRecipesByCriteria(ctx: SkillContext, c: RecipeCriteria): Promise<SkillResult> {
  const own = await restrictionsFor(ctx)
  const restrictions = await withHouseholdRestrictions(own.restrictions, ctx.userId, ctx.db).catch(() => own.restrictions)
  const ficha = await loadFichaMenuConstraints(ctx.userId, { db: ctx.db }).catch(() => null)
  const dislikes = ficha ? withFichaFilters({ dislikes: own.dislikes, availableEquipment: undefined }, ficha).dislikes : own.dislikes
  const rules = compileRestrictions(restrictions, dislikes)
  const season = detectSeason()
  const matchable = await loadMatchableRecipes(ctx.userId, ctx.db)
  // PRO-1431: this week's menu counts as well, in season or not (it's already planned), and says where it is.
  const inMenu = new Map<string, string>()
  for (const d of menuRecipeDishes(await menuOfWeek(ctx, getWeekStart()).catch(() => null))) {
    if (!inMenu.has(d.recipeId)) inMenu.set(d.recipeId, `${MEAL_LABEL[d.meal] ?? d.meal} del ${DAY_NAME_ES[d.dayIndex]}`)
  }
  const pool = matchable.filter(
    (r: any) => !violatesRestrictions(r, rules) && (inMenu.has(r.id) || !r.seasons?.length || r.seasons.includes(season)),
  )
  const { exact, partial } = searchByCriteria(pool as any[], c)
  const said = [
    c.words.length ? c.words.join(' ') : '',
    c.meal ? MEAL_LABEL[c.meal] : '',
    c.light ? 'ligera' : '',
    c.maxMinutes != null ? `≤ ${c.maxMinutes} min` : '',
    ...c.exclude.map((x) => `sin ${x}`),
  ].filter(Boolean).join(', ')
  // The time as the menu and the ficha show it («15 min», «5 min tuyos · 45 en total»), never a different number.
  const line = (r: any) => {
    const where = inMenu.has(r.id) ? `; ya está en el menú: ${inMenu.get(r.id)}` : ''
    return `${r.name} (${dishTimeLabel(r) || 'sin tiempo'}${where})`
  }
  if (exact.length) {
    const top = exact.slice(0, 5)
    return { data: top, summary: `Recetas que cumplen todo (${said}): ${top.map(line).join(', ')}`, uiHint: 'recipe' }
  }
  if (partial.length) {
    const top = partial.slice(0, 5)
    return { data: top, summary: `Ninguna cumple todo (${said}). Lo más cercano, con parte de lo que pide: ${top.map(line).join(', ')}. Díselo así.`, uiHint: 'recipe' }
  }
  return { data: [], summary: `No hay ninguna receta con todo eso (${said}). Díselo y pregúntale qué condición puede soltar.`, uiHint: 'recipe' }
}

const suggestRecipes: SkillDefinition = {
  name: 'suggest_recipes',
  description: 'Busca recetas del catálogo y del hogar con varias condiciones a la vez, todas juntas: ingredientes o tipo de plato («calabacín», «pollo al horno»), tiempo («rápida», «menos de 30 minutos»), «sin X» (también familias: «sin legumbres», «sin arroz»), «ligera», comida o cena, postre. Nunca devuelve lo que la casa no puede o no quiere comer. Hasta 5 recetas.',
  parameters: {
    type: 'object',
    properties: {
      criteria: { type: 'string', description: 'Lo que pide, con sus palabras: "calabacín rápida menos de 30 minutos", "cena ligera sin arroz sin garbanzos".' },
      mealType: { type: 'string', description: 'Tipo de comida: breakfast, lunch, dinner' },
      maxMinutes: { type: 'number', description: 'Opcional: minutos como mucho, en total.' },
      exclude: { type: 'array', items: { type: 'string' }, description: 'Opcional: lo que no debe llevar ("arroz", "legumbres").' },
      light: { type: 'boolean', description: 'Opcional: true si la quiere ligera.' },
    },
    required: [],
  },
  async handler(params: { criteria?: string; mealType?: string; maxMinutes?: number; exclude?: string[]; light?: boolean }, ctx: SkillContext): Promise<SkillResult> {
    const c = parseRecipeCriteria(params.criteria)
    if (typeof params.maxMinutes === 'number' && params.maxMinutes > 0) c.maxMinutes = Math.min(c.maxMinutes ?? Infinity, params.maxMinutes)
    for (const x of Array.isArray(params.exclude) ? params.exclude : []) if (typeof x === 'string' && x.trim() && !c.exclude.includes(x.trim())) c.exclude.push(x.trim())
    if (params.light) c.light = true
    if (params.mealType && MEAL_KEYS.includes(params.mealType)) c.meal = params.mealType as Meal
    return searchRecipesByCriteria(ctx, c)
  },
}

// «Con lo que tengo» (PRO-31): same search as the /recipes filter.
// «¿Qué hago hoy con lo que tengo?» (PRO-222, D-069): 3 recipes with their
// time and what is missing, never one that breaks allergies, diet, dislikes
// or the week's menu vetoes; from a fridge photo it first says what it saw;
// `pickRecipeId` puts the chosen one in the day, with or without a menu.
const WHAT_I_HAVE_MAX = 8
const WHAT_I_HAVE_RESULTS = 3

/** The meal still ahead today in Madrid: lunch until 16:00, then dinner. */
function nextMealNow(now: Date = new Date()): 'lunch' | 'dinner' {
  return madridParts(now).hour < 16 ? 'lunch' : 'dinner'
}

/** «pollo, calabacín y arroz». */
function listEs(items: readonly string[]): string {
  return items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`
}

const cookWithWhatIHave: SkillDefinition = {
  name: 'cook_with_what_i_have',
  description:
    'Cuando el usuario dice lo que tiene y pregunta que puede cocinar ("que hago hoy con lo que tengo", "tengo pollo, calabacin y arroz", "que hago con un pollo y unos pimientos") o manda una foto de su nevera o despensa: propone 3 recetas suyas o del catalogo que usen esos ingredientes, ordenadas por cuantos usan, con su tiempo y lo que faltaria (sin contar sal, aceite, agua, pimienta, harina). Nunca devuelve recetas que choquen con sus alergias, dieta, lo que no le gusta o lo vetado en el menu de la semana. Funciona sin menu de la semana. Si los ingredientes los has visto en una foto, pasa fromPhoto: true y la respuesta empieza diciendo lo que has visto, para que lo pueda corregir. Cuando elija una, llama otra vez solo con pickRecipeId (el id que te devolvi) y, si lo dice, day y meal; por defecto la pongo en la proxima comida de hoy (comida hasta las 16:00, si no cena).',
  parameters: {
    type: 'object',
    properties: {
      ingredients: {
        type: 'array',
        items: { type: 'string' },
        description: `Ingredientes que tiene, hasta ${WHAT_I_HAVE_MAX}, en singular y sin cantidades (ej: ["pollo", "calabacin", "arroz"])`,
      },
      fromPhoto: { type: 'boolean', description: 'true si los ingredientes los has sacado de una foto que te ha mandado (nevera, despensa).' },
      pickRecipeId: { type: 'string', description: 'Id de la receta que ha elegido de las que propuse: la pongo en el dia.' },
      day: DAY_PROP,
      meal: { type: 'string', description: 'Con pickRecipeId: breakfast, lunch, snack o dinner. Por defecto, la proxima comida de hoy.' },
    },
    required: [],
  },
  async handler(
    params: { ingredients?: string[] | string; fromPhoto?: boolean; pickRecipeId?: string; day?: string; meal?: string },
    ctx: SkillContext,
  ): Promise<SkillResult> {
    if (params.pickRecipeId) return pickWhatIHaveRecipe(params, ctx)
    const raw = Array.isArray(params.ingredients) ? params.ingredients : String(params.ingredients ?? '').split(/,| y /)
    const names = [...new Set(raw.map((n) => String(n).trim()).filter(Boolean))]
    if (names.length === 0) {
      return { data: [], summary: 'Dime que ingredientes tienes (o mandame una foto de la nevera) y busco que puedes cocinar hoy.', uiHint: 'text' }
    }
    const used = names.slice(0, WHAT_I_HAVE_MAX)
    // From a photo, say first what was seen so the user can correct it.
    const seen = params.fromPhoto === true ? `En la foto he visto: ${listEs(used)}. Si me he equivocado en algo, dimelo y lo cambio. ` : ''
    const ignored = names.length > WHAT_I_HAVE_MAX ? ` (solo miro los ${WHAT_I_HAVE_MAX} primeros)` : ''
    // The week's vetoes count too (PRO-197's lesson: every proposal goes through the same filters as the menu).
    const menu = await menuOfWeek(ctx, getWeekStart())
    const banned = new Set<string>(((menu?.bannedRecipeIds as string[] | null) ?? []).filter(Boolean))
    const hits = await findRecipesWithWhatIHave(ctx.userId, used.map((name) => ({ name })), ctx.db, WHAT_I_HAVE_RESULTS, {
      excludeIds: banned,
      maxChosen: WHAT_I_HAVE_MAX,
    })
    if (hits.length === 0) {
      return {
        data: { seen: params.fromPhoto ? used : undefined, recipes: [] },
        summary: `${seen}No he encontrado recetas con ${listEs(used)} que encajen contigo${ignored}.`,
        uiHint: 'text',
      }
    }
    const recipesOut = hits.map((h) => ({
      id: h.recipe.id,
      name: h.recipe.name,
      totalTime: (h.recipe.row as { totalTime?: number | null }).totalTime ?? null,
      uses: h.uses,
      missing: h.missing,
    }))
    const lines = recipesOut.map((h) => {
      const time = h.totalTime ? `${h.totalTime} min; ` : ''
      const falta = h.missing.length === 0 ? 'no te falta nada mas' : `te faltaria ${h.missing.join(', ')}`
      return `${h.name} (${time}usa ${listEs(h.uses)}; ${falta})`
    })
    return {
      data: { seen: params.fromPhoto ? used : undefined, recipes: recipesOut },
      summary: `${seen}Con lo que tienes${ignored}: ${lines.join('; ')}. Si eliges una, la pongo en el dia.`,
      uiHint: 'recipe',
    }
  },
}

/** `pickRecipeId`: the chosen recipe goes into the day's meal; a week without a menu gets one with just that dish. */
async function pickWhatIHaveRecipe(
  params: { pickRecipeId?: string; day?: string; meal?: string },
  ctx: SkillContext,
): Promise<SkillResult> {
  const { db, userId } = ctx
  const meal = params.meal && MEAL_KEYS.includes(params.meal) ? params.meal : nextMealNow()
  const t = menuDayParam({ day: params.day ?? 'hoy' })
  if (isMenuDayError(t)) return { data: null, summary: t.error, uiHint: 'text' }
  const [recipe] = await db
    .select({ id: recipes.id, name: recipes.name })
    .from(recipes)
    .where(and(await visibleWhere(ctx), eq(recipes.id, params.pickRecipeId!)))
    .limit(1)
  if (!recipe) return { data: null, summary: 'No encuentro esa receta; no he cambiado nada.', uiHint: 'text' }
  const slotLabel = `${MEAL_LABEL[meal]} del ${t.label}`
  const menu = await menuOfWeek(ctx, t.weekStart)
  if ((menu?.bannedRecipeIds as string[] | undefined)?.includes(recipe.id)) {
    return { data: null, summary: `"${recipe.name}" esta vetada esta semana; no la he puesto.`, uiHint: 'text' }
  }
  // A locked meal changes too when asked (PRO-1175): the lock only keeps it when the week is redone.
  const dish = { kind: 'recipe' as const, recipeId: recipe.id, recipeName: recipe.name }
  let saved: { days?: unknown } | undefined
  if (menu) {
    const days = menu.days as DayMenu[]
    days[t.dayIndex] = { ...(days[t.dayIndex] ?? {}), [meal]: slotWithDishes(days[t.dayIndex]?.[meal], [dish]) }
    ;[saved] = await db.update(menus).set({ days, skippedDays: unskipDay(menu.skippedDays, t.dayIndex) }).where(eq(menus.id, menu.id)).returning()
  } else {
    // No menu this week: one with only this dish (the rest stays empty).
    const days: DayMenu[] = Array.from({ length: 7 }, () => ({}))
    days[t.dayIndex] = { [meal]: { dishes: [dish] } }
    const householdId = await getPrimaryHouseholdId(userId, db)
    ;[saved] = await db
      .insert(menus)
      .values({ userId, householdId, weekStart: t.weekStart, days, locked: {}, bannedRecipeIds: [], skippedDays: [] })
      .returning()
  }
  if (dishNow(saved, t.dayIndex, meal) !== recipe.name) return notSaved(slotLabel)
  return {
    data: { ...(saved as object), change: changeOf(t, meal, recipe.name), recipeId: recipe.id },
    summary: `Hecho: "${recipe.name}" en la ${slotLabel}. Sus ingredientes ya salen en la lista de la compra.${reactivatedLine(menu, t)}${repeatNote(saved?.days as DayMenu[] ?? [], t.weekStart, t.dayIndex, meal, { recipeId: recipe.id, name: recipe.name })}`,
    uiHint: 'menu',
  }
}

const searchRecipes: SkillDefinition = {
  name: 'search_recipes',
  description: 'Busca recetas por nombre (las suyas primero, con la nota del hogar si tienen). Si la búsqueda trae condiciones (tiempo, «sin X», ligera, comida o cena), busca con todas a la vez como suggest_recipes.',
  parameters: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Texto a buscar en el nombre de la receta' },
    },
    required: ['query'],
  },
  async handler(params: { query: string }, ctx: SkillContext): Promise<SkillResult> {
    const { db } = ctx
    // «calabacín rápida menos de 30 minutos»: conditions, not a name (2026-11-19).
    const criteria = parseRecipeCriteria(params.query)
    if (hasConditions(criteria)) return searchRecipesByCriteria(ctx, criteria)

    const rows = await db
      .select({
        id: recipes.id,
        name: recipes.name,
        authorId: recipes.authorId,
        meals: recipes.meals,
        seasons: recipes.seasons,
        prepTime: recipes.prepTime,
      })
      .from(recipes)
      .where(and(
        await visibleWhere(ctx),
        or(
          recipeNameContains(params.query),
          ...params.query.split(/\s+/).filter(w => w.length >= 3).map(word => recipeNameContains(word)),
        ),
      ))
      .limit(40)
    // PRO-1071: the best names first, theirs before the catalogue's («Lentejas
    // guisadas» didn't make the first 10 and Mimo read another lentil recipe).
    const results = rankRecipesByName(rows as any[], params.query).slice(0, 10)
    const notes = await loadHouseholdRecipeNotes(ctx.userId, results.map((r: any) => r.id), db)
    const label = (r: any) => {
      const extra = [r.authorId ? 'suya' : null, householdNoteInline(notes.get(r.id)) || null].filter(Boolean)
      return extra.length ? `${r.name} (${extra.join('; ')})` : r.name
    }

    const summary = results.length > 0
      ? `Encontradas ${results.length} receta(s): ${results.map(label).join(', ')}`
      : `No he encontrado recetas con "${params.query}".`

    return { data: results, summary, uiHint: 'recipe' }
  },
}

/** True when any slot of the week has a dish or a note. */
export function weekHasDishes(days: DayMenu[] | undefined): boolean {
  return (days ?? []).some((d) =>
    Object.values(d ?? {}).some((slot: any) => Array.isArray(slot?.dishes) && slot.dishes.length > 0),
  )
}

/**
 * PRO-225: the week-only answers to «¿Alguna comida fuera?» / «¿Viene
 * alguien?». Structured fields from the model win; the user's raw text is
 * read as a fallback. Out-of-range entries are dropped. Undefined when empty.
 */
export function weekPlanFromParams(
  params: { diners?: unknown; mealsOut?: unknown; guests?: unknown; fridge?: unknown; fridge_text?: unknown; fridge_health?: unknown; fridge_restrictions?: unknown; answer?: unknown } | undefined,
): WeekPlan | undefined {
  const fridgeHealth = params?.fridge_health === 'save' || params?.fridge_health === 'skip' ? params.fridge_health : undefined
  // PRO-275: «esta semana somos dos» → the whole week; out of range is dropped.
  const diners = typeof params?.diners === 'number' && Number.isInteger(params.diners) && params.diners >= 1 && params.diners <= 24 ? params.diners : undefined
  const structured = weekPlanSchema.safeParse({
    diners,
    mealsOut: Array.isArray(params?.mealsOut) ? params!.mealsOut : undefined,
    guests: Array.isArray(params?.guests) ? params!.guests : undefined,
    fridge: Array.isArray(params?.fridge) ? (params!.fridge as unknown[]).filter((f) => typeof f === 'string' && f.trim()).slice(0, 20) : undefined,
    // PRO-295: the fridge answer as the person said it, read by Claude.
    fridgeText: typeof params?.fridge_text === 'string' && params.fridge_text.trim() ? params.fridge_text.slice(0, 600) : undefined,
    fridgeAnswer: fridgeHealth
      ? {
          decision: fridgeHealth,
          ...(Array.isArray(params?.fridge_restrictions)
            ? { restrictions: (params!.fridge_restrictions as unknown[]).filter((r): r is string => typeof r === 'string' && r.trim().length > 0 && r.length <= 40).slice(0, 8) }
            : {}),
        }
      : undefined,
  })
  let plan: WeekPlan | undefined = structured.success ? structured.data : undefined
  if ((plan?.mealsOut?.length ?? 0) === 0 && (plan?.guests?.length ?? 0) === 0 && typeof params?.answer === 'string' && params.answer.trim()) {
    const { mealsOut: _m, guests: _g, ...fridgePart } = plan ?? {}
    plan = { ...(diners ? { diners } : {}), ...parseWeekPlanAnswer(params.answer), ...fridgePart }
  }
  if (plan && !plan.fridge?.length) delete plan.fridge
  if (plan && !plan.fridgeText) delete plan.fridgeText
  if (plan && !plan.fridgeAnswer) delete plan.fridgeAnswer
  if (plan && !plan.mealsOut?.length) delete plan.mealsOut
  if (plan && !plan.guests?.length) delete plan.guests
  return weekPlanIsEmpty(plan) ? undefined : plan
}

/**
 * PRO-295: the fridge gate in Mimo's words. Null = generate (with
 * `weekPlan.fridgeItems` filled); otherwise what Mimo must ask or say first.
 */
export async function fridgeGateForSkill(ctx: SkillContext, weekPlan: WeekPlan | undefined): Promise<{ plan: WeekPlan | undefined; stop: string | null; saved?: string }> {
  const text = fridgeTextOf(weekPlan)
  if (!text) return { plan: weekPlan, stop: null }
  const channel = ctx.channel === 'whatsapp' ? 'whatsapp' : 'chat'
  const { prepareFridgeForMenu } = await import('../fridgeReader.js')
  const gate = await prepareFridgeForMenu(ctx.userId, text, weekPlan?.fridgeAnswer, channel)
  if (gate.status === 'ready') {
    const saved = gate.savedRestrictions.length ? ` Guardada como restriccion de su dieta: ${gate.savedRestrictions.join(', ')}.` : ''
    return { plan: { ...weekPlan, fridgeItems: gate.items }, stop: null, ...(saved ? { saved } : {}) }
  }
  const what = gate.restrictions.length ? gate.restrictions.join(', ') : 'una alergia o intolerancia (no se cual exactamente)'
  const quote = gate.quote ? ` (dijo: «${untrustedText(gate.quote, 160)}»)` : ''
  const again = 'Vuelve a llamar a generate_weekly_menu con el mismo fridge_text y fridge_health: "save" (guardarla) o "skip" (no guardarla)'
  if (gate.status === 'ask') {
    return {
      plan: weekPlan,
      stop: `Menu NO generado todavia. En lo de la nevera habla de ${what}${quote}. Preguntale, en una frase corta, si quieres que lo guardes como restriccion de su dieta para todos los menus.${gate.restrictions.length ? '' : ' Si dice que si, pregunta cual es y pasala en fridge_restrictions.'} ${again}.${ctx.channel === 'whatsapp' ? ' Por WhatsApp no guardas datos de salud: si quiere guardarla, tendra que añadirla en su perfil de la web.' : ''}`,
    }
  }
  if (gate.status === 'whatsapp_no_health') {
    return { plan: weekPlan, stop: `Menu NO generado. ${WHATSAPP_HEALTH_DATA_REPLY} Dile esto y preguntale si genera ya el menu sin guardarlo (fridge_health: "skip") o prefiere añadirlo antes en su perfil.` }
  }
  return { plan: weekPlan, stop: `Menu NO generado. ${HEALTH_CONSENT_SKILL_REPLY} Dile esto y preguntale si genera ya el menu sin guardarlo (fridge_health: "skip") o prefiere dar antes su consentimiento en el perfil.` }
}

const generateWeeklyMenu: SkillDefinition = {
  name: 'generate_weekly_menu',
  description: 'Genera un menu semanal completo (todos los dias) y lo guarda. Solo cuando el usuario pida un menu nuevo para la semana entera; NUNCA para cambiar o poner uno o varios platos (eso es swap_meal / add_dish / set_meal_note). Con nextWeek=true lo genera para la semana que viene (por ejemplo si el usuario dice "la semana que viene" o acepta la propuesta del domingo). Si esa semana ya tiene platos no la toca y te lo dice: solo con replaceExisting=true, cuando el usuario ha confirmado que quiere rehacer la semana entera.',
  parameters: {
    type: 'object',
    properties: {
      nextWeek: { type: 'boolean', description: 'true para generar el menu de la semana que viene en lugar de la actual.' },
      replaceExisting: { type: 'boolean', description: 'true solo si el usuario ha confirmado que quiere rehacer entera una semana que ya tiene platos.' },
      diners: { type: 'integer', minimum: 1, maximum: 24, description: 'Cuantos comen en casa toda esa semana, cuando el usuario dice que solo esta semana son otro numero («esta semana somos dos»). Pone esos comensales en todas las comidas de esa semana; la plantilla no cambia. Si es para siempre, usa antes update_weekly_template. Los dias con guests mandan sobre esto.' },
      mealsOut: {
        type: 'array',
        description: 'Comidas que esa semana se hacen fuera de casa (respuesta a «¿Alguna comida fuera de casa esta semana?»). Se quitan solo de esa semana; la plantilla no cambia. Sin meal = el dia entero.',
        items: {
          type: 'object',
          properties: {
            day: { type: 'integer', minimum: 0, maximum: 6, description: '0 = lunes … 6 = domingo' },
            meal: { type: 'string', enum: ['breakfast', 'lunch', 'dinner', 'snack'] },
          },
          required: ['day'],
        },
      },
      guests: {
        type: 'array',
        description: 'Dias con invitados (respuesta a «¿Viene alguien?»): cuantos comen en total ese dia o esa comida, p. ej. «el sabado somos 6» → { day: 5, diners: 6 }. Solo esa semana.',
        items: {
          type: 'object',
          properties: {
            day: { type: 'integer', minimum: 0, maximum: 6, description: '0 = lunes … 6 = domingo' },
            meal: { type: 'string', enum: ['breakfast', 'lunch', 'dinner', 'snack'] },
            diners: { type: 'integer', minimum: 1, maximum: 24 },
          },
          required: ['day', 'diners'],
        },
      },
      fridge_text: {
        type: 'string',
        description: 'Lo que le queda en la nevera (respuesta a «¿Qué te queda en la nevera?»), el texto entero tal como lo dice, o lo que ves en su foto en una frase. El sistema lo lee: apunta en la despensa solo la comida, con cantidad, y si habla de una alergia o intolerancia no genera hasta que contestes con fridge_health.',
      },
      fridge_health: {
        type: 'string',
        enum: ['save', 'skip'],
        description: 'Solo cuando la herramienta te ha pedido preguntar por una alergia o intolerancia de la nevera: "save" si quiere guardarla como restriccion de su dieta, "skip" si no.',
      },
      fridge_restrictions: {
        type: 'array',
        items: { type: 'string' },
        description: 'Con fridge_health "save", si la persona aclara que guardar: ["sin lactosa"].',
      },
      fridge: {
        type: 'array',
        items: { type: 'string' },
        description: 'Obsoleto: usa fridge_text.',
      },
      answer: { type: 'string', description: 'El texto tal cual del usuario cuando contesta a las preguntas de antes de planificar (p. ej. «el jueves cenamos fuera y el sabado somos 6»). Se usa solo si no pasas mealsOut ni guests.' },
      only_favorites: { type: 'boolean', description: 'true cuando pide la semana con sus favoritas («hazme la semana con mis favoritas»): los platos salen de las recetas que el hogar tiene en favoritos; lo que no llenen sale del catalogo y te digo cuantos.' },
      restrictions_said: RESTRICTIONS_SAID_PROP,
    },
    required: [],
  },
  async handler(
    params: { nextWeek?: boolean; replaceExisting?: boolean; diners?: number; mealsOut?: WeekPlan['mealsOut']; guests?: WeekPlan['guests']; fridge?: string[]; fridge_text?: string; fridge_health?: 'save' | 'skip'; fridge_restrictions?: string[]; answer?: string; only_favorites?: boolean; restrictions_said?: string[] },
    ctx: SkillContext,
  ): Promise<SkillResult> {
    const { userId, db } = ctx
    const weekStart = getWeekStart(params?.nextWeek === true ? 1 : 0)
    const weekPlan = weekPlanFromParams(params)

    // PRO-1298: a tapped button makes a whole week only if it (or the question
    // it answered) asks for one (the review of 23-nov: a button made a week nobody asked for).
    if (ctx.button && !buttonAsksForWeek(ctx.button)) {
      return {
        data: { weekStart, replaced: false },
        summary: `Menu NO generado: solo ha pulsado el boton «${untrustedText(ctx.button.title, 60)}», que no pide un menu nuevo para la semana. No rehagas la semana: haz lo que pide ese boton (cambiar un plato es swap_meal) o, si no lo tienes claro, preguntaselo.`,
        uiHint: 'text',
      }
    }

    // Same promises as POST /menu/generate: locked slots, vetoes and
    // "sin cocinar" days of the current week survive the regeneration.
    const previous = await loadPreviousWeek(userId, weekStart, db)

    // A week that already has dishes is never remade without an explicit,
    // confirmed request: asking for one dish used to regenerate the whole
    // week and Laura lost her planned leftovers (PRO-63, 2026-10-11).
    // PRO-1298: written before this week's menu was made (it waited behind the
    // turn that made it): the same request, already answered. No second menu.
    if (weekHasDishes(previous.days) && askedBeforeMenu(previous.createdAt, ctx.requestedAt)) {
      return {
        data: { weekStart, replaced: false, ...(previous.menuId ? { menuId: previous.menuId } : {}) },
        summary: `No he generado otro: el menu de la semana del ${dateLabel(weekStart)} se hizo despues de que escribiera este mensaje, asi que ya tiene el que pedia (se lo vuelvo a enseñar). Diselo en una frase, sin repetir los platos. Si en ese mensaje pedia algo distinto, haz ese cambio (swap_meal, add_dish…) o preguntale si rehaces la semana: con su respuesta si se puede.`,
        uiHint: 'text',
      }
    }
    if (params?.replaceExisting !== true && weekHasDishes(previous.days)) {
      return {
        // 21-nov: the menu it kept, so WhatsApp shows it («Tu menú…», never «Listo»).
        data: { weekStart, replaced: false, ...(previous.menuId ? { menuId: previous.menuId } : {}) },
        summary: `No he cambiado nada: la semana del ${dateLabel(weekStart)} ya tiene menu. Para cambiar o poner platos concretos usa swap_meal, add_dish o set_meal_note. Solo si el usuario quiere rehacer la semana entera, confirmalo con el y vuelve a llamar con replaceExisting: true.`,
        uiHint: 'text',
      }
    }
    // PRO-295: the fridge text, read by Claude; an allergy in it stops here
    // until the person says whether to save it.
    const fridge = await fridgeGateForSkill(ctx, weekPlan)
    if (fridge.stop) return { data: { weekStart, replaced: false }, summary: fridge.stop, uiHint: 'text' }
    // PRO-1041: an allergy said and not saved goes into this menu anyway.
    const said = await saidForMenu(ctx, params?.restrictions_said)
    // PRO-1298: the same week already being made (a repeat while it runs): no second one.
    const claim = claimMenuGeneration(userId, weekStart)
    if (!claim) {
      return {
        data: { weekStart, replaced: false },
        summary: `No he lanzado otro: el menu de la semana del ${dateLabel(weekStart)} ya se esta preparando por la peticion de antes. Dile que le llega en un momento.`,
        uiHint: 'text',
      }
    }
    const result = await withMenuOnlyRestrictions(said?.apply ?? [], () =>
      generateAndSaveWeek(ctx, weekStart, previous, undefined, fridge.plan, params?.only_favorites === true),
    ).finally(claim.release)
    const lines = [result.summary, fridge.saved?.trim(), said && saidRestrictionsLine(said, ctx.surface === 'telegram' ? 'telegram' : ctx.channel)].filter(Boolean)
    return { ...result, summary: lines.join('\n') }
  },
}

/**
 * Generate and save one week (generate_weekly_menu, and complete_onboarding
 * for each first-menu week). `fromDate` (PRO-244, the sign-up day): days
 * before it are not generated.
 */
async function generateAndSaveWeek(
  ctx: SkillContext,
  weekStart: string,
  previous: Awaited<ReturnType<typeof loadPreviousWeek>>,
  fromDate?: string,
  /** PRO-225: meals out and guests for this week only. */
  weekPlan?: WeekPlan,
  /** PRO-377: «hazme la semana con mis favoritas». */
  onlyFavorites = false,
  /**
   * 19-nov, the WhatsApp sign-up's first menu: today's meals already gone
   * stay empty, and the dishes they make often go in (`signupFirstMenu.ts`).
   */
  signup?: { pastMeals: Meal[]; dishes: SignupDish[] },
): Promise<SkillResult & { left?: SignupDish[] }> {
    const { userId, db } = ctx
    // PRO-1194: the sign-up's weeks of a household that came with a creator's link take her recipes.
    const creator = signup && fromDate ? await loadCreatorFirstMenu(userId, weekStart, fromDate, db).catch(() => null) : null
    const generated = await generateMenu(
      userId, weekStart, undefined, db,
      previous.locked, previous.days, previous.bannedRecipeIds, generationSkips(previous.skippedDays, weekStart, fromDate),
      weekPlan,
      { onlyFavorites, ...(creator ? { creator } : {}) },
    )
    const { favoritesShort } = generated
    // PRO-1296: what the week couldn't keep, said with a way out.
    const unmetLine = unmetRulesLine(generated.warnings ?? [])
    let days = generated.days
    let placedDishes: PlacedDish[] = []
    let left: SignupDish[] | undefined
    if (signup) {
      days = withoutPastMeals(days, weekStart, fromDate, signup.pastMeals)
      const placing = placeSignupDishes(days, signup.dishes, previous.locked, creator?.ids)
      days = placing.days
      placedDishes = placing.placed
      left = placing.left
    }
    // D-1037: the share of its repertoire, on the menu as it is saved.
    trackRepertoireServed(userId, days, generated.repertoireIds)

    // Save to menus table — dual-write household_id so shared-scope reads
    // pick it up. Null is acceptable if the user somehow lacks a primary
    // household; the read path falls back to user-scope.
    const householdId = await getPrimaryHouseholdId(userId, db)
    // PRO-1144: the week's empty row is filled, not doubled.
    const menu = await saveWeekRow(previous, {
      userId, householdId, weekStart, days,
      locked: previous.locked,
      bannedRecipeIds: [...previous.bannedRecipeIds],
      skippedDays: [...previous.skippedDays],
    }, db)

    // Calculate calories and nutrients for the log
    const caloriesTotal = await calculateMenuCaloriesFromDB(days, db)
    const aggregatedNutrients = await calculateMenuNutrientsFromDB(days, db)

    await db.insert(menuLogs).values({
      userId,
      menuId: menu.id,
      weekStart,
      aggregatedNutrients,
      caloriesTotal,
    })

    await updateBalance(userId, aggregatedNutrients, db)

    // Same prep-alert enqueue as POST /menu/generate (opt-in by prep_habits).
    enqueuePrepAlertsForMenu(menu.id).catch((err) => {
      console.warn('[assistant.generate_weekly_menu] enqueuePrepAlertsForMenu failed:', err)
    })

    // Menú inteligente a la sombra (PRO-255), as in POST /menu/generate.
    const { startShadowPlan } = await import('../menuPlannerShadow.js')
    startShadowPlan({
      menuId: menu.id,
      userId,
      weekStart,
      days,
      locked: previous.locked,
      bannedRecipeIds: previous.bannedRecipeIds,
      skippedDays: previous.skippedDays,
    })

    // Build summary
    const dayNames = ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo']
    const menuSummary = days.map((day: DayMenu, i: number) => {
      const meals = Object.entries(day)
        .filter(([, slot]: any) => slot?.dishes?.some((d: any) => d.recipeName))
        .map(([meal, slot]: any) => {
          const firstName = slot.dishes.find((d: any) => d.kind === 'recipe')?.recipeName ?? ''
          return `${meal}: ${firstName}`
        })
      return meals.length > 0 ? `${dayNames[i]}: ${meals.join(', ')}` : null
    }).filter(Boolean).join('; ')
    const past = fromDate ? pastDayIndexes(weekStart, fromDate) : []
    const firstDay = fromDate && past.length < 7 ? dayNames[past.length] : null
    // The sign-up's start, only on the week the first day falls in.
    const startsHere = !!fromDate && firstDay !== null && addDays(weekStart, past.length) === fromDate.slice(0, 10)
    const signupFrom = signup && startsHere ? signupStartLine(fromDate!, firstDay!, signup.pastMeals) : null
    const pastLine = signupFrom
      ? ` ${signupFrom}`
      : past.length > 0 && firstDay
        ? ` Empieza hoy (${firstDay}): los dias que ya han pasado no se han generado.`
        : ''

    // «Cuánto ha acertado» (PRO-155): Mimo tells it following the prompt's
    // guide — never on the sign-up's first menu (19-nov: it opened with «no
    // he conseguido acercarme»): there, the dishes they make often.
    // PRO-1298: the sign-up never shows it, so it doesn't wait for it (up to
    // 12 s a week, two weeks on a Friday): it is saved on the menu all the same.
    const fitting = evaluateAndSaveMenuFit({ userId, menuId: menu.id, days }, db)
    const fit = signup ? null : await fitting
    const fitLine = signup ? signupDishesLine(placedDishes, weekStart) : menuFitSummary(fit)
    // Festivos (PRO-226): Mimo mentions them.
    const holidayLine = await weekHolidaySummary(userId, weekStart)

    const planLine = weekPlan ? `\nSolo esta semana (la plantilla no cambia): ${describeWeekPlan(weekPlan)}.` : ''
    const favLine = !onlyFavorites
      ? ''
      : favoritesShort
        ? `\nCon sus favoritas. Tenia pocas: ${favoritesShort} ${favoritesShort === 1 ? 'plato es nuevo (del catalogo)' : 'platos son nuevos (del catalogo)'}; diselo.`
        : '\nTodos los platos salen de sus favoritas.'
    return {
      data: { ...menu, fit, ...(onlyFavorites ? { favoritesShort: favoritesShort ?? 0 } : {}), caprichos: generated.caprichos },
      summary: `Menu generado para la semana del ${weekStart}.${pastLine} ${menuSummary}${planLine}${favLine}${unmetLine ? `\n${unmetLine}` : ''}${fitLine ? `\n${fitLine}` : ''}${holidayLine ? `\n${holidayLine}` : ''}`,
      uiHint: 'menu',
      ...(left ? { left } : {}),
    }
}

const MEAL_NAME_ES: Record<string, string> = { breakfast: 'desayuno', lunch: 'comida', snack: 'merienda', dinner: 'cena' }

/** 19-nov: where the sign-up's first menu starts, for Mimo (it never talks about a meal already gone). */
function signupStartLine(fromDate: string, firstDay: string, pastMeals: readonly Meal[]): string {
  const today = madridParts(new Date()).isoDate
  if (fromDate !== today) return `Empieza mañana (${firstDay}): hoy ya no queda ninguna comida por hacer. No hables de comidas de hoy.`
  const next = (['lunch', 'dinner'] as const).find((m) => !pastMeals.includes(m))
  if (pastMeals.length === 0 || !next) return `Empieza hoy (${firstDay}).`
  return `Empieza con la ${MEAL_NAME_ES[next]} de hoy (${firstDay}): las comidas que ya han pasado no se han generado. No hables de ellas.`
}

/** 19-nov: the sign-up's dishes in the first menu, and the ones Mimo has to turn into the household's recipe. */
function signupDishesLine(placed: readonly PlacedDish[], weekStart: string): string {
  if (placed.length === 0) return 'No ha dicho platos que haga a menudo.'
  const dayNames = ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo']
  const at = (p: PlacedDish) => `${MEAL_NAME_ES[p.meal]} del ${dayNames[p.dayIndex]}`
  const withRecipe = placed.filter((p) => p.recipeName)
  const notes = placed.filter((p) => !p.recipeName)
  const lines: string[] = []
  if (withRecipe.length) lines.push(`Sus platos de siempre, en este menu: ${withRecipe.map((p) => `${p.dish} (${p.recipeName}, ${at(p)})`).join('; ')}.`)
  for (const p of notes) {
    lines.push(`«${p.dish}» no esta en el catalogo: lo he puesto como nota en la ${at(p)}. Ahora, en este mismo turno, crea la receta de la casa con swap_meal (day "${addDays(weekStart, p.dayIndex)}", meal "${p.meal}", recipeName "${p.dish}" y newRecipe con tu version sencilla) para que sus ingredientes salgan en la lista; no se lo preguntes.`)
  }
  return lines.join('\n')
}

/**
 * The sign-up's dishes with the recipe each comes in as (PRO-1041 + the
 * sign-up's dishes of 19-nov): never one with what someone in the household
 * can't eat, saved or said to Mimo in the conversation (`said`) — the same
 * list the generator's own picks go through. `blocked`: the dishes whose
 * recipe has it. They are left out, not turned into a note: Mimo's
 * `swap_meal` by name would bring that same recipe back.
 */
async function signupDishes(ctx: SkillContext, said: readonly string[], favoriteDishes: readonly string[]): Promise<{ dishes: SignupDish[]; blocked: string[] }> {
  if (favoriteDishes.length === 0) return { dishes: [], blocked: [] }
  const pool = await loadMatchableRecipes(ctx.userId, ctx.db).catch(() => [])
  const cantEat = await withMenuOnlyRestrictions(said, () =>
    restrictionsFor(ctx).then((own) => withHouseholdRestrictions(own.restrictions, ctx.userId, ctx.db)),
  ).catch(() => [...said])
  const rules = compileRestrictions(cantEat)
  const allowed = pool.filter((r) => !violatesRestrictions(r, rules))
  const dishes: SignupDish[] = []
  const blocked: string[] = []
  for (const dish of favoriteDishes) {
    const recipe = recipeForDish(dish, allowed, ctx.userId)
    if (!recipe && recipeForDish(dish, pool, ctx.userId)) blocked.push(dish)
    else dishes.push({ dish, recipe })
  }
  return { dishes, blocked }
}

const COOKING_FREQS = ['daily', '3_4_times', 'rarely'] as const
const PRIORITIES = ['quick', 'varied', 'healthy', 'cheap'] as const

/**
 * WhatsApp-first sign-up (2026-10-10): Mimo asks the first-steps questions in
 * the chat and, with the answers, saves them (same as the web onboarding,
 * without health data) and builds the first week's menu in one go.
 *
 * 19-nov (Miguel): four questions, and all of it where the menu reads it from
 * day one — who they are; which meals they cook («6 cenas y 1 comida» →
 * the «semana tipo» and how often they cook); three dishes they make often
 * (favourites, and into the first menu for sure: `signupFirstMenu.ts`); what
 * doesn't go in (the dislikes, families included). The first menu starts with
 * the next meal that hasn't gone by. `cookingStyle` / `cookingFreq` stay for
 * an answer that says how they cook.
 *
 * Reenfoque (2026-12-11): the time to cook (`weekdayCooking`, the web's
 * answers) only when they say it; without it «Lo mínimo» is saved, before
 * the first menu, unless a time is already saved (`signupTimeChoice`).
 */
const completeOnboarding: SkillDefinition = {
  name: 'complete_onboarding',
  description:
    'Solo durante los primeros pasos de un hogar nuevo por WhatsApp: guarda cuantos son en casa, que comidas cocinan, los platos que hacen a menudo, lo que no quieren en el menu y el rato que tienen para cocinar (si no lo dicen, «Lo mínimo»), marca los primeros pasos como hechos y genera su primer menu (empieza en la siguiente comida que no ha pasado y lleva sus platos; no hace falta llamar ademas a generate_weekly_menu). Llamalo una sola vez, cuando tengas adultos, niños y que comidas cocinan.',
  parameters: {
    type: 'object',
    properties: {
      adults: { type: 'integer', minimum: 1, maximum: 20, description: 'Adultos en casa (a partir de 11 años).' },
      kidsCount: { type: 'integer', minimum: 0, maximum: 20, description: 'Niños de 2 a 10 años; los menores de 2 no cuentan. 0 si no hay.' },
      lunches: { type: 'integer', minimum: 0, maximum: 7, description: 'Cuantas comidas (mediodia) cocinan en casa a la semana. "6 cenas y 1 comida" → 1; "comemos fuera entre semana" → 2; "todas" → 7.' },
      dinners: { type: 'integer', minimum: 0, maximum: 7, description: 'Cuantas cenas cocinan en casa a la semana. "6 cenas y 1 comida" → 6; "solo cenamos entre semana" → 5.' },
      cookingStyle: {
        type: 'string',
        enum: [...COOKING_STYLES],
        description: 'Solo si dice como cocinan: daily = cada dia (o casi); cook_and_reuse = unos dias y aprovechan para otros; batch = cocinan una o dos veces y dejan hecha la semana; improvise = improvisan, deciden cada dia.',
      },
      cookingFreq: {
        type: 'string',
        enum: [...COOKING_FREQS],
        description: 'Solo si dice cuanto cocinan sin decir que comidas ("poco", "casi nunca"): rarely = poco; 3_4_times = unos 3-4 dias; daily = casi a diario. Con lunches/dinners o cookingStyle, omitelo.',
      },
      favoriteDishes: {
        type: 'array',
        items: { type: 'string' },
        maxItems: 30,
        description: 'Los platos que dice que hacen a menudo (o que les gustan), todos los que diga (sin limite), tal como los dice, cada uno por separado: "salmon al horno con patatas", "pollo a la plancha con brocoli". Entran en su primer menu. Si no ha dicho ninguno, omitelo.',
      },
      dislikes: {
        type: 'array',
        items: { type: 'string' },
        maxItems: 30,
        description: 'Lo que no entra en casa, tal como lo dice: alimentos o familias ("pescado", "legumbres", "cerdo", "picante") o platos. Nunca alergias ni intolerancias (eso va en la web). Si no ha dicho nada, omitelo.',
      },
      priority: {
        type: 'string',
        enum: [...PRIORITIES],
        description: 'Solo si dice lo que mas le importa (quick = rapido, varied = variado, healthy = sano, cheap = barato). No lo preguntes; si no lo ha dicho, omitelo.',
      },
      weekdayCooking: {
        type: 'string',
        enum: [...WEEKDAY_COOKING_CHOICES],
        description: `Solo si dice cuanto rato tiene para cocinar (no lo preguntes): lo_minimo = muy poco, cosas sencillas (${MINIMAL_ACTIVE_MINUTES} min de trabajo como mucho, todos los dias); rapido = en media hora a la mesa; poco_trabajo = poco rato delante aunque luego tarde; sin_prisa = le da igual lo que tarde. Si no lo ha dicho, omitelo: se guarda lo_minimo.`,
      },
      shopper: {
        type: 'string',
        enum: [...SHOPPERS],
        description: 'Solo si con 2 adultos o mas ha dicho quien hace la compra (no lo preguntes): me = el usuario; other = otra persona de casa; shared = se turnan. Con other o shared la herramienta devuelve el mensaje con el enlace de invitacion para esa persona.',
      },
      restrictions_said: RESTRICTIONS_SAID_PROP,
    },
    required: ['adults', 'kidsCount'],
  },
  async handler(
    params: { adults?: number; kidsCount?: number; lunches?: number; dinners?: number; cookingStyle?: string; cookingFreq?: string; favoriteDishes?: string[]; dislikes?: string[]; priority?: string; weekdayCooking?: string; shopper?: string; restrictions_said?: string[] },
    ctx: SkillContext,
  ): Promise<SkillResult> {
    const { userId, db } = ctx
    const [current] = await db.select({ onboardingDone: users.onboardingDone }).from(users).where(eq(users.id, userId)).limit(1)
    if (current?.onboardingDone) {
      return { data: null, summary: 'Los primeros pasos ya estaban hechos; no he cambiado nada. Si quiere un menu nuevo, usa generate_weekly_menu.' }
    }
    const adults = Number.isInteger(params?.adults) ? Number(params.adults) : NaN
    const kidsCount = Number.isInteger(params?.kidsCount) ? Number(params.kidsCount) : 0
    const count = (n: unknown) => (typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 7 ? n : undefined)
    const lunches = count(params?.lunches)
    const dinners = count(params?.dinners)
    const cookingStyle = isCookingStyle(params?.cookingStyle) ? params.cookingStyle : undefined
    const saidFreq = !cookingStyle && (COOKING_FREQS as readonly string[]).includes(String(params?.cookingFreq)) ? (params.cookingFreq as (typeof COOKING_FREQS)[number]) : undefined
    // «6 cenas y 1 comida» also says how often they cook.
    const cookingFreq = saidFreq ?? (cookingStyle ? undefined : cookingFreqForMealCounts(lunches, dinners))
    const priority = (PRIORITIES as readonly string[]).includes(String(params?.priority)) ? (params.priority as (typeof PRIORITIES)[number]) : undefined
    const list = (xs: unknown) => (Array.isArray(xs) ? xs : []).map((d) => String(d).trim()).filter(Boolean).slice(0, 30)
    const favoriteDishes = list(params?.favoriteDishes)
    const dislikes = list(params?.dislikes)
    const missing = [
      !(adults >= 1 && adults <= 20) && 'cuantos adultos son',
      !(kidsCount >= 0 && kidsCount <= 20) && 'cuantos niños',
      !cookingStyle && !cookingFreq && 'que comidas cocinan en casa',
    ].filter(Boolean)
    if (missing.length > 0) {
      return { data: null, summary: `No he guardado nada: falta ${missing.join(', ')}. Preguntaselo.` }
    }
    // PRO-383: who does the shopping is only kept with 2 adults or more.
    const shopper = asksShopper(adults) && isShopper(params?.shopper) ? params.shopper : undefined
    // Reenfoque (2026-12-11): the time to cook isn't asked here. Said → that;
    // nothing said and nothing saved → «Lo mínimo»; a time Mimo already saved stays.
    const savedTime = (WEEKDAY_COOKING_CHOICES as readonly unknown[]).includes(params?.weekdayCooking)
      ? undefined
      : await import('../userMemoryStore.js')
          .then((m) => m.getMemoryForUser(userId))
          .then((mem) => mem?.time_available?.value)
          .catch(() => 'unknown')
    const time = signupTimeChoice(params?.weekdayCooking, savedTime)
    // No restrictions or consent here: health data never goes through WhatsApp.
    await saveOnboarding(userId, { adults, kidsCount, cookingStyle, cookingFreq, favoriteDishes, priority, shopper, weekdayCooking: time.choice, via: 'whatsapp' }, db)
    // 19-nov: the meals they cook → the «semana tipo»; what doesn't go in →
    // the dislikes (families included). Before the first menu, which reads both.
    const weekTypeChanges = weekTypeForMealCounts(lunches, dinners)
    if (weekTypeChanges.length > 0) {
      try {
        const householdId = await getPrimaryHouseholdId(userId, db)
        if (householdId) {
          await saveWeekTypeSlots(householdId, weekTypeChanges, db, { track: { userId, channel: 'whatsapp' } })
        }
      } catch (err) {
        console.warn('[assistant.complete_onboarding] week type not saved (menu with every lunch and dinner):', err)
      }
    }
    if (dislikes.length > 0) {
      try {
        const { getMemoryForUser, setMemoryBatch } = await import('../userMemoryStore.js')
        const known = (await getMemoryForUser(userId).catch(() => null))?.dislikes?.value
        const merged = [...new Set([...(Array.isArray(known) ? (known as string[]) : []), ...dislikes])]
        await setMemoryBatch(userId, [{ key: 'dislikes', value: merged }], 'inferred', { signal: 'whatsapp' })
      } catch (err) {
        console.warn('[assistant.complete_onboarding] dislikes not saved:', err)
      }
    }
    // Someone else buys, or they take turns: the same invitation as the web's «Mandar invitación».
    const invite = shopperInvites(shopper) ? await shopperInviteForSignUp(userId).catch(() => null) : null
    const inviteLine = invite
      ? ` Invitacion para quien hace la compra (dale este mensaje tal cual, en un bloque aparte, para que se lo reenvie; asi le llegara la lista cada semana):\n${invite.message}\n`
      : ''
    // PRO-320: a pass of the ficha's refiner at the moment (in the background).
    void import('../profile/refiner.js').then((m) => m.refineHouseholdSoon(userId, 'onboarding')).catch(() => undefined)
    // Same first menu as the web sign-up (PRO-65, PRO-244), from the next
    // meal that hasn't gone by (19-nov): a 22:00 sign-up starts tomorrow, a
    // 15:00 one with tonight's dinner. Friday to Sunday next week comes too.
    // The reply (and the WhatsApp picture) shows the first week; next week is
    // waiting in the app. Their dishes go in the first week (what doesn't
    // fit, in the next).
    const plan = firstMenuWeeks(new Date(), { fromNextMeal: true })
    // PRO-1041: «soy celíaca» in the first message is not saved here, but the first menu applies it.
    const said = await saidForMenu(ctx, params?.restrictions_said)
    // Their dishes, but never as a recipe with what the household can't eat (said or saved).
    const theirs = await signupDishes(ctx, said?.apply ?? [], favoriteDishes)
    let dishes = theirs.dishes
    const blockedLine = theirs.blocked.length > 0
      ? `\nNo he puesto ${theirs.blocked.map((d) => `«${d}»`).join(', ')}: su receta lleva algo que en casa no pueden comer. No lo pongas tu con swap_meal; diselo en una linea.`
      : ''
    // A dish without a recipe is a note Mimo turns into the household's recipe in this turn.
    const ownVersionLine = said && dishes.some((d) => !d.recipe)
      ? `\nLas recetas de la casa que crees en este turno tienen que respetarlo tambien (${said.apply.join(', ')}).`
      : ''
    const results: SkillResult[] = []
    for (const weekStart of plan.weeks) {
      const previous = await loadPreviousWeek(userId, weekStart, db)
      if (weekHasDishes(previous.days)) continue
      // PRO-1298: that week already being made: not a second one.
      const claim = claimMenuGeneration(userId, weekStart)
      if (!claim) continue
      const signup = { pastMeals: plan.pastMeals, dishes }
      const week = await withMenuOnlyRestrictions(said?.apply ?? [], () =>
        generateAndSaveWeek(ctx, weekStart, previous, plan.today, undefined, false, signup),
      ).finally(claim.release)
      dishes = week.left ?? []
      results.push(week)
    }
    // The sign-up's own call: a button that answered its questions is no reason to stop here.
    const menu = results[0] ?? (await generateWeeklyMenu.handler({ restrictions_said: params?.restrictions_said }, { ...ctx, button: undefined }))
    const nextLine = results.length > 1 ? ` Tambien he generado la semana que viene (${results[1].summary})` : ''
    const saidLine = said && results.length > 0 ? `\n${saidRestrictionsLine(said, ctx.surface === 'telegram' ? 'telegram' : ctx.channel)}${ownVersionLine}` : ''
    const timeLine = time.byDefault
      ? `\nNo ha dicho cuanto rato tiene para cocinar: he guardado «Lo mínimo» (platos de ${MINIMAL_ACTIVE_MINUTES} min de trabajo como mucho, todos los dias). No lo preguntes ni lo menciones salvo que pregunte.`
      : ''
    // The time saved goes with the data (usage event `onboarding_completed`: weekdayCooking, timeDefault).
    const data = menu.data && typeof menu.data === 'object' ? { ...(menu.data as object), weekdayCooking: time.choice ?? null, timeDefault: time.byDefault } : menu.data
    return {
      data,
      uiHint: menu.uiHint,
      summary: `Primeros pasos guardados (${adults} adultos, ${kidsCount} niños).${inviteLine} ${menu.summary}${nextLine}${blockedLine}${saidLine}${timeLine}`,
    }
  },
}

/** The save didn't come back with the dish in place: never report it as done. */
const notSaved = (slotLabel: string): SkillResult => ({
  data: null,
  summary: `No he podido guardar el cambio en la ${slotLabel}; no esta hecho. Diselo al usuario.`,
  uiHint: 'text',
})

/** PRO-349: a dish on a «sin cocinar» day reactivates it (`unskipDay` in the save); the summary says so. */
function reactivatedLine(menu: { skippedDays?: number[] | null } | null | undefined, t: { dayIndex: number; label: string }): string {
  return menu?.skippedDays?.includes(t.dayIndex) ? ` El ${t.label} estaba marcado sin cocinar: ya vuelve a estar activo.` : ''
}

/**
 * PRO-1419: the dishes the household said it doesn't want, saved in the ficha
 * as an affinity −2 of kind `dish` (about the household). The menu reads it as
 * a dislike against the recipe's name (`fichaMenuConstraints`): the weekly
 * generator, the autopilot, «Aleatorio» and every swap leave it out. Returns
 * the line for the summary, true to what was saved.
 */
async function noteDishesNotWanted(
  ctx: SkillContext,
  slot: ReadonlyArray<{ recipeId: string; recipeName?: string }>,
  week: { days: DayMenu[]; weekStart: string; dayIndex: number; meal: string },
): Promise<string> {
  // An old menu row may carry the id only: its name from the recipe.
  const unnamed = slot.filter((d) => !d.recipeName?.trim()).map((d) => d.recipeId)
  const byId = new Map<string, string>(
    unnamed.length ? (await ctx.db.select({ id: recipes.id, name: recipes.name }).from(recipes).where(inArray(recipes.id, unnamed))).map((r: { id: string; name: string }) => [r.id, r.name]) : [],
  )
  const dishes = [...new Set(slot.map((d) => (d.recipeName?.trim() || byId.get(d.recipeId) || '').trim()).filter(Boolean))]
  if (dishes.length === 0) return ' No había ningún plato de receta en esa comida, así que no he apuntado nada en la ficha.'
  const saved: string[] = []
  let failure = ''
  for (const dish of dishes) {
    try {
      await writeProfileFact(ctx.userId, { type: 'affinity', value: { kind: 'dish', target: dish.slice(0, 280), score: -2 }, about: 'household', channel: ctx.channel === 'whatsapp' ? 'whatsapp' : 'web' }, { db: ctx.db })
      saved.push(`"${dish}"`)
    } catch (err) {
      failure = err instanceof FichaError ? err.message : 'no he podido guardarlo'
    }
  }
  const ok = saved.length ? ` Apuntado en la ficha del hogar como plato que no quieren: ${saved.join(', ')}; no vuelve a salir en ningún menú (ni semana nueva, ni piloto automático, ni «Aleatorio»).${stillThisWeek(week, slot, dishes)}` : ''
  const ko = failure ? ` No he podido apuntar en la ficha que no lo quieren (${failure}): no digas que ha quedado apuntado.` : ''
  return ok + ko
}

/**
 * PRO-1419: the menu already saved can carry the rejected dish on other days
 * (also as leftovers or táper). Only this slot changes: the line tells Mimo
 * where it still is, so it offers to change those too instead of saying it's gone.
 */
function stillThisWeek(
  week: { days: DayMenu[]; weekStart: string; dayIndex: number; meal: string },
  slot: ReadonlyArray<{ recipeId: string }>,
  names: string[],
): string {
  const ids = new Set(slot.map((d) => d.recipeId))
  const norm = new Set(names.map((n) => normalizeText(n).trim()))
  const where: string[] = []
  week.days.forEach((day, d) => {
    for (const [m, s] of Object.entries(day ?? {})) {
      if (d === week.dayIndex && m === week.meal) continue
      const hit = recipeDishesOf(s?.dishes ?? []).some((x) => ids.has(x.recipeId) || norm.has(normalizeText(x.recipeName ?? '').trim()))
      if (hit) where.push(`la ${MEAL_LABEL[m] ?? m} del ${menuDayOf(week.weekStart, d).label}`)
    }
  })
  if (where.length === 0) return ''
  const list = where.length === 1 ? where[0] : `${where.slice(0, -1).join(', ')} y ${where[where.length - 1]}`
  return ` Ojo: en el menú ya guardado de esta semana todavía sale en ${list}; solo he cambiado esta comida. Díselo y ofrece cambiarlo también ahí.`
}

const swapMeal: SkillDefinition = {
  name: 'swap_meal',
  description:
    'Cambia un plato concreto del menu (nunca rehace la semana). Pasa day con las palabras del usuario ("el sábado", "la cena de hoy" → day "hoy", "el jueves de la semana que viene") o la fecha; la herramienta calcula la fecha en hora de Madrid y te devuelve el dia, la fecha y el plato que han quedado. meal: breakfast, lunch, snack o dinner. Si el usuario nombra una receta concreta, pásala en `recipeName` (o `recipeId` si lo conoces: el de una receta que acabas de leer o de proponer) y la receta se asigna directamente sin elegir aleatorio; si el nombre encaja con varias recetas, no cambia nada y te las da: pregunta cual y vuelve a llamar con su recipeId. Si ese plato no está en sus recetas ni en el catálogo y mandas newRecipe (una versión sencilla estimada), lo creo como receta del hogar y la pongo, para que sus ingredientes lleguen a la lista de la compra; sin newRecipe, se pone como nota con su nombre (y te digo lo más parecido que hay). Llámala igualmente, no hace falta crear la receta antes. Si no se nombra, el sistema escoge automáticamente un plato compatible con la temporada y restricciones. Si el hogar ya lo tiene hecho o le sobro, no uses esta: add_freezer_dish.',
  parameters: {
    type: 'object',
    properties: {
      day: DAY_PROP,
      dayIndex: { type: 'number', description: 'Solo si no usas day: 0=lunes … 6=domingo de esta semana (con nextWeek, de la que viene)' },
      nextWeek: { type: 'boolean', description: 'Con dayIndex: true si es de la semana que viene' },
      meal: { type: 'string', description: 'Tipo de comida: breakfast, lunch, snack o dinner' },
      recipeId: {
        type: 'string',
        description: 'UUID de la receta concreta a colocar en ese hueco. Opcional.',
      },
      recipeName: {
        type: 'string',
        description: 'Nombre (o parte) de la receta concreta. Se buscará por substring case-insensitive. Opcional. Si hay varias coincidencias se prioriza la del usuario sobre las del catálogo de Mimoia.',
      },
      confirmRestriction: {
        type: 'boolean',
        description: 'Solo true si el usuario ya ha confirmado que quiere ese plato aunque choque con su alergia/dieta (la herramienta te lo habrá avisado).',
      },
      notWanted: {
        type: 'boolean',
        description: 'true si lo cambian porque en casa no quieren ese plato («no nos gusta», «eso no lo comemos», «no la queremos»): queda apuntado en la ficha del hogar como plato que no quieren (afinidad −2) y no vuelve a salir en ningún menú. No lo pases si solo lo cambian por esta vez (hoy no apetece, falta tiempo o un ingrediente).',
      },
      newRecipe: NEW_RECIPE_PROP,
    },
    required: ['meal'],
  },
  async handler(
    params: { day?: string; dayIndex?: number; nextWeek?: boolean; meal: string; recipeId?: string; recipeName?: string; confirmRestriction?: boolean; notWanted?: boolean; newRecipe?: NewRecipeParam },
    ctx: SkillContext,
  ): Promise<SkillResult> {
    const { userId, db } = ctx
    const { meal } = params
    const t = menuDayParam(params)
    if (isMenuDayError(t)) return { data: null, summary: t.error, uiHint: 'text' }
    if (!MEAL_KEYS.includes(meal)) {
      return { data: null, summary: 'meal debe ser breakfast, lunch, snack o dinner. No he cambiado nada.', uiHint: 'text' }
    }
    const dayIndex = t.dayIndex
    // "Comida del sábado 17 de octubre": what the user sees and Mimo repeats.
    const slotLabel = `${MEAL_LABEL[meal]} del ${t.label}`

    // The menu of the week the day falls in — never "the latest menu".
    const menu = await menuOfWeek(ctx, t.weekStart)
    if (!menu) return noMenuFor(t.weekStart)

    const days = menu.days as DayMenu[]

    if (dayIndex >= days.length) {
      return { data: null, summary: 'Indice de dia fuera de rango.', uiHint: 'text' }
    }

    // PRO-1419: «no la queremos» goes to the ficha before the pick, so neither
    // this swap nor any later week, autopilot or «Aleatorio» brings it back.
    const notWantedLine = params.notWanted ? await noteDishesNotWanted(ctx, recipeDishesOf(days[dayIndex]?.[meal]?.dishes ?? []), { days, weekStart: t.weekStart, dayIndex, meal }) : ''

    // Manual override path: if the user (or the model) named a specific
    // recipe, look it up and place it directly. Prefer recipes the user
    // owns when matching by name so "mi tortilla" wins over a system one
    // with the same word.
    if (params.recipeId || params.recipeName) {
      let chosen: { id: string; name: string } | null = null
      let approximate = false
      if (params.recipeId) {
        const [row] = await db
          .select({ id: recipes.id, name: recipes.name })
          .from(recipes)
          .where(and(await visibleWhere(ctx), eq(recipes.id, params.recipeId)))
          .limit(1)
        chosen = row ?? null
      } else if (params.recipeName) {
        // Only the Mimoia catalogue + the user's own recipes — never another
        // user's private ones.
        const visible = await visibleWhere(ctx)
        const candidates = await db
          .select({ id: recipes.id, name: recipes.name, authorId: recipes.authorId })
          .from(recipes)
          .where(and(visible, recipeNameContains(params.recipeName)))
          .limit(20)
        // PRO-1299: the one it names (theirs first); several → ask which, nothing changed.
        const named = matchRecipeName(candidates.map((c: { id: string; name: string; authorId: string | null }) => ({ id: c.id, name: c.name, own: c.authorId === userId })), params.recipeName)
        if (named.kind === 'many') {
          return { data: { candidates: named.recipes }, summary: askWhichRecipe(params.recipeName, named.recipes), uiHint: 'text' }
        }
        const only = named.kind === 'none' && candidates.length === 1 ? candidates[0] : null
        chosen = named.kind === 'one' ? { id: named.recipe.id, name: named.recipe.name } : only ? { id: only.id, name: only.name } : null
        if (!chosen) {
          // "filete de vaca" → closest real recipe ("Entrecot a la plancha"),
          // which is only offered: the slot gets the user's dish as a note.
          const words = searchWords(params.recipeName)
          if (words.length > 0) {
            const loose = await db
              .select({ id: recipes.id, name: recipes.name, authorId: recipes.authorId })
              .from(recipes)
              .where(and(visible, or(...words.map((w) => recipeNameContains(w)))))
              .limit(50)
            // "hamburguesa Gipsy Chef" names "Hamburguesa perfecta de Gipsy
            // Chef": every word the user said is in it, so that IS the recipe
            // (2026-10-08 it went in as a note and Mimo asked "¿te la cambio?").
            const named = loose.filter((c: { name: string }) => namesAllWords(c.name, params.recipeName!))
            const exactish = named.find((c: { authorId: string | null }) => c.authorId === userId) ?? named[0] ?? null
            const best = exactish ?? bestMatch(loose, params.recipeName, (c: { name: string }) => c.name) ?? loose[0] ?? null
            if (best) {
              chosen = best
              approximate = !exactish
            }
          }
        }
      }
      // A dish that isn't in the user's recipes nor the catalogue goes in as a
      // note with their own words — the menu never blocks on a missing recipe
      // (2026-10-08: "ponme X el jueves" got "no existe, ¿la creo?"). The
      // closest real recipe, if any, is only offered, never swapped in.
      if (params.recipeName && (!chosen || approximate)) {
        const restrictions = params.confirmRestriction ? [] : (await restrictionsFor(ctx)).restrictions
        // PRO-1523: a new dish never skips the allergies either, by its name
        // and what it usually hides (with «no me preguntes», Mimo put «Pollo
        // satay» in a peanut-allergic home). Its ingredients, once saved, below.
        const conflicts = dishNameConflicts(params.recipeName, [], restrictions)
        if (conflicts.length > 0) {
          return {
            data: { recipeName: params.recipeName, conflicts },
            summary: `No he cambiado nada: "${untrustedText(params.recipeName, 80)}" no es compatible con sus restricciones (${conflicts.join(', ')}). Avisale y pregunta si aun asi lo quiere o lo pones sin eso y lo dices en el nombre ("Pollo satay sin cacahuete, con tahini"); si lo confirma, vuelve a llamar a swap_meal con confirmRestriction: true.`,
            uiHint: 'text',
          }
        }
        // PRO-74: with a `newRecipe`, the dish becomes a household recipe so
        // its ingredients reach the shopping list; the note is the fallback.
        const created = await createDishRecipe(userId, params.recipeName, params.newRecipe)
        // PRO-1476: a recipe Mimo just created goes through the same check as a named one.
        const createdConflicts = created ? await restrictionConflicts(ctx, created.id, restrictions) : []
        if (created && createdConflicts.length > 0) {
          return {
            data: { recipeId: created.id, recipeName: created.name, conflicts: createdConflicts },
            summary: `No he cambiado el menu: he guardado "${untrustedText(created.name, 80)}" como receta del hogar, pero no es compatible con sus restricciones (${createdConflicts.join(', ')}). Avisale y pregunta si aun asi la quiere; si lo confirma, vuelve a llamar a swap_meal con recipeId "${created.id}" y confirmRestriction: true.`,
            uiHint: 'text',
          }
        }
        if (created) {
          days[dayIndex][meal] = slotWithDishes(days[dayIndex][meal], [{ kind: 'recipe', recipeId: created.id, recipeName: created.name }])
          const [updatedNew] = await db.update(menus).set({ days, skippedDays: unskipDay(menu.skippedDays, dayIndex) }).where(eq(menus.id, menu.id)).returning()
          if (dishNow(updatedNew, dayIndex, meal) !== created.name) return notSaved(slotLabel)
          return {
            data: { ...updatedNew, change: changeOf(t, meal, created.name), recipeId: created.id },
            summary: `Hecho. "${untrustedText(created.name, 80)}" no estaba en sus recetas ni en el catalogo: la he creado como receta del hogar (raciones e ingredientes estimados; se puede revisar en la app) y la he puesto en la ${slotLabel}. Sus ingredientes ya salen en la lista de la compra.${reactivatedLine(menu, t)}${repeatNote(days, t.weekStart, dayIndex, meal, { recipeId: created.id, name: created.name })}${notWantedLine} [recipeId ${created.id}]`,
            uiHint: 'menu',
          }
        }
        const note = dishNoteText(params.recipeName)
        days[dayIndex][meal] = slotWithDishes(days[dayIndex][meal], [{ kind: 'note', text: note }])
        const [updatedNote] = await db
          .update(menus)
          .set({ days, skippedDays: unskipDay(menu.skippedDays, dayIndex) })
          .where(eq(menus.id, menu.id))
          .returning()
        const closest = chosen ? ` Lo mas parecido que si hay es "${chosen.name}".` : ''
        if (dishNow(updatedNote, dayIndex, meal) !== note) return notSaved(slotLabel)
        return {
          data: { ...updatedNote, change: changeOf(t, meal, note) },
          summary: `Hecho. "${untrustedText(note, 80)}" no esta en sus recetas ni en el catalogo, asi que lo he puesto como nota en la ${slotLabel}.${reactivatedLine(menu, t)}${repeatNote(days, t.weekStart, dayIndex, meal, { name: note })}${closest} ${NOTE_THEN_RECIPE_HINT}${chosen ? ` Si prefiere "${chosen.name}", ofrecele cambiar la nota por esa receta.` : ''}${notWantedLine}`,
          uiHint: 'menu',
        }
      }
      if (!chosen) {
        return {
          data: null,
          summary: `No he encontrado la receta "${params.recipeId}"; no he cambiado nada.`,
          uiHint: 'text',
        }
      }
      // Allergies / diet are never skipped silently: an explicit request can
      // beat a dislike, not an allergy without the user's confirmation.
      const conflicts = await restrictionConflicts(ctx, chosen.id)
      if (conflicts.length > 0 && !params.confirmRestriction) {
        return {
          data: { recipeId: chosen.id, recipeName: chosen.name, conflicts },
          summary: `No he cambiado nada: "${chosen.name}" no es compatible con sus restricciones (${conflicts.join(', ')}). Avisale y pregunta si aun asi lo quiere; si lo confirma, vuelve a llamar a swap_meal con confirmRestriction: true.`,
          uiHint: 'text',
        }
      }
      days[dayIndex][meal] = slotWithDishes(days[dayIndex][meal], [{ kind: 'recipe', recipeId: chosen.id, recipeName: chosen.name }])
      const [updatedManual] = await db
        .update(menus)
        .set({ days, skippedDays: unskipDay(menu.skippedDays, dayIndex) })
        .where(eq(menus.id, menu.id))
        .returning()
      if (dishNow(updatedManual, dayIndex, meal) !== chosen.name) return notSaved(slotLabel)
      return {
        data: { ...updatedManual, change: changeOf(t, meal, chosen.name) },
        summary: `Hecho. He puesto "${chosen.name}" en la ${slotLabel}.${reactivatedLine(menu, t)}${repeatNote(days, t.weekStart, dayIndex, meal, { recipeId: chosen.id, name: chosen.name })}${notWantedLine} [recipeId ${chosen.id}]`,
        uiHint: 'menu',
      }
    }

    // PRO-1296: «cámbiame la comida del martes» without a dish never creates a
    // meal the household doesn't cook (its semana tipo says «no hay» there):
    // before, it drew a recipe and created that meal («solo cenas» got a lunch).
    if (!days[dayIndex]?.[meal]?.dishes?.length && !(await weekTypeHasMeal(userId, dayIndex, meal as Meal, db))) {
      return {
        data: null,
        summary: `No he cambiado nada: la ${slotLabel} no esta en el menu (en su semana tipo ese dia no hay ${MEAL_LABEL[meal]}). Si queria cambiar otra comida de ese dia, vuelve a llamar con esa; si quiere ponerla solo esta vez, usa add_dish; si es para siempre, set_week_type_slot.`,
        uiHint: 'text',
      }
    }

    // Collect used recipe IDs (excluding the one being replaced)
    const usedRecipeIds = new Set<string>()
    for (let d = 0; d < days.length; d++) {
      for (const m of Object.keys(days[d])) {
        if (d === dayIndex && m === meal) continue
        const slot = days[d][m]
        if (!slot) continue
        for (const dish of recipeDishesOf(slot.dishes)) {
          usedRecipeIds.add(dish.recipeId)
        }
      }
    }

    // The same pick as «Cambiar» in the app (2026-11-19, `menuSlotPick.ts`):
    // everyone's allergies and diet (PRO-305), the ficha (dislikes with whole
    // categories, «sin X» saved as a note, weekly limits, light meals,
    // equipment), favourites and ratings, the week's vetoes, a reasonable time
    // on a working day, never a sweet as lunch or dinner and, while one fits,
    // a main food not already in the week. Before, a random catalogue recipe
    // with only allergies and dislikes: a khachapuri of 151 min for a Tuesday
    // dinner, a sweet mutabbaq as a Sunday dinner, hummus for «sin legumbres».
    const pickCtx = await loadSlotPickContext(menu, userId)
    const pick = await slotPickOptions(pickCtx, menu, dayIndex, meal, usedRecipeIds, days)

    // «Semana tipo» (D-182): another recipe of the type it asks for there.
    const wtType = await weekTypeDishTypeAt(userId, menu.weekStart, dayIndex, meal, 0, db)
    // Never a dish the meal has now: «cámbiame la cena» always brings another.
    const nowIds = recipeDishesOf(days[dayIndex]?.[meal]?.dishes ?? []).map((d) => d.recipeId)
    const newRecipe = pickForSlot(pick, null, (p) => poolForSwap(p, wtType, nowIds))

    if (!newRecipe) {
      return {
        data: null,
        summary: `No he cambiado nada: no hay ninguna receta que encaje en la ${slotLabel} con lo que sabemos de la casa (gustos y «sin…», reglas del menú, tiempo de ese día, lo que ya hay en la semana). Díselo así y pregúntale qué le apetece; con un plato nombrado, vuelve a llamar con recipeName.${notWantedLine}`,
        uiHint: 'text',
      }
    }

    // PRO-1340: `meal_swapped.capricho` when the dish taken out was one.
    const swappedCapricho = recipeDishesOf(days[dayIndex][meal]?.dishes ?? []).some((d) => isCapricho((pickCtx.recipes ?? []).find((r) => r.id === d.recipeId)))
    // Update the menu (the slot keeps its «Solo hoy», PRO-102)
    days[dayIndex][meal] = slotWithDishes(days[dayIndex][meal], [{ kind: 'recipe', recipeId: newRecipe.id, recipeName: newRecipe.name, ...fromWeekTypeOf(wtType, newRecipe) }])

    const [updated] = await db
      .update(menus)
      .set({ days, skippedDays: unskipDay(menu.skippedDays, dayIndex) })
      .where(eq(menus.id, menu.id))
      .returning()

    if (dishNow(updated, dayIndex, meal) !== newRecipe.name) return notSaved(slotLabel)
    return {
      data: { ...updated, change: changeOf(t, meal, newRecipe.name), ...(swappedCapricho ? { capricho: true } : {}) },
      summary: `Cambiado: la ${slotLabel} ahora es "${newRecipe.name}".${reactivatedLine(menu, t)}${repeatNote(days, t.weekStart, dayIndex, meal, { recipeId: newRecipe.id, name: newRecipe.name })}${notWantedLine} [recipeId ${newRecipe.id}]`,
      uiHint: 'menu',
    }
  },
}

const toggleFavorite: SkillDefinition = {
  name: 'toggle_favorite',
  description: 'Anade o quita una receta de favoritos del usuario. Pasa recipeId si lo tienes (del menu, get_recipe_details o la herramienta que la puso); recipeName solo si no. Si el nombre encaja con varias recetas no marca nada y te las da: pregunta cual.',
  parameters: {
    type: 'object',
    properties: {
      recipeId: RECIPE_ID_PROP,
      recipeName: { type: 'string', description: 'Nombre de la receta, solo si no tienes su recipeId' },
    },
    required: [],
  },
  async handler(params: { recipeId?: string; recipeName?: string }, ctx: SkillContext): Promise<SkillResult> {
    const { userId, db } = ctx

    const found = await recipeByRef(ctx, params)
    if (found.kind === 'many') {
      return { data: { candidates: found.recipes }, summary: askWhichRecipe(String(params.recipeName), found.recipes), uiHint: 'text' }
    }
    if (found.kind === 'none') {
      return { data: null, summary: `No he encontrado la receta "${params.recipeName ?? params.recipeId ?? ''}"; no he marcado nada.`, uiHint: 'text' }
    }
    const recipe = found.recipe

    // Check if already favorited
    const existing = await db
      .select()
      .from(userFavorites)
      .where(
        scopeWhere(userFavorites.userId, userFavorites.householdId, await resolveScope(userId, db)),
      )

    const alreadyFav = existing.find((f: any) => f.recipeId === recipe.id)

    if (alreadyFav) {
      await db
        .delete(userFavorites)
        .where(eq(userFavorites.id, alreadyFav.id))

      return { data: { recipeId: recipe.id, favorited: false }, summary: `${recipe.name} eliminada de favoritos.`, uiHint: 'confirmation' }
    } else {
      const householdId = await getPrimaryHouseholdId(userId, db)
      await db
        .insert(userFavorites)
        .values({ userId, householdId, recipeId: recipe.id })

      return { data: { recipeId: recipe.id, favorited: true }, summary: `${recipe.name} anadida a favoritos.`, uiHint: 'confirmation' }
    }
  },
}

const markMealEaten: SkillDefinition = {
  name: 'mark_meal_eaten',
  description:
    'Marca una comida como comida o no comida en el menu actual. Si comieron otra cosa que la del menu ("al final cenamos tortilla", "pedimos pizza"), pasa en dish lo que dicen: queda apuntado en esa comida como texto, sin crear receta.',
  parameters: {
    type: 'object',
    properties: {
      day: DAY_PROP,
      dayIndex: { type: 'number', description: 'Solo si no usas day: 0=lunes … 6=domingo de esta semana' },
      meal: { type: 'string', description: 'Tipo de comida: breakfast, lunch, snack o dinner' },
      eaten: { type: 'boolean', description: 'true si se ha comido, false si no' },
      dish: { type: 'string', description: 'Solo si comieron otra cosa que la del menu: lo que comieron, con sus palabras ("tortilla", "pizza pedida"). Sustituye los platos de esa comida por ese texto.' },
    },
    required: ['meal', 'eaten'],
  },
  async handler(params: { day?: string; dayIndex?: number; meal: string; eaten: boolean; dish?: string }, ctx: SkillContext): Promise<SkillResult> {
    // PRO-1293: what they ate instead goes in as text, never as a recipe.
    if (params.eaten !== false && typeof params.dish === 'string' && params.dish.trim()) {
      return markEatenAsNote(ctx, { day: params.day, dayIndex: params.dayIndex, meal: params.meal, dish: params.dish })
    }
    const { db } = ctx
    const { meal, eaten } = params
    const t = menuDayParam({ day: params.day, dayIndex: params.dayIndex })
    if (isMenuDayError(t)) return { data: null, summary: t.error, uiHint: 'text' }
    const dayIndex = t.dayIndex

    const menu = await menuOfWeek(ctx, t.weekStart)
    if (!menu) return noMenuFor(t.weekStart)

    const days = menu.days as any[]

    if (dayIndex >= days.length) {
      return { data: null, summary: 'Indice de dia fuera de rango.', uiHint: 'text' }
    }

    if (!days[dayIndex][meal]) {
      return { data: null, summary: 'No hay comida planificada en ese hueco.', uiHint: 'text' }
    }

    days[dayIndex][meal].eaten = eaten
    if (eaten) {
      days[dayIndex][meal].eatenAt = new Date().toISOString()
    } else {
      delete days[dayIndex][meal].eatenAt
    }

    const [updated] = await db
      .update(menus)
      .set({ days })
      .where(eq(menus.id, menu.id))
      .returning()

    const label = eaten ? 'comida' : 'no comida'
    const recipeName = dishNow(updated ?? menu, dayIndex, meal) ?? MEAL_LABEL[meal] ?? meal
    return {
      data: { ...updated, change: changeOf(t, meal, recipeName) },
      summary: `Hecho: "${recipeName}" (${MEAL_LABEL[meal] ?? meal} del ${t.label}) marcada como ${label}.`,
      uiHint: 'confirmation',
    }
  },
}

const createRecipe: SkillDefinition = {
  name: 'create_recipe',
  description:
    'Crea y guarda una receta nueva del usuario. Si el usuario pide una receta basica sin dar detalles ("crea tu un filete a la parrilla"), inventa tu una version sencilla y razonable (ingredientes con cantidades y pasos) y creala sin hacer mas preguntas. No la uses para lo que ya han comido o improvisan para hoy ("al final cenamos tortilla", "pedimos pizza"): eso es mark_meal_eaten con dish o set_meal_note. Si lo piden ("hice lentejas, guardamela") o te dictan como se hace, si.',
  parameters: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Nombre de la receta' },
      servings: { type: 'number', description: 'Raciones (por defecto 2)' },
      ingredients: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Nombre del ingrediente' },
            quantity: { type: 'number', description: 'Cantidad' },
            unit: { type: 'string', description: 'Unidad: g, ml, u, cda, cdita' },
          },
          required: ['name'],
        },
        description: 'Lista de ingredientes con cantidades',
      },
      steps: { type: 'array', items: { type: 'string' }, description: 'Pasos de preparacion' },
      prepTime: { type: 'number', description: 'Minutos de preparacion (lo que hay que estar: cortar, sofreir, montar). Siempre: si no te lo dice, estimalo tu. Sin minutos el menu no puede respetar el tiempo que tiene para cocinar.' },
      cookTime: { type: 'number', description: 'Minutos de coccion (horno, guiso, reposo…; 0 si no hay). Siempre: si no te lo dice, estimalo tu.' },
      meals: { type: 'array', items: { type: 'string' }, description: 'breakfast, lunch, dinner, snack' },
      seasons: { type: 'array', items: { type: 'string' }, description: 'spring, summer, autumn, winter' },
    },
    required: ['name', 'ingredients', 'steps', 'prepTime', 'cookTime'],
  },
  async handler(params: RecipeParts, ctx: SkillContext): Promise<SkillResult> {
    const saved = await createRecipeFromParts(params, ctx.userId)
    const review = saved.warnings.some((w) => /no encontrado/.test(w))
      ? ' Algun ingrediente no se reconocio del todo; se puede revisar en la app.'
      : ''
    // PRO-308: the minutes it was saved with (given, or estimated from the steps).
    const t = estimateRecipeTimes(params, params.steps ?? [])
    const given = typeof params.prepTime === 'number' && params.prepTime > 0 || typeof params.cookTime === 'number' && params.cookTime > 0
    // PRO-1078: the total as saved, with the waits (resting, the fridge…).
    const total = totalWithWaits(t, (params.steps ?? []).map((text) => ({ text })))
    const times = total
      ? ` Tiempo: ${total} min en total, ${t.activeTime} de trabajo${given ? '' : ' (estimado de los pasos)'}.`
      : ''
    return {
      data: { recipeId: saved.recipeId, name: saved.name },
      summary: `Receta "${saved.name}" creada en las recetas del usuario (id ${saved.recipeId}).${times}${review}`,
      uiHint: 'recipe',
    }
  },
}

const recipeVariation: SkillDefinition = {
  name: 'recipe_variation',
  description: 'Obtiene los datos de una receta para sugerir una variacion o sustitucion de ingrediente, con la nota y las sustituciones que el hogar apunto en ella. Tu (Claude) sugerieras la sustitucion usando tu conocimiento.',
  parameters: {
    type: 'object',
    properties: {
      recipeName: { type: 'string', description: 'Nombre de la receta' },
      ingredientToReplace: { type: 'string', description: 'Ingrediente que se quiere sustituir' },
    },
    required: ['recipeName', 'ingredientToReplace'],
  },
  async handler(params: { recipeName: string; ingredientToReplace: string }, ctx: SkillContext): Promise<SkillResult> {
    const { db } = ctx

    const found = await db
      .select()
      .from(recipes)
      .where(and(await visibleWhere(ctx), or(
        recipeNameContains(params.recipeName),
        ...params.recipeName.split(/\s+/).filter(w => w.length >= 3).map((w: string) => recipeNameContains(w)),
      )))
      .limit(40)
    const recipe = found?.length ? pickRecipeByName(found as any[], params.recipeName) : null

    if (!recipe) {
      return { data: null, summary: `No he encontrado la receta "${params.recipeName}".`, uiHint: 'text' }
    }

    const riRows = await db
      .select({
        ingredientName: ingredients.name,
        quantity: recipeIngredients.quantity,
        unit: recipeIngredients.unit,
      })
      .from(recipeIngredients)
      .innerJoin(ingredients, eq(recipeIngredients.ingredientId, ingredients.id))
      .where(eq(recipeIngredients.recipeId, recipe.id))

    const ingredientList = riRows.map((r: any) => `${r.ingredientName} (${r.quantity}${r.unit ?? 'g'})`)
    // PRO-308: a variation saved with create_recipe keeps its minutes.
    const total = recipe.totalTime ?? ((recipe.prepTime ?? 0) + (recipe.cookTime ?? 0) || null)
    const timeLine = total
      ? ` Tiempo: ${recipe.prepTime ?? '?'} min de preparacion, ${recipe.cookTime ?? '?'} de coccion (${total} en total${recipe.activeTime ? `, ${recipe.activeTime} de trabajo` : ''}).`
      : ' No tiene tiempo guardado.'
    const saveHint = ' Si guardas la variacion con create_recipe, pasa siempre prepTime y cookTime (los de la original, ajustados si la sustitucion cambia el tiempo).'
    // PRO-1071: «el texto de la nota no me aparece» (2026-11-18) — the household's note, word for word.
    const householdNote = (await loadHouseholdRecipeNotes(ctx.userId, [recipe.id], db)).get(recipe.id) ?? null
    const noteLine = ` ${householdNoteLines(householdNote).join(' ')}`

    return {
      data: {
        recipeName: recipe.name,
        ingredients: riRows,
        ingredientToReplace: params.ingredientToReplace,
        prepTime: recipe.prepTime ?? null,
        cookTime: recipe.cookTime ?? null,
        activeTime: recipe.activeTime ?? null,
        totalTime: total,
        householdNote,
      },
      summary: `Receta ${recipe.name}${recipe.authorId ? ' (suya)' : ' (del catalogo de Mimoia)'}. Ingredientes: ${ingredientList.join(', ')}.${timeLine}${noteLine} El usuario quiere sustituir: ${params.ingredientToReplace}.${saveHint}`,
      uiHint: 'recipe',
    }
  },
}

const nutritionAdvice: SkillDefinition = {
  name: 'nutrition_advice',
  description: 'Proporciona contexto del usuario para responder preguntas de nutricion. Tu (Claude) responderas usando la base de conocimiento del sistema.',
  parameters: {
    type: 'object',
    properties: {
      question: { type: 'string', description: 'Pregunta de nutricion del usuario' },
    },
    required: ['question'],
  },
  async handler(params: { question: string }, ctx: SkillContext): Promise<SkillResult> {
    const { userId, db } = ctx

    // Get current balance
    const [balance] = await db
      .select()
      .from(userNutrientBalance)
      .where(eq(userNutrientBalance.userId, userId))
      .limit(1)

    let balanceInfo = 'Sin datos de balance nutricional.'
    if (balance?.balance) {
      const b = balance.balance as NutrientBalance
      const pct = nutrientsToPercentages(b)
      balanceInfo = `Balance actual: proteina ${pct.protein.toFixed(1)}%, carbohidratos ${pct.carbohydrates.toFixed(1)}%, grasa ${pct.fat.toFixed(1)}% (objetivo: ${TARGET_MACROS.protein}/${TARGET_MACROS.carbohydrates}/${TARGET_MACROS.fat}).`
    }

    // Recent logs
    const recentLogs = await db
      .select()
      .from(menuLogs)
      .where(eq(menuLogs.userId, userId))
      .orderBy(desc(menuLogs.weekStart))
      .limit(4)

    let logInfo = ''
    if (recentLogs.length > 0) {
      const avgCal = recentLogs.reduce((s: number, l: any) => s + l.caloriesTotal, 0) / recentLogs.length
      logInfo = ` Calorias promedio semanal (ultimas ${recentLogs.length} semanas): ${Math.round(avgCal)} kcal.`
    }

    return {
      data: { balance: balance?.balance, question: params.question },
      summary: `Pregunta del usuario: ${params.question}. ${balanceInfo}${logInfo} Responde usando la base de conocimiento de Mimoia.`,
      uiHint: 'nutrition',
    }
  },
}

// ─── New skills (expansion 1–13) ────────────────────────────

// Helper: fuzzy-find an item in a shopping_lists.items array by ingredient name
function findShoppingItem(items: any[], query: string): any | null {
  const q = query.toLowerCase().trim()
  if (!q) return null
  const exact = items.find(i => String(i?.name ?? '').toLowerCase() === q)
  if (exact) return exact
  const includes = items.find(i => String(i?.name ?? '').toLowerCase().includes(q))
  if (includes) return includes
  const words = q.split(/\s+/).filter(w => w.length >= 3)
  for (const w of words) {
    const found = items.find(i => String(i?.name ?? '').toLowerCase().includes(w))
    if (found) return found
  }
  return null
}

// Helper: rounding bands consistent with services/recipeScaler.ts (kept inline so the
// skill stays a pure read; if scaler adds units we should mirror them here).
function scaleRound(raw: number, unit: string): number {
  if (raw === 0) return 0
  const u = (unit ?? 'g').toLowerCase()
  if (u === 'pizca' || u === 'al_gusto') return raw
  if (u === 'u') return Math.max(1, Math.round(raw))
  if (u === 'cda' || u === 'cdita') return Math.round(raw * 2) / 2
  // g / ml: same bands as recipeScaler.ts
  const bands: ReadonlyArray<readonly [number, number]> = [
    [5, 0.5], [25, 1], [100, 5], [250, 25], [500, 50], [1000, 100], [5000, 250], [Infinity, 500],
  ]
  let step = 500
  for (const [upper, s] of bands) { if (raw < upper) { step = s; break } }
  return Math.round(raw / step) * step
}

// 1. ── get_pantry_stock ────────────────────────────────────
// One answer to "¿qué tengo en casa?": the real pantry (pantry_items, with
// quantities and expiry dates, what /pantry shows) plus anything marked "ya lo
// tengo" on this week's shopping list. Before 2026-10-07 it only read the list
// flags, so the pantry the user kept in the app was invisible to the assistant.
async function latestShoppingList(ctx: SkillContext) {
  const [list] = await ctx.db
    .select()
    .from(shoppingLists)
    .where(scopeWhere(shoppingLists.userId, shoppingLists.householdId, await resolveScope(ctx.userId, ctx.db)))
    .orderBy(desc(shoppingLists.createdAt))
    .limit(1)
  return list ?? null
}

const getPantryStock: SkillDefinition = {
  name: 'get_pantry_stock',
  description: 'Lo que el usuario tiene en casa: su despensa (cantidades, caducidades y desde cuando esta cada cosa) y lo marcado como "ya lo tengo" en la lista de la compra. Usala para "que tengo en la nevera/despensa", "que me caduca pronto" y antes de proponer cocinar algo de casa: aparta lo PASADO (caducado, o pescado o carne fresca de mas de 2 dias en la nevera).',
  parameters: { type: 'object', properties: {}, required: [] },
  async handler(_params, ctx) {
    const pantry = await listPantryForUser(ctx.userId, ctx.db).catch(() => [])
    const list = await latestShoppingList(ctx)
    const inPantry = new Set(pantry.map((p) => normalizeText(p.name)))
    const fromList = ((list?.items as any[]) ?? []).filter((i) => i?.inStock && !inPantry.has(normalizeText(String(i.name ?? ''))))
    if (pantry.length === 0 && fromList.length === 0) {
      return {
        data: [],
        summary: list
          ? 'No tienes nada en la despensa ni marcado como "ya lo tengo" en la lista.'
          : 'Tu despensa esta vacia y aun no tienes lista de la compra.',
        uiHint: 'text',
      }
    }
    // PRO-228: where it is (nevera / congelador; «despensa» is the default and goes unsaid) and since when.
    // PRO-1319: the fridge says since when too, and what is past it goes apart, never as something to cook.
    // PRO-1382: the pantry says since when as well («¿de cuándo es ese pan de molde?»: «sin cuándo entraron»),
    // and a later change (30 eggs bought onto those of 31-oct) gives its date too.
    const place = (r: { location?: string; storedAt?: string; lastUpdatedAt?: string }) => {
      if (!r.storedAt && r.location !== 'congelador' && r.location !== 'nevera') return ''
      const day = (iso?: string) => (iso && !Number.isNaN(Date.parse(iso)) ? madridToday(new Date(iso)) : '')
      const since = day(r.storedAt)
      const changed = day(r.lastUpdatedAt)
      return ` [${r.location ?? 'despensa'} desde ${since}${changed > since ? `, ultimo cambio ${changed}` : ''}]`
    }
    const fmt = (r: { name: string; quantity: number; unit: string; expiresAt: string | null; location?: string; storedAt?: string; lastUpdatedAt?: string }) =>
      `${r.name}${r.quantity ? ` ${r.quantity} ${r.unit}` : ''}${r.expiresAt ? ` (caduca ${String(r.expiresAt).slice(0, 10)})` : ''}${place(r)}`
    const today = madridToday()
    const spoiled = pantry.flatMap((r) => {
      const v = spoiledVerdict(r, today)
      return v ? [{ row: r, reason: v.reason }] : []
    })
    const spoiledIds = new Set(spoiled.map((s) => s.row.id))
    const all = [...pantry.filter((r) => !spoiledIds.has(r.id)).map(fmt), ...fromList.map((i) => String(i.name))]
    const good = all.length ? `Tienes en casa: ${all.slice(0, 40).join(', ')}${all.length > 40 ? '…' : ''}.` : 'No tienes en casa nada que se pueda cocinar.'
    const past = spoiled.length
      ? ` PASADO, NO LO PROPONGAS para cocinar (ni «si es fresco»); dile que hay que tirarlo sin probarlo y ofrece quitarlo de la despensa: ${spoiled.map((s) => `${fmt(s.row)}: ${s.reason}`).join('; ')}.`
      : ''
    return {
      data: { pantry, fromList, spoiled: spoiled.map((s) => ({ id: s.row.id, name: s.row.name, reason: s.reason })) },
      summary: `${good}${past}`,
      uiHint: 'text',
    }
  },
}

// 2. ── mark_in_stock ────────────────────────────────────────
function findPantryRow<T extends { name: string }>(rows: T[], query: string): T | null {
  const q = normalizeText(query)
  if (!q) return null
  return (
    rows.find((r) => normalizeText(r.name) === q) ??
    rows.find((r) => nameHasTerm(normalizeText(r.name), q) || nameHasTerm(q, normalizeText(r.name))) ??
    null
  )
}

/**
 * PRO-349: «nos quedan 4 huevos y medio brócoli» leaves that amount in the
 * pantry too (a row's amount is set, not added: it's what's left). Before,
 * an amount only reached the list, or the pantry got «huevos 1 u», while Mimo
 * said both were in the pantry (Dani y Sara, 2026-10-22). Returns what the pantry holds now, e.g. «Huevos: 4 u».
 */
async function storePantryAmount(
  ctx: SkillContext,
  pantryHit: { id: string } | null,
  name: string,
  amount: { quantity?: number; unit?: string },
  location: AddPantryInput['location'],
  pantry?: { id: string; name: string }[],
): Promise<string | null> {
  const b = toBuyable(amount.quantity, amount.unit)
  if (b.quantity == null || !b.unit) return null
  const unit = b.unit as AddPantryInput['unit']
  let row: { name: string; quantity: number; unit: string } | null = null
  if (pantryHit) {
    row = await patchPantryForUser(ctx.userId, pantryHit.id, { quantity: b.quantity, unit, ...(location ? { location } : {}) }, ctx.db)
  } else {
    try {
      const added = await addPantryForUser(ctx.userId, { name: String(b.suffix ? `${name} (${b.suffix})` : name).trim().slice(0, 80), quantity: b.quantity, unit, location }, ctx.db)
      if (pantry && !pantry.includes(added)) pantry.push(added)
      row = added
    } catch (err) {
      if (!(err instanceof NoHouseholdError)) throw err
    }
  }
  return row ? `${row.name}: ${Math.round(row.quantity * 100) / 100} ${row.unit}` : null
}

type StockParams = { ingredient: string; inStock?: boolean; location?: string; quantity?: number; unit?: string }

/** What mark_in_stock reads once per call: the pantry and the latest list (PRO-1294: one read for a whole dictation). */
interface StockState {
  pantry: Awaited<ReturnType<typeof listPantryForUser>>
  list: Awaited<ReturnType<typeof latestShoppingList>>
  items: any[]
  /** One product writes the list at once; a batch, once at the end. */
  saveList: () => Promise<void>
}

/** One product of mark_in_stock. A result with `data: null` changed nothing (a doubt, in a batch). */
async function markOneInStock(params: StockParams, ctx: SkillContext, state: StockState): Promise<SkillResult> {
  const { userId, db } = ctx
  const { list, items, pantry } = state
  // A menu line before a manual one with the same name (PRO-1265: «arroz» twice in «Ya en casa»).
  const item = list ? (findShoppingItem(items.filter((i) => i?.kind !== 'manual'), params.ingredient) ?? findShoppingItem(items, params.ingredient)) : null
  const pantryHit = findPantryRow(pantry, params.ingredient)
  const current = item ? Boolean(item.inStock) : Boolean(pantryHit)
  const next = params.inStock != null ? !!params.inStock : !current

  // «Nos queda una cebolla» (PRO-182): the list buys only the rest of a menu line.
  if (item && item.ingredientId && item.kind !== 'manual' && item.kind !== 'staple' && params.quantity != null && params.quantity >= 0 && params.inStock !== false) {
    const b = toBuyable(params.quantity, params.unit)
    let have: number | null = b.quantity ?? (params.quantity === 0 ? 0 : null)
    if (have != null && have > 0 && b.unit && b.unit !== item.unit) {
      const [ing] = await db
        .select({ density: ingredients.density, unitWeight: ingredients.unitWeight })
        .from(ingredients)
        .where(eq(ingredients.id, item.ingredientId))
        .limit(1)
      have = convertUnits(have, b.unit as any, item.unit, ing?.density, ing?.unitWeight)
    }
    if (have == null) {
      return {
        data: null,
        summary: `No he podido pasar esa cantidad a la unidad de la lista (${item.unit}). ¿Cuánto ${item.name} os queda en ${item.unit}?`,
        uiHint: 'text',
      }
    }
    setHaveAtHome(item, have)
    await state.saveList()
    const left = item.inStock ? 0 : Math.max(0, item.quantity - (item.haveQuantity ?? 0))
    const fmt = (n: number) => `${Math.round(n * 10) / 10} ${item.unit}`
    const where = isPantryLocation(params.location) ? params.location : undefined
    const stored = params.quantity > 0 ? await storePantryAmount(ctx, pantryHit, String(item.name), params, where, pantry) : null
    const pantryLine = stored ? ` En la despensa queda apuntado: ${stored}.` : ''
    return {
      data: { name: item.name, inStock: item.inStock, haveQuantity: item.haveQuantity ?? null, toBuy: left, pantry: stored },
      summary: item.inStock
        ? `${item.name}: con lo que tenéis llega; marcado como en casa.${pantryLine}`
        : `${item.name}: apuntado lo que os queda; en la lista quedan ${fmt(left)} por comprar (el menú pide ${fmt(item.quantity)}).${pantryLine}`,
      uiHint: 'confirmation',
    }
  }

  let touched = false
  // A manual line never goes «en casa» by itself (PRO-1265): «tengo tamari»
  // goes to the pantry; the household's own line stays as they left it.
  if (item && !(next && item.kind === 'manual')) {
    item.inStock = next
    await state.saveList()
    touched = true
  }
  const location = isPantryLocation(params.location) ? params.location : undefined
  // With an amount («tengo 4 huevos»), the pantry keeps that amount (PRO-349).
  const stored = next && params.quantity != null && params.quantity > 0
    ? await storePantryAmount(ctx, pantryHit, String(item?.name ?? params.ingredient), params, location, pantry)
    : null
  if (stored) touched = true
  // Without one, a menu line's amount: «Ya en casa» is what the pantry holds (PRO-1265).
  if (!stored && next && item?.ingredientId && item.kind !== 'manual' && item.kind !== 'staple') {
    const [ing] = await db
      .select({ density: ingredients.density, unitWeight: ingredients.unitWeight })
      .from(ingredients)
      .where(eq(ingredients.id, item.ingredientId))
      .limit(1)
    const convert: ConvertQty = (_id, q, from, to) => convertUnits(q, from, to, ing?.density, ing?.unitWeight)
    await syncPantryForLine(userId, item, true, { convert, location, db })
    touched = true
    if (location && pantryHit && (pantryHit as { location?: string }).location !== location) await patchPantryForUser(userId, pantryHit.id, { location }, db)
    return {
      data: { name: item.name, inStock: true },
      summary: `${item.name} marcado como en casa${location && location !== 'despensa' ? ` (${location})` : ''}.`,
      uiHint: 'confirmation',
    }
  }
  if (!stored && next && pantryHit && location && (pantryHit as { location?: string }).location !== location) {
    await patchPantryForUser(userId, pantryHit.id, { location }, db)
    touched = true
  }
  if (!stored && next && !pantryHit) {
    try {
      const added = await addPantryForUser(userId, { name: String(item?.name ?? params.ingredient).trim().slice(0, 80), location }, db)
      if (!pantry.includes(added)) pantry.push(added)
      touched = true
    } catch (err) {
      if (!(err instanceof NoHouseholdError)) throw err
    }
  }
  if (!next && pantryHit) {
    await deletePantryForUser(userId, pantryHit.id, db)
    if (pantry.includes(pantryHit)) pantry.splice(pantry.indexOf(pantryHit), 1)
    touched = true
  }
  if (!touched) {
    return {
      data: null,
      summary: list
        ? `No he encontrado "${params.ingredient}" en tu lista ni en la despensa.`
        : 'Necesitas tener una lista de la compra activa para gestionar la despensa.',
      uiHint: 'text',
    }
  }
  const name = item?.name ?? pantryHit?.name ?? params.ingredient
  return {
    data: { name, inStock: next, ...(stored ? { pantry: stored } : {}) },
    summary: next
      ? `${name} marcado como en casa${location && location !== 'despensa' ? ` (${location})` : ''}.${stored ? ` En la despensa queda apuntado: ${stored}.` : ''}`
      : `${name} eliminado de la despensa.`,
    uiHint: 'confirmation',
  }
}

const markInStock: SkillDefinition = {
  name: 'mark_in_stock',
  description:
    'El usuario dice que tiene o que se le ha acabado un ingrediente. "tengo X" → inStock:true (lo apunta en la despensa y lo marca "ya lo tengo" en la lista); "se acabo X" / "ya no tengo X" → false (lo quita de ambas). Sin inStock alterna. Si dice CUANTO le queda ("nos queda una cebolla y medio pimiento", "tengo 200 g de arroz"), pasa quantity (y unit si la dice): la lista compra solo lo que falta en vez de marcar toda la linea. Varios ingredientes ("tengo cebolla, ajo y pimiento", "se me han acabado la leche y los huevos") van en UNA sola llamada con items (hasta 100), nunca una llamada por ingrediente; cada item hereda inStock y location si no los lleva. Devuelve cuantos ha apuntado y las dudas: lo que no ha reconocido se lo preguntas al usuario.',
  parameters: {
    type: 'object',
    properties: {
      ingredient: { type: 'string', description: 'Nombre del ingrediente (acepta coincidencia parcial). Para varios, items' },
      inStock: { type: 'boolean', description: 'true si tiene, false si no. Si se omite, alterna el estado.' },
      location: { type: 'string', enum: ['nevera', 'congelador', 'despensa'], description: 'Donde lo tiene, si lo dice ("tengo pollo en el congelador"). Si ya estaba apuntado en otro sitio, lo cambia de sitio.' },
      quantity: { type: 'number', description: 'Cuanto le queda en casa (0.5 = medio). Solo si lo dice.' },
      unit: { type: 'string', description: 'Unidad de quantity: unidades, g, kg, ml, l… Sin unidad = unidades.' },
      items: {
        type: 'array',
        maxItems: PANTRY_BATCH_MAX,
        description: 'Varios ingredientes en una llamada',
        items: {
          type: 'object',
          properties: {
            ingredient: { type: 'string' },
            inStock: { type: 'boolean' },
            location: { type: 'string', enum: ['nevera', 'congelador', 'despensa'] },
            quantity: { type: 'number' },
            unit: { type: 'string' },
          },
          required: ['ingredient'],
        },
      },
    },
    required: [],
  },
  async handler(params: StockParams & { items?: StockParams[] }, ctx) {
    const pantry = await listPantryForUser(ctx.userId, ctx.db).catch(() => [])
    const list = await latestShoppingList(ctx)
    const items = ((list?.items as any[]) ?? []).slice()
    const batch = Array.isArray(params.items) && params.items.length > 0
    let listDirty = false
    const saveList = async () => {
      if (batch) listDirty = true
      else if (list) await ctx.db.update(shoppingLists).set({ items }).where(eq(shoppingLists.id, list.id))
    }
    const state: StockState = { pantry, list, items, saveList }
    if (!batch) {
      if (!pantryNameOk(params.ingredient)) return { data: null, summary: 'Falta el ingrediente; no he cambiado nada.', uiHint: 'text' }
      return markOneInStock(params, ctx, state)
    }
    // PRO-1294: the whole dictation in one call; what it can't place is a doubt, never an error.
    const done: { location?: string; removed?: boolean }[] = []
    const doubts: string[] = []
    for (const raw of params.items!.slice(0, PANTRY_BATCH_MAX)) {
      const one: StockParams = { inStock: params.inStock, location: params.location, ...raw, ingredient: String(raw?.ingredient ?? '').trim() }
      if (!pantryNameOk(one.ingredient)) {
        if (one.ingredient) doubts.push(one.ingredient.slice(0, 40))
        continue
      }
      try {
        const r = await markOneInStock(one, ctx, state)
        const d = r.data as { inStock?: boolean } | null
        if (d) done.push({ location: isPantryLocation(one.location) ? one.location : undefined, removed: d.inStock === false })
        else doubts.push(one.ingredient.slice(0, 40))
      } catch (err) {
        console.warn('[mark_in_stock] item failed:', one.ingredient, (err as Error)?.message ?? err)
        doubts.push(one.ingredient.slice(0, 40))
      }
    }
    if (listDirty && list) await ctx.db.update(shoppingLists).set({ items }).where(eq(shoppingLists.id, list.id))
    const added = done.filter((d) => !d.removed).length
    return {
      // data.name/inStock stay out: activityEvents logs one product, not a batch.
      data: done.length ? { added, removed: done.length - added, doubts } : null,
      summary: pantryBatchSummary(done, doubts),
      uiHint: done.length ? 'confirmation' : 'text',
    }
  },
}

// 3. ── check_shopping_item ─────────────────────────────────
const checkShoppingItem: SkillDefinition = {
  name: 'check_shopping_item',
  description: 'Marca un articulo de la lista de la compra como comprado (o lo desmarca). Util cuando el usuario va por el supermercado en manos libres.',
  parameters: {
    type: 'object',
    properties: {
      ingredient: { type: 'string', description: 'Nombre del ingrediente (acepta coincidencia parcial)' },
      checked: { type: 'boolean', description: 'true para marcar como comprado, false para devolver a pendiente. Si se omite, alterna.' },
    },
    required: ['ingredient'],
  },
  async handler(params: { ingredient: string; checked?: boolean }, ctx) {
    const { userId, db } = ctx
    const [list] = await db
      .select()
      .from(shoppingLists)
      .where(scopeWhere(shoppingLists.userId, shoppingLists.householdId, await resolveScope(userId, db)))
      .orderBy(desc(shoppingLists.createdAt))
      .limit(1)
    if (!list) {
      return { data: null, summary: 'No tienes lista de la compra activa.', uiHint: 'text' }
    }
    const items = ((list.items as any[]) ?? []).slice()
    const item = findShoppingItem(items, params.ingredient)
    if (!item) {
      return { data: null, summary: `No he encontrado "${params.ingredient}" en tu lista.`, uiHint: 'text' }
    }
    const next = params.checked != null ? !!params.checked : !item.checked
    item.checked = next
    await db.update(shoppingLists).set({ items }).where(eq(shoppingLists.id, list.id))
    return {
      data: { name: item.name, checked: next },
      summary: next ? `${item.name} marcado como comprado.` : `${item.name} vuelve a la lista.`,
      uiHint: 'confirmation',
    }
  },
}

// 4. ── get_my_recipes ──────────────────────────────────────
const getMyRecipes: SkillDefinition = {
  name: 'get_my_recipes',
  description: 'Lista las recetas creadas por el usuario (no las del catalogo del sistema). Util cuando dice "mis recetas".',
  parameters: { type: 'object', properties: {}, required: [] },
  async handler(_p, ctx) {
    const { userId, db } = ctx
    const rows = await db
      .select({ id: recipes.id, name: recipes.name, meals: recipes.meals, prepTime: recipes.prepTime, servings: recipes.servings })
      .from(recipes)
      .where(eq(recipes.authorId, userId))
      .orderBy(desc(recipes.createdAt))
      .limit(50)
    if (rows.length === 0) {
      return { data: [], summary: 'Aun no has guardado recetas propias. Cuando crees una se quedara aqui.', uiHint: 'text' }
    }
    const names = rows.map((r: any) => r.name).join(', ')
    return { data: rows, summary: `Tienes ${rows.length} receta(s) propia(s): ${names}.`, uiHint: 'recipe' }
  },
}

// 5. ── get_menu_history ────────────────────────────────────
const getMenuHistory: SkillDefinition = {
  name: 'get_menu_history',
  description: 'Devuelve los menus pasados del usuario (los platos de cada comida y cuales se marcaron como comidos) para responder cuando dice "cuando comi X la ultima vez" o "que cocine la semana pasada".',
  parameters: {
    type: 'object',
    properties: {
      weeks: { type: 'number', description: 'Semanas pasadas a recuperar (1-12, por defecto 4)' },
    },
    required: [],
  },
  async handler(params: { weeks?: number }, ctx) {
    const { userId, db } = ctx
    const limit = Math.max(1, Math.min(12, Number(params.weeks) || 4))
    // PRO-1384: a failed read says so, never an empty history.
    let rows: { id: string; weekStart: string; days: unknown }[]
    try {
      rows = await db
        .select({ id: menus.id, weekStart: menus.weekStart, days: menus.days })
        .from(menus)
        .where(and(
          scopeWhere(menus.userId, menus.householdId, await resolveScope(userId, db)),
          lte(menus.weekStart, madridWeekStart()),
        ))
        .orderBy(desc(menus.weekStart))
        .limit(limit)
    } catch (err) {
      console.error('[get_menu_history] read failed', err)
      return {
        data: { error: 'read_failed' },
        summary: 'ERROR: no he podido leer el historial de menus ahora mismo. Dile que ha fallado al leerlo y que lo intente en un rato; no digas que no hay platos ni inventes ninguno.',
        uiHint: 'text',
      }
    }
    if (rows.length === 0) {
      return { data: [], summary: 'No tienes historial de menus.', uiHint: 'text' }
    }
    const weeks = await Promise.all(rows.map(async (m) =>
      menuHistoryWeek(String(m.weekStart), await fillRecipeNames(m.days, db))))
    const summary = weeks.map(menuHistoryLine).join(' | ')
    return { data: weeks, summary: `Historial (los marcados «(comida)» se comieron): ${summary}`, uiHint: 'menu' }
  },
}

// 6. ── scale_recipe ────────────────────────────────────────
const scaleRecipeSkill: SkillDefinition = {
  name: 'scale_recipe',
  description: 'Reescala los ingredientes de una receta a un numero distinto de comensales. No modifica la receta guardada — solo devuelve las cantidades para el plato de hoy.',
  parameters: {
    type: 'object',
    properties: {
      recipeName: { type: 'string', description: 'Nombre de la receta' },
      servings: { type: 'number', description: 'Numero de comensales objetivo (entero positivo)' },
    },
    required: ['recipeName', 'servings'],
  },
  async handler(params: { recipeName: string; servings: number }, ctx) {
    const { db } = ctx
    if (!Number.isFinite(params.servings) || params.servings <= 0) {
      return { data: null, summary: 'El numero de comensales debe ser positivo.', uiHint: 'text' }
    }
    const [recipe] = await db
      .select()
      .from(recipes)
      .where(and(await visibleWhere(ctx), or(
        recipeNameContains(params.recipeName),
        ...params.recipeName.split(/\s+/).filter(w => w.length >= 3).map(w => recipeNameContains(w)),
      )))
      .limit(1)
    if (!recipe) {
      return { data: null, summary: `No he encontrado la receta "${params.recipeName}".`, uiHint: 'text' }
    }
    const baseServings = (recipe as any).servings || 2
    const ratio = params.servings / baseServings
    const riRows = await db
      .select({
        ingredientName: ingredients.name,
        quantity: recipeIngredients.quantity,
        unit: recipeIngredients.unit,
        optional: recipeIngredients.optional,
      })
      .from(recipeIngredients)
      .innerJoin(ingredients, eq(recipeIngredients.ingredientId, ingredients.id))
      .where(eq(recipeIngredients.recipeId, (recipe as any).id))
    const scaled = (riRows as any[]).map(r => ({
      name: r.ingredientName,
      quantity: scaleRound((r.quantity as number) * ratio, r.unit ?? 'g'),
      unit: r.unit ?? 'g',
      optional: !!r.optional,
    }))
    const summary = `${(recipe as any).name} para ${params.servings} comensales (receta original para ${baseServings}): ${scaled.map(s => `${s.name} ${s.quantity}${s.unit}${s.optional ? ' (opcional)' : ''}`).join(', ')}.`
    return {
      data: { recipeId: (recipe as any).id, recipeName: (recipe as any).name, servings: params.servings, baseServings, ingredients: scaled },
      summary,
      uiHint: 'recipe',
    }
  },
}

// 7. ── evaluate_food_health ────────────────────────────────
const evaluateFoodHealth: SkillDefinition = {
  name: 'evaluate_food_health',
  description: 'Cuando el usuario pregunta si un alimento es sano o que opinas de el (ej. "el zumo es sano", "que tal la avena"), llama a esta skill. Devuelve contexto para que tu (Claude) respondas con criterio segun los principios de cocina de Mimoia (Como cocina Mimoia) — no neutral.',
  parameters: {
    type: 'object',
    properties: {
      food: { type: 'string', description: 'Alimento o producto que el usuario pregunta' },
    },
    required: ['food'],
  },
  async handler(params: { food: string }) {
    return {
      data: { food: params.food },
      summary: `Opina de "${params.food}" con los principios de cocina de Mimoia. Considera: 1) cuanta verdura, legumbre o fibra aporta, 2) si es comida de verdad o un ultraprocesado, y cuanto azucar añadido lleva, 3) cada cuanto encaja en la semana, 4) si hay una alternativa de cocina mejor segun los principios (fruta entera mejor que zumo, pan de verdad mejor que de molde, de temporada mejor que de fuera de temporada). Habla de cocina y de costumbres, nunca de efectos en el cuerpo; si pregunta por su salud, sigue la regla de Salud. Da una respuesta corta (2-3 frases) con criterio propio, sin moralizar.`,
      uiHint: 'nutrition',
    }
  },
}

// 8. ── suggest_substitution ────────────────────────────────
/** PRO-312: what suggest_substitution tells the model when the household has a milk allergy. */
export const MILK_ALLERGY_SUBSTITUTION =
  'ALERGIA A LA LECHE en este hogar: nunca propongas ningun lacteo, tampoco sin lactosa (leche, nata, queso, yogur, kefir o mantequilla sin lactosa), ni ghee ni mantequilla. Propon AOVE, bebida de avena, soja o arroz, crema de verduras o de patata, frutos secos o semillas (si no hay alergia a ellos), harinas integrales, caldo casero.'
const suggestSubstitution: SkillDefinition = {
  name: 'suggest_substitution',
  description: 'Cuando al usuario le falta un ingrediente o quiere cambiarlo (ej. "no tengo nata, que uso", "como sustituyo el azucar"), llama a esta skill. Tu (Claude) propondras alternativas alineadas con los principios de Mimoia.',
  parameters: {
    type: 'object',
    properties: {
      ingredient: { type: 'string', description: 'Ingrediente a sustituir' },
      recipeName: { type: 'string', description: 'Nombre de la receta (opcional, da contexto)' },
      restriction: { type: 'string', description: 'Restriccion del usuario (ej: sin lactosa, sin gluten)' },
    },
    required: ['ingredient'],
  },
  async handler(params: { ingredient: string; recipeName?: string; restriction?: string }, ctx) {
    const { db } = ctx
    let recipeContext = ''
    if (params.recipeName) {
      const [recipe] = await db
        .select({ name: recipes.name, allergens: recipes.allergens })
        .from(recipes)
        .where(and(await visibleWhere(ctx), or(
          recipeNameContains(params.recipeName),
          ...params.recipeName.split(/\s+/).filter(w => w.length >= 3).map(w => recipeNameContains(w)),
        )))
        .limit(1)
      if (recipe) {
        const allergens = ((recipe as any).allergens as string[]) ?? []
        recipeContext = ` Receta: ${(recipe as any).name}${allergens.length > 0 ? ` (alergenos detectados: ${allergens.join(', ')})` : ''}.`
      }
    }
    // PRO-312 (Seguridad): with a milk allergy anywhere in the household (or
    // named in this call), lactose-free dairy, butter and ghee are not swaps.
    const household = await restrictionsFor(ctx)
      .then((own) => withHouseholdRestrictions(own.restrictions, ctx.userId, db))
      .catch(() => [] as string[])
    const milkAllergy = hasMilkAllergy([...household, ...(params.restriction ? [params.restriction] : [])])
    return {
      data: params,
      summary: `El usuario quiere sustituir "${params.ingredient}"${params.restriction ? ` (restriccion: ${params.restriction})` : ''}.${recipeContext} Sugiere 1-2 alternativas concretas alineadas con los principios de Mimoia. Importante: NUNCA propongas margarina, aceites vegetales refinados (girasol, soja, maiz, colza), edulcorantes artificiales ni sirope de maiz. ${milkAllergy ? MILK_ALLERGY_SUBSTITUTION : 'Si propon AOVE, ghee, mantequilla, fermentados, frutos secos, semillas, harinas integrales, hueso/caldo casero, fruta entera en lugar de zumo.'}`,
      uiHint: 'recipe',
    }
  },
}

// 9. ── get_variety_score ───────────────────────────────────
const VEG_RE = /(verdura|hoja|espinaca|kale|acelga|brocoli|coliflor|tomate|cebolla|ajo|pimiento|calabac|berenjena|zanahoria|remolacha|esparrago|aguacate|champin|seta|alcachofa|pepino|rucula|canon|lechuga|repollo|col|puerro|apio|nabo|rabano|calabaza|judia_verde|guisante)/i
const PROT_RE = /(pollo|pavo|ternera|cerdo|cordero|huevo|salmon|atun|sardina|merluza|bacalao|gamba|mejillon|pulpo|tofu|tempeh|legumbre|lenteja|garbanzo|alubia|conejo|pato|trucha|caballa)/i

const getVarietyScore: SkillDefinition = {
  name: 'get_variety_score',
  description: 'Calcula la diversidad de ingredientes (con foco en vegetales y proteinas) en el menu actual del usuario. Pilar del principio 2 de Mimoia: verdura todos los dias, y variada.',
  parameters: { type: 'object', properties: {}, required: [] },
  async handler(_p, ctx) {
    const { userId, db } = ctx
    const menu = await menuOfWeek(ctx, getWeekStart())
    if (!menu) {
      return { data: null, summary: 'No tienes menu activo.', uiHint: 'text' }
    }
    const recipeIds = new Set<string>()
    for (const d of (menu.days as any[]) ?? []) {
      for (const slot of Object.values(d) as any[]) {
        for (const dish of recipeDishesOf(slot?.dishes ?? [])) {
          recipeIds.add(dish.recipeId)
        }
      }
    }
    if (recipeIds.size === 0) {
      return { data: null, summary: 'El menu no tiene recetas asignadas.', uiHint: 'text' }
    }
    const ids = [...recipeIds]
    const riRows = await db
      .select({ ingredientName: ingredients.name })
      .from(recipeIngredients)
      .innerJoin(ingredients, eq(recipeIngredients.ingredientId, ingredients.id))
      .where(inArray(recipeIngredients.recipeId, ids))
    const distinct = new Set<string>()
    const veggies = new Set<string>()
    const proteins = new Set<string>()
    for (const r of riRows as any[]) {
      const n = String(r.ingredientName ?? '').toLowerCase().trim()
      if (!n) continue
      distinct.add(n)
      if (VEG_RE.test(n)) veggies.add(n)
      if (PROT_RE.test(n)) proteins.add(n)
    }
    const score = Math.round(Math.min(distinct.size / 35, 1) * 100)
    const advice = score < 50
      ? 'Anade verdes oscuros (espinaca, kale) y crucíferas (brocoli, coliflor) para subir.'
      : score < 80
        ? 'Buen camino — sigue rotando proteinas distintas (legumbres, pescado azul, huevo).'
        : 'Excelente variedad: una semana con mucha verdura distinta.'
    return {
      data: { distinctCount: distinct.size, vegetableCount: veggies.size, proteinCount: proteins.size, score, vegetables: [...veggies], proteins: [...proteins] },
      summary: `Esta semana llevas ${distinct.size} ingredientes distintos (${veggies.size} vegetales, ${proteins.size} proteinas). Score de variedad: ${score}/100. ${advice}`,
      uiHint: 'nutrition',
    }
  },
}

// 10. ── get_eating_window ──────────────────────────────────
const getEatingWindow: SkillDefinition = {
  name: 'get_eating_window',
  description: 'Calcula la ventana de alimentacion del usuario (primera y ultima comida del dia, longitud media en horas) usando las comidas marcadas como comidas. Sirve para el principio 7 de Mimoia: comidas a su hora, sin picoteo.',
  parameters: {
    type: 'object',
    properties: {
      weeks: { type: 'number', description: 'Semanas a analizar (1-8, por defecto 2)' },
    },
    required: [],
  },
  async handler(params: { weeks?: number }, ctx) {
    const { userId, db } = ctx
    const limit = Math.max(1, Math.min(8, params.weeks ?? 2))
    const rows = await db
      .select({ days: menus.days, weekStart: menus.weekStart })
      .from(menus)
      .where(scopeWhere(menus.userId, menus.householdId, await resolveScope(userId, db)))
      .orderBy(desc(menus.weekStart))
      .limit(limit)
    if (rows.length === 0) {
      return { data: null, summary: 'No tengo datos de menus.', uiHint: 'text' }
    }
    const dayHours: number[][] = []
    for (const r of rows as any[]) {
      const days = (r.days as any[]) ?? []
      for (const d of days) {
        const hours: number[] = []
        for (const slot of Object.values(d) as any[]) {
          if (slot?.eaten && slot?.eatenAt) {
            const t = new Date(slot.eatenAt)
            if (!Number.isNaN(t.valueOf())) hours.push(t.getHours() + t.getMinutes() / 60)
          }
        }
        if (hours.length > 0) dayHours.push(hours)
      }
    }
    if (dayHours.length === 0) {
      return { data: null, summary: 'Aun no has marcado ninguna comida como comida con hora. Cuando lo hagas podre calcular tu ventana.', uiHint: 'text' }
    }
    const widths = dayHours.map(hs => Math.max(...hs) - Math.min(...hs))
    const avgW = widths.reduce((a, b) => a + b, 0) / widths.length
    const avgFirst = dayHours.map(hs => Math.min(...hs)).reduce((a, b) => a + b, 0) / dayHours.length
    const avgLast = dayHours.map(hs => Math.max(...hs)).reduce((a, b) => a + b, 0) / dayHours.length
    const fmt = (h: number) => `${Math.floor(h).toString().padStart(2, '0')}:${Math.round((h - Math.floor(h)) * 60).toString().padStart(2, '0')}`
    const advice = avgW > 12
      ? 'Ventana ancha: muchas horas entre la primera y la ultima comida. Si os encaja, cenar un poco antes deja las comidas a su hora y menos picoteo.'
      : avgW < 8
        ? 'Ventana corta: las comidas se concentran en pocas horas.'
        : 'Ventana razonable: comidas a horas regulares.'
    return {
      data: { avgWindowHours: Number(avgW.toFixed(2)), avgFirstHour: avgFirst, avgLastHour: avgLast, daysSampled: dayHours.length },
      summary: `Sobre ${dayHours.length} dia(s) con datos: ventana media ${avgW.toFixed(1)}h (~${fmt(avgFirst)} a ~${fmt(avgLast)}). ${advice}`,
      uiHint: 'nutrition',
    }
  },
}

// 11. ── get_week_balance ─────────────────────────────────
// Kitchen balance of the week (or one recipe), told in cooking words:
// vegetables and fibre, legumes, salt, processed food and fried dishes.
// No score and no health vocabulary on purpose (PRO-09, constitution §6):
// a "your index of X" calculator reads as a medical device.
const PROCESSED_RE = /(azucar|harina blanca|harina_blanca|aceite girasol|aceite_girasol|aceite soja|aceite_soja|aceite maiz|aceite_maiz|embutido|salchich|bacon|beicon|nata industrial|salsa industrial|margarina|edulcorante|sirope|jarabe_maiz|jarabe maiz|fritos|precocinad)/i
const SALTY_RE = /(embutido|chorizo|salchich|bacon|beicon|salami|fuet|sobrasada|tocino|pastilla de caldo|cubito|salsa de soja)/i
const LEGUME_RE = /(legumbre|lenteja|garbanzo|alubia|frijol|judion|habas?\b|soja texturizada|edamame)/i
const FIBER_RE = /(legumbre|lenteja|garbanzo|alubia|frijol|integral|avena|quinoa|chia|lino|psyllium|semilla)/i
const FRY_RE = /(\bfrit|fritura|freir|deep[ _]fry|empanad|rebozad)/i

const BALANCE_DAY_NAMES = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']

/** Lowercase and drop accents so «calabacín» matches /calabac/ and «brócoli» /brocoli/. */
function plain(s: unknown): string {
  return String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
}

/** «a», «a y b», «a, b y c». */
function joinEs(items: string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`
}

export interface RecipeBalance {
  recipeId: string
  name: string
  verdura: boolean
  legumbre: boolean
  fibra: boolean
  salada: boolean
  frito: boolean
  procesados: string[]
}

/**
 * Kitchen signals of one recipe from its ingredient names, step texts and
 * per-serving nutrition. Pure, so the weekly and single-recipe paths share it.
 */
export function recipeBalance(
  recipe: { id: string; name: string; nutritionPerServing?: any },
  ingredientNames: string[],
  stepTexts: string[],
): RecipeBalance {
  const names = ingredientNames.map(plain).filter(Boolean)
  const steps = stepTexts.map(plain).join(' ')
  const nps = recipe.nutritionPerServing as any
  const fiberG = typeof nps?.fiberG === 'number' ? nps.fiberG : null
  const saltG = typeof nps?.saltG === 'number' ? nps.saltG : null
  const legumbre = names.some((n) => LEGUME_RE.test(n))
  return {
    recipeId: recipe.id,
    name: recipe.name,
    verdura: names.some((n) => VEG_RE.test(n)),
    legumbre,
    fibra: legumbre || (fiberG !== null && fiberG >= 8) || names.some((n) => FIBER_RE.test(n)),
    salada: (saltG !== null && saltG > 3) || names.some((n) => SALTY_RE.test(n)),
    frito: FRY_RE.test(steps),
    procesados: [...new Set(names.filter((n) => PROCESSED_RE.test(n)))],
  }
}

/** Fetch ingredient names + step texts for several recipes in two queries. */
async function loadBalances(recipeRows: any[], db: any): Promise<Map<string, RecipeBalance>> {
  const ids = recipeRows.map((r) => r.id)
  const ingRows = ids.length === 0 ? [] : await db
    .select({ recipeId: recipeIngredients.recipeId, name: ingredients.name })
    .from(recipeIngredients)
    .innerJoin(ingredients, eq(recipeIngredients.ingredientId, ingredients.id))
    .where(inArray(recipeIngredients.recipeId, ids))
  const stepRows = ids.length === 0 ? [] : await db
    .select({ recipeId: recipeSteps.recipeId, text: recipeSteps.text, technique: recipeSteps.technique })
    .from(recipeSteps)
    .where(inArray(recipeSteps.recipeId, ids))
  const out = new Map<string, RecipeBalance>()
  for (const r of recipeRows) {
    const ings = (ingRows as any[]).filter((x) => x.recipeId === r.id).map((x) => x.name)
    const steps = (stepRows as any[]).filter((x) => x.recipeId === r.id).map((x) => `${x.text ?? ''} ${x.technique ?? ''}`)
    out.set(r.id, recipeBalance(r, ings, steps))
  }
  return out
}

/**
 * The week's balance in plain kitchen sentences. `slots` are the menu's
 * meals that hold at least one recipe, with their day index (0 = lunes).
 */
export function describeWeekBalance(slots: Array<{ day: number; recipes: RecipeBalance[] }>) {
  const comidas = slots.length
  const conVerdura = slots.filter((s) => s.recipes.some((r) => r.verdura)).length
  const daysWhere = (pred: (r: RecipeBalance) => boolean) =>
    [...new Set(slots.filter((s) => s.recipes.some(pred)).map((s) => s.day))].sort((a, b) => a - b)
  const diasLegumbre = daysWhere((r) => r.legumbre)
  const diasFritos = daysWhere((r) => r.frito)
  const all = slots.flatMap((s) => s.recipes)
  const unique = <T,>(xs: T[]) => [...new Set(xs)]
  const saladas = unique(all.filter((r) => r.salada).map((r) => r.name))
  const procesados = unique(all.filter((r) => r.procesados.length > 0).map((r) => r.name))
  const dayList = (ds: number[]) => joinEs(ds.map((d) => `el ${BALANCE_DAY_NAMES[d] ?? `día ${d + 1}`}`))

  const parts: string[] = []
  const ratio = comidas > 0 ? conVerdura / comidas : 0
  if (ratio < 0.5) parts.push(`Esta semana vas corto de verdura: solo la llevan ${conVerdura} de ${comidas} comidas.`)
  else if (ratio < 0.75) parts.push(`Hay verdura en ${conVerdura} de ${comidas} comidas; cabe alguna más.`)
  else parts.push(`Bien de verdura: la llevan ${conVerdura} de ${comidas} comidas.`)

  if (diasLegumbre.length === 0) parts.push('No hay legumbre en toda la semana.')
  else if (diasLegumbre.length === 1) parts.push(`Legumbre solo un día (${dayList(diasLegumbre)}).`)
  else parts.push(`Legumbre ${diasLegumbre.length} días.`)

  if (diasFritos.length >= 2) {
    const cap = dayList(diasFritos)
    parts.push(`${cap.charAt(0).toUpperCase()}${cap.slice(1)} repiten fritos.`)
  } else if (diasFritos.length === 1) parts.push(`Hay fritos ${dayList(diasFritos)}.`)
  else parts.push('Ningún frito.')

  if (saladas.length > 0) parts.push(`Van cargadas de sal: ${joinEs(saladas)}.`)
  if (procesados.length > 0) parts.push(`Llevan procesados: ${joinEs(procesados)}.`)

  return {
    summary: parts.join(' '),
    data: { comidas, conVerdura, diasLegumbre: diasLegumbre.length, diasFritos: diasFritos.map((d) => BALANCE_DAY_NAMES[d]), saladas, procesados },
  }
}

/** One recipe's balance in a sentence. */
export function describeRecipeBalance(b: RecipeBalance): string {
  const good: string[] = []
  const watch: string[] = []
  if (b.verdura) good.push('verdura')
  if (b.legumbre) good.push('legumbre')
  else if (b.fibra) good.push('fibra')
  if (b.frito) watch.push('es frito o rebozado')
  if (b.salada) watch.push('va cargado de sal')
  if (b.procesados.length > 0) watch.push(`lleva procesados (${joinEs(b.procesados)})`)
  const lead = good.length > 0 ? `lleva ${joinEs(good)}` : 'no lleva verdura ni legumbre'
  const tail = watch.length > 0 ? `; ojo: ${joinEs(watch)}` : '; nada frito ni procesado'
  return `${b.name}: ${lead}${tail}.`
}

const getWeekBalance: SkillDefinition = {
  name: 'get_week_balance',
  description: 'Repasa el equilibrio de cocina del menu de la semana (o de una receta concreta): cuanta verdura y legumbre lleva, y donde hay fritos, mucha sal o procesados. Devuelve frases de cocina, sin puntuaciones.',
  parameters: {
    type: 'object',
    properties: {
      recipeName: { type: 'string', description: 'Nombre de una receta. Omitir para repasar el menu de la semana.' },
    },
    required: [],
  },
  async handler(params: { recipeName?: string }, ctx) {
    const { userId, db } = ctx
    if (params.recipeName) {
      const [recipe] = await db
        .select()
        .from(recipes)
        .where(and(await visibleWhere(ctx), or(
          recipeNameContains(params.recipeName),
          ...params.recipeName.split(/\s+/).filter(w => w.length >= 3).map(w => recipeNameContains(w)),
        )))
        .limit(1)
      if (!recipe) {
        return { data: null, summary: `No he encontrado "${params.recipeName}".`, uiHint: 'text' }
      }
      const balances = await loadBalances([recipe], db)
      const b = balances.get((recipe as any).id)!
      return { data: b, summary: describeRecipeBalance(b), uiHint: 'nutrition' }
    }

    const menu = await menuOfWeek(ctx, getWeekStart())
    if (!menu) {
      return { data: null, summary: 'No tienes menu activo.', uiHint: 'text' }
    }
    const slotIds: Array<{ day: number; ids: string[] }> = []
    ;((menu.days as any[]) ?? []).forEach((d, day) => {
      for (const slot of Object.values(d ?? {}) as any[]) {
        const ids = recipeDishesOf(slot?.dishes ?? []).map((x) => x.recipeId)
        if (ids.length > 0) slotIds.push({ day, ids })
      }
    })
    if (slotIds.length === 0) {
      return { data: null, summary: 'El menu no tiene recetas.', uiHint: 'text' }
    }
    const ids = [...new Set(slotIds.flatMap((s) => s.ids))]
    const recipeRows = await db.select().from(recipes).where(inArray(recipes.id, ids))
    const balances = await loadBalances(recipeRows as any[], db)
    const slots = slotIds.map((s) => ({
      day: s.day,
      recipes: s.ids.map((id) => balances.get(id)).filter((b): b is RecipeBalance => !!b),
    })).filter((s) => s.recipes.length > 0)
    const { summary, data } = describeWeekBalance(slots)
    return { data: { ...data, porReceta: [...balances.values()] }, summary, uiHint: 'nutrition' }
  },
}

// 12. ── start_cooking_mode ────────────────────────────────
const startCookingMode: SkillDefinition = {
  name: 'start_cooking_mode',
  description: 'Abre el modo cocina paso a paso para una receta. El cliente navega a /recipes/:id/cook al recibir esta respuesta. Pasa recipeId si lo tienes (del menu, get_recipe_details o la herramienta que la puso); recipeName solo si no. Si el nombre encaja con varias recetas no abre nada y te las da: pregunta cual.',
  parameters: {
    type: 'object',
    properties: {
      recipeId: RECIPE_ID_PROP,
      recipeName: { type: 'string', description: 'Nombre de la receta, solo si no tienes su recipeId' },
      servings: { type: 'number', description: 'Comensales para el cooking mode (opcional)' },
    },
    required: [],
  },
  async handler(params: { recipeId?: string; recipeName?: string; servings?: number }, ctx) {
    const found = await recipeByRef(ctx, params)
    if (found.kind === 'many') {
      return { data: { candidates: found.recipes }, summary: askWhichRecipe(String(params.recipeName), found.recipes), uiHint: 'text' }
    }
    if (found.kind === 'none') {
      return { data: null, summary: `No he encontrado "${params.recipeName ?? params.recipeId ?? ''}"; no he abierto el modo cocina.`, uiHint: 'text' }
    }
    const recipe = found.recipe
    return {
      data: { recipeId: recipe.id, recipeName: recipe.name, servings: params.servings ?? null },
      summary: `Empezando a cocinar ${recipe.name} (recipeId ${recipe.id}).`,
      uiHint: 'cooking_navigate',
    }
  },
}

// 13. ── set_timer ─────────────────────────────────────────
const setTimer: SkillDefinition = {
  name: 'set_timer',
  description: 'Pone un temporizador de cocina. Solo tiene efecto visible si el usuario esta en el modo cocina; en otros contextos confirma verbalmente.',
  parameters: {
    type: 'object',
    properties: {
      minutes: { type: 'number', description: 'Minutos del temporizador (0.5 - 180)' },
      label: { type: 'string', description: 'Etiqueta opcional (ej: "arroz")' },
    },
    required: ['minutes'],
  },
  async handler(params: { minutes: number; label?: string }) {
    const m = Math.max(0.5, Math.min(180, Number(params.minutes) || 0))
    return {
      data: { minutes: m, label: params.label ?? null },
      summary: `Temporizador de ${m} min${params.label ? ` para ${params.label}` : ''} en marcha.`,
      uiHint: 'cooking_timer',
    }
  },
}

// 14. ── cooking_step ──────────────────────────────────────
const cookingStep: SkillDefinition = {
  name: 'cooking_step',
  description: 'Avanza, retrocede o repite el paso actual del modo cocina. Solo tiene efecto visible si el usuario esta en el modo cocina.',
  parameters: {
    type: 'object',
    properties: {
      direction: { type: 'string', enum: ['next', 'previous', 'repeat'], description: 'Direccion del paso' },
    },
    required: ['direction'],
  },
  async handler(params: { direction: 'next' | 'previous' | 'repeat' }) {
    const d = params.direction === 'previous' ? 'previous' : params.direction === 'repeat' ? 'repeat' : 'next'
    const verb = d === 'next' ? 'Siguiente paso' : d === 'previous' ? 'Paso anterior' : 'Repitiendo el paso actual'
    return {
      data: { direction: d },
      summary: `${verb}.`,
      uiHint: 'cooking_step',
    }
  },
}

/**
 * edit_recipe — author-only metadata edits via voice ("cambia el nombre de mi
 * tortilla a 'Tortilla de patatas Lacoma'", "mi receta de paella tarda 50
 * minutos en total"). For full edits (ingredients/steps), the skill responds
 * with a navigate hint to /recipes/<id>/edit so the realtime overlay can route
 * the user to the form. Voice does not attempt to rewrite the ingredient list
 * inline — too error-prone in audio-only context.
 */
const editRecipe: SkillDefinition = {
  name: 'edit_recipe',
  description:
    'Edita una receta del usuario. Sólo el autor puede editar (las recetas del catálogo de Mimoia, con authorId null, no son editables). Útil para cambios de nombre, tiempos, dificultad, notas y trucos por voz. Para cambiar cantidades o añadir, quitar o cambiar un ingrediente usa change_recipe_ingredients (también en recetas del catálogo: hace la copia del hogar); para reescribir los pasos, abre el editor.',
  parameters: {
    type: 'object',
    properties: {
      recipeId: {
        type: 'string',
        description: 'UUID de la receta. Si lo conoces, úsalo. Si no, usa recipeName.',
      },
      recipeName: {
        type: 'string',
        description: 'Nombre (o parte) de la receta a editar. Se buscará en las recetas del usuario primero.',
      },
      name: { type: 'string', description: 'Nuevo nombre' },
      prepTime: { type: 'number', description: 'Tiempo de preparación en minutos' },
      cookTime: { type: 'number', description: 'Tiempo de cocción en minutos' },
      difficulty: { type: 'string', description: 'easy | medium | hard' },
      notes: { type: 'string', description: 'Notas (texto libre)' },
      tips: { type: 'string', description: 'Trucos (texto libre)' },
      openEditor: {
        type: 'boolean',
        description: 'Si true, no aplica cambios y devuelve un hint para navegar al editor de ingredientes/pasos.',
      },
    },
    required: [],
  },
  async handler(
    params: {
      recipeId?: string
      recipeName?: string
      name?: string
      prepTime?: number
      cookTime?: number
      difficulty?: string
      notes?: string
      tips?: string
      openEditor?: boolean
    },
    ctx: SkillContext,
  ): Promise<SkillResult> {
    const { userId, db } = ctx

    // Resolve target recipe — prefer user-owned matches when looking up by name.
    let target: { id: string; name: string; authorId: string | null } | null = null
    if (params.recipeId) {
      const [row] = await db
        .select({ id: recipes.id, name: recipes.name, authorId: recipes.authorId })
        .from(recipes)
        .where(eq(recipes.id, params.recipeId))
        .limit(1)
      target = row ?? null
    } else if (params.recipeName) {
      // Their own recipe first; else the one of this week's menu, else the
      // catalogue's — so a recipe they can't edit gets «es del catálogo»,
      // never «no la encuentro» (PRO-349: Laura's butter chicken was on her
      // menu and Mimo said it couldn't find it).
      const candidates = await db
        .select({ id: recipes.id, name: recipes.name, authorId: recipes.authorId })
        .from(recipes)
        .where(and(await visibleWhere(ctx), recipeNameContains(params.recipeName)))
        .limit(10)
      const menuIds = new Set(menuRecipeDishes(await menuOfWeek(ctx, getWeekStart())).map((d) => d.recipeId))
      target =
        candidates.find((c: { authorId: string | null }) => c.authorId === userId) ??
        candidates.find((c: { id: string }) => menuIds.has(c.id)) ??
        candidates[0] ??
        null
    }

    if (!target) {
      return {
        data: null,
        summary: params.recipeName
          ? `No he encontrado ninguna receta que se llame "${params.recipeName}"; no he cambiado nada.`
          : 'Necesito el nombre o el id de la receta que quieres editar; no he cambiado nada.',
        uiHint: 'text',
      }
    }

    if (target.authorId !== userId) {
      return {
        data: { recipeId: target.id, recipeName: target.name },
        summary: `No he cambiado nada: "${target.name}" es una receta del catálogo de Mimoia, no tuya. Para cambiar cantidades o ingredientes usa change_recipe_ingredients, que hace la copia del hogar y pasa el menú a usarla; para otros cambios, primero añádela a sus recetas (add_recipe_to_mine) y edita la copia.`,
        uiHint: 'text',
      }
    }

    if (params.openEditor) {
      return {
        data: { recipeId: target.id, navigateTo: `/recipes/${target.id}/edit` },
        summary: `Te abro el editor completo de "${target.name}".`,
        uiHint: 'recipe',
      }
    }

    // Apply field-level updates (only the recipe row — no ingredients/steps via voice).
    const updates: Record<string, unknown> = { updatedAt: new Date() }
    const changedFields: string[] = []

    if (typeof params.name === 'string' && params.name.trim().length > 0) {
      updates.name = params.name.trim()
      changedFields.push('nombre')
    }
    if (typeof params.prepTime === 'number' && params.prepTime >= 0) {
      updates.prepTime = params.prepTime
      changedFields.push('tiempo de preparación')
    }
    if (typeof params.cookTime === 'number' && params.cookTime >= 0) {
      updates.cookTime = params.cookTime
      changedFields.push('tiempo de cocción')
    }
    if (typeof params.difficulty === 'string') {
      const d = params.difficulty.toLowerCase()
      if (d === 'easy' || d === 'medium' || d === 'hard') {
        updates.difficulty = d
        changedFields.push('dificultad')
      }
    }
    if (typeof params.notes === 'string') {
      updates.notes = params.notes.trim() || null
      changedFields.push('notas')
    }
    if (typeof params.tips === 'string') {
      updates.tips = params.tips.trim() || null
      changedFields.push('trucos')
    }

    if (changedFields.length === 0) {
      return {
        data: { recipeId: target.id },
        summary: `No he cambiado nada. Para editar "${target.name}" dime qué quieres cambiar (nombre, tiempo, dificultad, notas, trucos) o pídeme abrir el editor completo.`,
        uiHint: 'text',
      }
    }

    await db.update(recipes).set(updates).where(eq(recipes.id, target.id))
    // «Semana tipo» (D-182): a new name may mean other dish types.
    if (updates.name !== undefined) await refreshRecipeDishTypes(db, target.id)

    return {
      data: { recipeId: target.id, changed: changedFields },
      summary: `Hecho. He actualizado ${changedFields.join(', ')} en "${target.name}".`,
      uiHint: 'recipe',
    }
  },
}

/**
 * update_household — set the user's adults + kidsCount (children 2–10 years)
 * via voice ("ahora somos 2 adultos y un niño", "quítame el niño"). Drives
 * shopping-list portion sizing immediately.
 */
const updateHousehold: SkillDefinition = {
  name: 'update_household',
  description:
    'Actualiza la composición del hogar del usuario: adultos (incluye mayores de 10 años) y número de niños de 2 a 10 años. Los menores de 2 no se cuentan. Se usa para escalar la lista de la compra y las raciones por defecto en las recetas.',
  parameters: {
    type: 'object',
    properties: {
      adults: {
        type: 'number',
        description: 'Número de adultos en el hogar (>=1). Incluye mayores de 10 años.',
      },
      kidsCount: {
        type: 'number',
        description: 'Niños entre 2 y 10 años (>=0). Cada niño cuenta como 0.5 raciones.',
      },
    },
    required: ['adults', 'kidsCount'],
  },
  async handler(
    params: { adults: number; kidsCount: number },
    ctx: SkillContext,
  ): Promise<SkillResult> {
    const { userId, db } = ctx
    const adults = Math.max(1, Math.floor(params.adults))
    const kidsCount = Math.max(0, Math.floor(params.kidsCount))

    await db
      .update(users)
      .set({ adults, kidsCount, householdSize: null })
      .where(eq(users.id, userId))
    const { alignHouseholdMemory } = await import('../userMemoryStore.js')
    await alignHouseholdMemory(userId, { adults, kidsCount }).catch((err) => console.error('[update_household] memory', err))

    const multiplier = householdMultiplier(adults, kidsCount)
    return {
      data: { adults, kidsCount, multiplier },
      summary: householdUpdatedSummary(adults, kidsCount),
      uiHint: 'confirmation',
    }
  },
}

/**
 * What Mimo says after `update_household`: people, never «5 raciones» for a
 * family of seven (2026-10-22, a tester with a large family: «creo que el
 * concepto de familia numerosa no le entra en la cabeza»).
 */
export function householdUpdatedSummary(adults: number, kidsCount: number): string {
  const adultsLabel = adults === 1 ? '1 adulto' : `${adults} adultos`
  const people = adults + kidsCount
  if (kidsCount === 0) return `Hogar actualizado: ${adultsLabel}. La compra sale para ${people === 1 ? '1 persona' : `${people} personas`}.`
  const kidsLabel = kidsCount === 1 ? '1 niño de 2 a 10 años' : `${kidsCount} niños de 2 a 10 años`
  return `Hogar actualizado: ${adultsLabel} y ${kidsLabel}, ${people} personas. La compra sale para las ${people} (cada niño de 2 a 10 años cuenta como media ración de adulto).`
}

/**
 * add_recipe_to_mine — copy a system (or another user's) recipe into the
 * caller's catalog so they can edit it. Drives the "añade la fabada de Mimoia
 * a mis recetas" voice utterance and unlocks the Editar flow on copies.
 */
const addRecipeToMine: SkillDefinition = {
  name: 'add_recipe_to_mine',
  description:
    'Copia una receta (del catálogo de Mimoia o de otro usuario) a las recetas del usuario actual. La copia es totalmente editable. Devuelve el id y el nombre de la nueva receta. Si el usuario nombra una receta que ya es suya, no se duplica.',
  parameters: {
    type: 'object',
    properties: {
      recipeId: { type: 'string', description: 'UUID de la receta original.' },
      recipeName: {
        type: 'string',
        description: 'Nombre (o parte) de la receta a copiar. Se prefiere el match exacto en el catálogo de Mimoia.',
      },
    },
    required: [],
  },
  async handler(
    params: { recipeId?: string; recipeName?: string },
    ctx: SkillContext,
  ): Promise<SkillResult> {
    const { userId, db } = ctx

    let source: { id: string; name: string; authorId: string | null } | null = null
    if (params.recipeId) {
      const [row] = await db
        .select({ id: recipes.id, name: recipes.name, authorId: recipes.authorId })
        .from(recipes)
        .where(and(await visibleWhere(ctx), eq(recipes.id, params.recipeId)))
        .limit(1)
      source = row ?? null
    } else if (params.recipeName) {
      const candidates = await db
        .select({ id: recipes.id, name: recipes.name, authorId: recipes.authorId })
        .from(recipes)
        .where(and(await visibleWhere(ctx), recipeNameContains(params.recipeName)))
        .limit(20)
      // Prefer Mimoia system recipes for "add to mine" (don't accidentally copy
      // your own recipe). If only your own match, refuse with a friendly
      // message.
      source = candidates.find((c: { authorId: string | null }) => c.authorId === null)
        ?? candidates.find((c: { authorId: string | null }) => c.authorId !== userId)
        ?? null
      const ownsOnly = candidates.length > 0 && candidates.every((c: { authorId: string | null }) => c.authorId === userId)
      if (!source && ownsOnly) {
        return {
          data: null,
          summary: `"${params.recipeName}" ya está en tus recetas.`,
          uiHint: 'text',
        }
      }
    }

    if (!source) {
      return {
        data: null,
        summary: params.recipeName
          ? `No he encontrado la receta "${params.recipeName}" en el catálogo.`
          : 'Necesito el nombre o el id de la receta que quieres añadir.',
        uiHint: 'text',
      }
    }

    if (source.authorId === userId) {
      return {
        data: { recipeId: source.id, name: source.name },
        summary: `"${source.name}" ya es tuya.`,
        uiHint: 'text',
      }
    }

    // Same copy as POST /recipes/:id/copy; kept apart from the HTTP route so
    // the voice path doesn't depend on it (shared with change_recipe_ingredients).
    const newId = await cloneRecipeForUser(db, userId, source.id)

    return {
      data: { recipeId: newId, name: source.name },
      summary: `He añadido "${source.name}" a tus recetas. Ya puedes editarla.`,
      uiHint: 'recipe',
    }
  },
}

/**
 * Persist a freshly-learned preference into the user's long-term memory.
 *
 * The advisor calls this when the user says "recuerda que…", "apunta que…",
 * "ya no me gusta…", etc. Source is 'inferred' (confidence 0.8) unless the
 * user is emphatic ("APUNTA", "GUÁRDATE", "QUE NO SE TE OLVIDE") — then
 * confidence 1.0. The skill is fire-and-forget from the LLM's perspective;
 * it returns a one-line Spanish confirmation.
 */
const updateMemory: SkillDefinition = {
  name: 'update_memory',
  description:
    'Guarda en la memoria del usuario un dato persistente que mencione en la conversación (disgustos, equipo de cocina, presupuesto, preferencias de cocina, días con poco tiempo, hábitos de preparación, etc.). «Sin X», «no me sugieras X», «prescindir de X», «no comemos X» van SIEMPRE en dislikes (no en notes), también las familias enteras: «legumbres», «arroz», «patata», «casquería», «cerdo», «carne roja», «marisco», «pescado» (el menú las entiende con todo lo que llevan). Una dieta no es un gusto: «vegetariano», «vegano», «sin carne ni pescado», «sin alcohol», «sin cerdo» (por dieta, no porque no les guste), «halal», «sin gluten», «sin lactosa» y las alergias van en restrictions, con esas palabras. Las notes no cambian el menú: lo que es una regla del menú va en dislikes, en note_ficha_fact (menu_rule) o en la semana tipo. Llámalo SIEMPRE que el usuario diga "recuerda que…", "ya no me gusta…", "no me apetece nunca…", "tengo / no tengo (electrodoméstico)", "los lunes no cocino", "el presupuesto semanal es…", "preferimos cocina mediterránea", "siempre congelo el pescado", "pongo las legumbres en remojo la noche antes". Acepta un array de hechos para cubrir varios cambios en un único turno. Usa claves canónicas: dislikes (array), equipment (array), restrictions (array), weekly_budget_eur (number), cuisine_bias (object cuisine->0..100), time_available (object weekday->{"activo":minutos de trabajo,"total":minutos hasta la mesa}, cada uno opcional; solo cambian los dias y el limite que pasas, 0 lo quita), cooking_skill ("easy"|"medium"|"advanced"), meal_times (object meal->"HH:MM"), notes (array), nutrition_principles (array), prep_habits (array), physical.age, physical.weight_kg, physical.height_cm, physical.activity_level, household.adults, household.kids_2_to_10, caprichos_per_week (platos de capricho que el menú puede poner a la semana: 0 «vamos justos», 1 lo normal, 3 «nos da igual el precio»), region (comunidad autónoma del hogar, código: AN Andalucía, AR Aragón, AS Asturias, IB Illes Balears, CN Canarias, CB Cantabria, CM Castilla-La Mancha, CL Castilla y León, CT Cataluña, EX Extremadura, GA Galicia, MD Madrid, MC Murcia, NC Navarra, PV País Vasco, RI La Rioja, VC Comunitat Valenciana, CE Ceuta, ML Melilla; sus festivos van como fin de semana en el menú).',
  parameters: {
    type: 'object',
    properties: {
      facts: {
        type: 'array',
        description: 'Hechos a guardar. Cada uno con key + value.',
        items: {
          type: 'object',
          properties: {
            key: { type: 'string', description: 'Clave canónica.' },
            value: {
              description: 'Valor en el formato correcto para la clave (array, número, string, etc).',
            },
            confidence: {
              type: 'number',
              description: 'Opcional. 0..1. Default 0.8 (inferido). Usa 1 si el usuario lo pidió explícitamente ("recuerda que…", "ya no…") o corrige un dato guardado.',
            },
            remove: {
              type: 'array',
              items: { type: 'string' },
              description: 'Solo para listas: elementos a QUITAR ("ya no me disgusta el vacuno" → key dislikes, value [], remove ["vacuno"]).',
            },
            replace: {
              type: 'boolean',
              description: 'Solo para listas: true si el usuario quiere rehacer la lista entera. Por defecto lo que pasas en value se AÑADE a lo que ya hay.',
            },
          },
          required: ['key', 'value'],
        },
      },
    },
    required: ['facts'],
  },
  async handler(
    params: { facts: MemoryFactInput[] },
    ctx: SkillContext,
  ): Promise<SkillResult> {
    const { userId } = ctx
    // Over WhatsApp health data is never stored (PRO-24): drop those facts
    // and point to the web profile.
    // PRO-1041: the allergies among them go to the web link, already marked.
    const saidAllergies = params.facts
      .filter((f) => f.key === 'restrictions')
      .flatMap((f) => (Array.isArray(f.value) ? f.value : [f.value]))
      .filter((v): v is string => typeof v === 'string')
    // PRO-1305 (D-1025): an allergy said in the chat (web or WhatsApp) goes
    // through the chat's permission: saved with the code's notice, or the
    // one-time question; «ya no…» deletes it. The rest of the facts go on.
    let allergyNote = ''
    if (params.facts.some((f) => f.key === 'restrictions')) {
      const removed = params.facts
        .filter((f) => f.key === 'restrictions')
        .flatMap((f) => (Array.isArray((f as { remove?: unknown }).remove) ? ((f as { remove?: unknown[] }).remove as unknown[]) : []))
      const notes = [
        saidAllergies.length ? await noteChatAllergies(ctx, saidAllergies) : null,
        removed.length ? await deleteChatAllergies(ctx, removed) : null,
      ]
      if (notes.some((n) => n !== null)) {
        allergyNote = notes.filter(Boolean).join(' ')
        params = { facts: params.facts.filter((f) => f.key !== 'restrictions') }
        if (params.facts.length === 0) return { data: null, summary: allergyNote, uiHint: 'text' }
      }
    }
    if (ctx.channel === 'whatsapp' && params.facts.some((f) => isHealthMemoryKey(f.key))) {
      params = { facts: params.facts.filter((f) => !isHealthMemoryKey(f.key)) }
      if (params.facts.length === 0) {
        return { data: null, summary: [allergyNote, !allergyNote && saidAllergies.length ? saidAllergyReply(saidAllergies, 'whatsapp') : whatsappHealthReply(ctx)].filter(Boolean).join(' '), uiHint: 'text' }
      }
    }
    // PRO-201: what the household doesn't eat by diet («vegetariano», «sin
    // alcohol», «sin cerdo») is a restriction, not a taste or a note — when it
    // can be written (not WhatsApp, with the consent); otherwise the facts stay
    // as they came and the menu still reads the dislikes.
    if (ctx.channel !== 'whatsapp') {
      const diet = divertDietFacts(params.facts)
      if (diet.diverted.length > 0 && (await hasHealthConsent(userId))) params = { facts: diet.facts }
    }
    const { setMemoryBatch, getMemoryForUser, UnknownMemoryKeyError, MemoryValueValidationError, HealthConsentRequiredError } = await import('../userMemoryStore.js')
    const current = await getMemoryForUser(userId).catch(() => ({}))
    const { facts: mergedSaid, keptManual } = mergeMemoryFacts(current as Record<string, { value: unknown; source?: string }>, params.facts)
    // PRO-1381: a minor's name never goes to the memory, only an alias («la mayor»).
    const minors = aliasMinorNames(mergedSaid.map((f) => f.value), ctx.said)
    const merged = mergedSaid.map((f, i) => ({ ...f, value: minors.value[i] }))
    if (merged.length === 0) {
      return {
        data: null,
        summary: `No he cambiado nada: ${keptManual.join(', ')} lo puso el usuario a mano; si quiere cambiarlo, que te lo diga expresamente.`,
        uiHint: 'text',
      }
    }
    // Forward as a single transaction so a partial failure rolls back.
    try {
      // The skill writes source='inferred'; mergeMemoryFacts keeps what the
      // user set by hand unless they asked for the change (confidence 1).
      // PRO-316: the ficha gets it too, with where it was said.
      const signal = ctx.channel === 'whatsapp' ? 'whatsapp' : ctx.channel === 'voice' ? 'voice' : ctx.channel === 'onboarding' ? 'onboarding' : 'chat'
      // PRO-201: allergies and diet are never deduced: the person said them
      // («Lo dijiste tú» in «Tu ficha»), out of the sign-up.
      const facts = ctx.channel === 'onboarding' ? merged : merged.map((f) => (f.key === 'restrictions' ? { ...f, source: 'manual' as const } : f))
      await setMemoryBatch(userId, facts, 'inferred', { signal })
    } catch (err) {
      if (err instanceof HealthConsentRequiredError) {
        return {
          data: null,
          summary:
            err.code === 'RELIGION_CONSENT_REQUIRED'
              ? RELIGION_CONSENT_SKILL_REPLY
              : saidAllergies.length
                ? saidAllergyReply(saidAllergies, ctx.channel)
                : HEALTH_CONSENT_SKILL_REPLY,
          uiHint: 'text',
        }
      }
      if (err instanceof UnknownMemoryKeyError) {
        return {
          data: null,
          summary: `No conozco la clave "${err.message.split(':').pop()?.trim()}", no la he guardado.`,
          uiHint: 'text',
        }
      }
      if (err instanceof MemoryValueValidationError) {
        return {
          data: null,
          summary: `No he podido guardar ${err.key}: ${err.reason}.`,
          uiHint: 'text',
        }
      }
      throw err
    }
    const keys = merged.map((f) => f.key).join(', ')
    const kept = keptManual.length ? ` No he tocado ${keptManual.join(', ')}: lo puso el usuario a mano.` : ''
    return {
      data: { updated: merged.length },
      summary: `Apuntado. (${keys})${kept}${allergyNote ? ` ${allergyNote}` : ''}${minorAliasNote(minors.swapped)}`,
      uiHint: 'confirmation',
    }
  },
}

// ─── Exports ────────────────────────────────────────────────

// ─── import_recipe_from_url ─────────────────────────────────────
// "Guárdame esta receta: <enlace>" — same extractor + persist path as the
// /recipes "Importar desde enlace" flow (services/recipeImport.ts). Shines
// on WhatsApp, where sharing a YouTube/blog link is the natural gesture.
export const importRecipeFromUrlSkill: SkillDefinition = {
  name: 'import_recipe_from_url',
  description:
    'Importa una receta desde un enlace (video de YouTube, articulo/blog de cocina o post publico de Instagram/TikTok) y la guarda en las recetas del usuario. Usala cuando el usuario comparta o pegue un enlace de una receta o pida "guardame esta receta". Tarda unos segundos. Devuelve el id y el nombre de la receta guardada. Lee el texto (subtitulos, descripcion o pie del post), nunca el video en si; no lee Facebook, X/Twitter, Pinterest, Threads ni Vimeo: no ofrezcas pegar enlaces de esas redes. Si falla, dice el motivo en una frase y que si funciona: pasalo tal cual.',
  parameters: {
    type: 'object',
    properties: {
      url: { type: 'string', description: 'URL completa (http/https) de la receta' },
    },
    required: ['url'],
  },
  handler: async (params: { url?: string }, ctx: SkillContext): Promise<SkillResult> => {
    const url = typeof params.url === 'string' ? params.url.trim() : ''
    if (!/^https?:\/\/\S+$/i.test(url)) {
      return { data: null, summary: 'La URL no es valida. Pide al usuario el enlace completo.', uiHint: 'text' }
    }
    // PRO-1301: a network the import doesn't read is said up front, without trying.
    const network = unsupportedNetwork(url)
    if (network) {
      return { data: null, summary: `No se ha guardado nada. Responde al usuario con esto, tal cual: «${unsupportedNetworkReply(network)}»`, uiHint: 'text' }
    }
    try {
      const saved = await importRecipeFromUrl(url, ctx.userId)
      const review = saved.warnings.length > 0
        ? ` Algunos ingredientes no se reconocieron del todo: sugiere revisarla en la app.`
        : ''
      return {
        data: { recipeId: saved.recipeId, name: saved.name },
        summary: `Receta «${untrustedText(saved.name, 80)}» guardada en las recetas del usuario (id ${saved.recipeId}).${review}`,
        uiHint: 'recipe',
      }
    } catch (err: any) {
      if (err instanceof NotARecipeError) {
        return { data: null, summary: `El enlace no parece contener una receta cocinable: «${untrustedText(err.reason, 160)}». Si quiere guardar otra: ${IMPORT_WORKS}`, uiHint: 'text' }
      }
      // PRO-1301: the motive in one sentence and what does work (a screenshot
      // among them: the photo import reads it, and a WhatsApp photo right after
      // takes this link as its source, whatsapp/photoSource.ts, which looks for
      // the screenshot message kept in brackets).
      const reason = importFailureReason(err)
      if (reason) {
        return {
          data: null,
          summary: `No se ha guardado nada [${err.message}]. Responde al usuario con esto, tal cual, sin añadir otra causa: «${importFailureReply(reason)}»`,
          uiHint: 'text',
        }
      }
      throw err
    }
  },
}

export const skills: SkillDefinition[] = [
  getTodaysMenu,
  getWeeklyMenu,
  getRecipeDetails,
  getWeeklyNutrition,
  suggestRecipes,
  searchRecipes,
  generateWeeklyMenu,
  completeOnboarding,
  swapMeal,
  toggleFavorite,
  markMealEaten,
  createRecipe,
  recipeVariation,
  nutritionAdvice,
  // Expansion 1–13:
  getPantryStock,
  markInStock,
  checkShoppingItem,
  getMyRecipes,
  getMenuHistory,
  scaleRecipeSkill,
  evaluateFoodHealth,
  suggestSubstitution,
  getVarietyScore,
  getEatingWindow,
  getWeekBalance,
  cookWithWhatIHave,
  startCookingMode,
  setTimer,
  cookingStep,
  // Improvements 2026-05:
  editRecipe,
  changeRecipeIngredients,
  updateHousehold,
  addRecipeToMine,
  updateMemory,
  // WhatsApp channel 2026-10:
  importRecipeFromUrlSkill,
  // UI parity (everything the app can do, from chat) — appSkills.ts:
  ...appSkills,
  // Compra en mis tiendas (specs/shop-orders.md) — shopOrderSkills.ts:
  ...shopOrderSkills,
  // Cómo cocina el hogar (PRO-217) — householdHabitsSkills.ts:
  ...householdHabitsSkills,
  // Mimo habla de la ficha (PRO-319, specs/household-profile.md) — fichaSkills.ts:
  ...fichaSkills,
  // PRO-1305: borrar una alergia o retirar el permiso desde el chat.
  ...chatAllergySkills,
  // «Afina tu menú»: ver y quitar valoraciones (PRO-297) — tasteSkills.ts:
  ...tasteSkills,
  // Comidas fijas (PRO-218, specs/menus.md):
  ...fixedMealSkills,
  // PRO-223: «mañana me llevo táper».
  ...taperSkills,
  // «Semana tipo» por Mimo (D-182 fase 3, specs/advisor.md):
  ...weekTypeSkills,
  // Menú del cole (PRO-224, specs/menus.md):
  ...schoolMenuSkills,
  // PRO-228: «Sí, mételo» al repaso mensual del congelador.
  ...freezerSkills,
  // PRO-1046: el día de lote («el domingo hacemos batch para lunes a jueves»).
  ...batchDaySkills,
  // PRO-1035: los platos de la semana, mirados para la ración del bebé.
  ...babyMenuSkills,
  // La receta del día (PRO-1099, specs/recipe-of-the-day.md):
  ...recipeOfTheDaySkills,
  // PRO-1301: la hora del menú del día y de la pregunta de la cena.
  ...alertTimeSkills,
]

/**
 * Convert skills to Anthropic tool definitions format.
 */
/**
 * Tools the model can use on a channel. Hiding what doesn't apply makes the
 * choice easier (64 tools on 2026-10-11): the in-app cooking controls don't
 * exist on WhatsApp, and complete_onboarding only matters during the
 * WhatsApp-first sign-up.
 */
const HIDDEN_ON_WHATSAPP = new Set(['set_timer', 'cooking_step'])

export interface ToolsForOptions {
  mode?: string
  onboarding?: boolean
  /**
   * PRO-392: this turn's tools (`selectToolGroups` in toolGroups.ts). Without
   * it, every tool of the channel (scripts, the battery's «before» run), and
   * no `more_tools`.
   */
  only?: ReadonlySet<string>
}

export function toolsFor(opts: ToolsForOptions = {}): SkillDefinition[] {
  // PRO-392: `more_tools` (loads another group) exists only with a selection.
  const pool = opts.only ? [...skills, moreToolsSkill] : skills
  return pool.filter((skill) => {
    if (opts.only && !opts.only.has(skill.name)) return false
    if (skill.name === 'complete_onboarding') return opts.onboarding === true
    if (opts.mode === 'whatsapp' && HIDDEN_ON_WHATSAPP.has(skill.name)) return false
    return true
  })
}

export function getToolDefinitions(opts: ToolsForOptions = {}): Array<{
  name: string
  description: string
  input_schema: Record<string, any>
}> {
  return toolsFor(opts).map(skill => ({
    name: skill.name,
    description: skill.description,
    input_schema: skill.parameters,
  }))
}
