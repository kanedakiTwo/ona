/**
 * Notification scheduler — the heartbeat that turns "ingredient X
 * needs prep Y" into "fire a push 24h before the recipe lands in
 * the user's slot".
 *
 * Two pieces:
 *
 *   - `enqueuePrepAlertsForMenu(menuId)` — walks a menu, crosses every
 *     slot's recipe ingredients with their `prep_requirements`, filters
 *     by the user's `user_memories.prep_habits` (opt-in: alert fires
 *     only when the user has a habit keyword that matches the method),
 *     and INSERTs schedule rows. Idempotent via the `dedup_key` unique
 *     constraint — re-running after a swap_meal is safe.
 *
 *   - `tickScheduler()` — periodic poll (every 5 min) that picks up any
 *     `pending` row whose `fire_at` has elapsed, sends it by ONE channel
 *     (WhatsApp, or the phone notification without it or as its fallback;
 *     PRO-234, `notifications/channels.ts`), and marks it sent / failed.
 *
 * The tick also sends the waitlist invitation reminder (PRO-97,
 * `sendWaitlistInviteRemindersIfDue`, once an hour).
 *
 * The interval kicks off at API boot from `index.ts` via `startScheduler`.
 * In dev it logs once per tick so we can see it's alive.
 */

import { and, desc, eq, inArray, isNotNull, lte, sql } from 'drizzle-orm'
import { db, pool } from '../db/connection.js'
import { addDays, madridWallTimeUtc } from './madridTime.js'
import {
  menus,
  recipes,
  recipeIngredients,
  ingredients,
  notificationSchedule,
  userMemories,
} from '../db/schema.js'
import {
  alertKindOn,
  habitTurnsOn,
  isTaperVariant,
  PREP_METHOD_HOURS_BEFORE,
  THAW_CONDITIONAL_TEXT,
  thawIsConditional,
  type PrepMethod,
  type Meal,
} from '@ona/shared'
import { deliverAlertOverWhatsApp, prepAlertsMayGo, runProactiveTick, whatsAppAlertState } from './whatsapp/outbound.js'
import { deliverAlertOverTelegram, telegramAvisoLink } from './telegram/avisos.js'
import { runDailyReviewIfDue } from './whatsapp/reviewer.js'
import { runProfileRefinerIfDue } from './profile/refiner.js'
import { runWeeklyPlannerIfDue } from './menuPlannerWeekly.js'
import { runWeeklyAutoplanIfDue } from './weeklyAutoplan.js'
import { sendAutoplanNoticesIfDue } from './autoplanNotice.js'
import { recordPendingReferralRewardsIfDue } from './referralRewards.js'
import { purgeOldUsageEventsIfDue } from './usageEvents.js'
import { runFeatureUsagePassIfDue } from './featureUsage.js'
import { CHAT_RETENTION_DAYS, purgeOldChatMessagesIfDue } from './chatMessages.js'
import { sendWaitlistInviteRemindersIfDue } from './waitlistInvites.js'
import { WAITLIST_RETENTION_DATE, purgeWaitlistPersonalDataIfDue } from './waitlistRetention.js'
import { isOnFreePlan } from './accountAccess.js'
import { cooksOfWeek } from './cookToday.js'
import { sendTrialEndingEmailsIfDue } from './trialEmails.js'
import { sendFounderOffersIfDue } from './founderOffer.js'
import { sendChargeNoticesIfDue } from './chargeNotice.js'
import { rotatePlanGrantsIfDue } from './planGrants.js'
import { logEntriesFor, planMoment, type DeliveryResult } from './notifications/budget.js'
import { budgetKeyFor, loadFullBudgetState, recordNotices } from './notifications/budgetStore.js'
import { awakeFireAt, isAwakeInstant } from './notifications/hours.js'
import { loadUserAlertPrefs } from './notifications/alertPrefs.js'
import { channelsFor, deliverInOrder, pushOutcome, type WhatsAppAlertState } from './notifications/channels.js'

// ─── Habit → method matcher ─────────────────────────────────────
//
// Opt-in policy: a prep alert ONLY fires when the user's prep_habits
// contains a keyword that triggers the corresponding method. Without
// any habit, the scheduler stays silent — we don't pester users about
// defrosting boquerones if they buy them fresh.
//
// Adding a habit is a 1-line change here. The system prompt for
// `update_memory` already nudges the model to write to prep_habits
// when it picks up phrases like "siempre congelo el pescado".
const HABIT_KEYWORDS_BY_METHOD: Record<PrepMethod, RegExp> = {
  thaw_24h: /congel|descongel/i,
  thaw_48h: /congel|descongel/i,
  soak_overnight: /remoj|noche antes/i,
  soak_30min: /remoj/i,
  temper_30min: /tempero|atempero|fuera\s+de\s+la\s+nevera/i,
  marinate_2h: /marino|marinad/i,
  marinate_overnight: /marino|marinad/i,
  dough_rise_overnight: /masa|levado|fermenta/i,
}

const isThaw = (method: PrepMethod) => method === 'thaw_24h' || method === 'thaw_48h'

/** PRO-1303: a habit in the negative («no congelamos nada») turns nothing on. */
export function habitMatches(method: PrepMethod, habits: readonly string[]): boolean {
  const re = HABIT_KEYWORDS_BY_METHOD[method]
  return habits.some((h) => habitTurnsOn(h, re))
}

// ─── Cook-time resolver ─────────────────────────────────────────
//
// Spanish defaults until / unless the user has set meal_times in their
// memory. The scheduler is HOUR-resolution — minute precision adds
// complexity for negligible UX value at this stage.
const DEFAULT_MEAL_HOUR: Record<Meal, number> = {
  breakfast: 9,
  lunch: 14,
  snack: 17,
  dinner: 21,
}

/**
 * When the user sits down to `meal` on day `dayIndex` of the week starting
 * `weekStart` (YYYY-MM-DD), as a UTC instant. Meal times are Spanish wall
 * clock; the server runs in UTC, so this used to fire alerts 1–2 h late.
 */
export function resolveCookAt(
  weekStart: string,
  dayIndex: number,
  meal: Meal,
  mealTimes: Partial<Record<Meal, string>>,
): Date {
  const isoDate = addDays(weekStart.slice(0, 10), dayIndex)
  const t = mealTimes[meal]
  if (t && /^[0-2]\d:\d\d$/.test(t)) {
    const [h, m] = t.split(':').map(Number)
    return madridWallTimeUtc(isoDate, h, m)
  }
  return madridWallTimeUtc(isoDate, DEFAULT_MEAL_HOUR[meal], 0)
}

// ─── Enqueue prep alerts for a whole menu ──────────────────────

interface SlotEntry {
  dayIndex: number
  meal: Meal
  recipeId: string
}

function flattenMenuSlots(days: unknown): SlotEntry[] {
  if (!Array.isArray(days)) return []
  const out: SlotEntry[] = []
  for (let i = 0; i < days.length; i += 1) {
    const day = days[i] as Record<string, unknown> | undefined
    if (!day) continue
    for (const [meal, slot] of Object.entries(day)) {
      if (!slot || typeof slot !== 'object') continue
      const s = slot as { dishes?: unknown[] }
      if (!Array.isArray(s.dishes)) continue
      for (const dish of s.dishes) {
        if (!dish || typeof dish !== 'object') continue
        const d = dish as { kind?: string; recipeId?: string; variant?: string }
        if (d.kind !== 'recipe') continue
        // Skip leftover dishes — they share the source's prep alerts.
        // …and freezer tápers (PRO-82): nothing to prepare.
        if (d.variant === 'leftover' || isTaperVariant(d.variant)) continue
        if (typeof d.recipeId === 'string' && d.recipeId.length > 0) {
          out.push({ dayIndex: i, meal: meal as Meal, recipeId: d.recipeId })
        }
      }
    }
  }
  return out
}

interface PrepIngredient {
  recipeId: string
  ingredientId: string
  ingredientName: string
  prepRequirements: { method: PrepMethod; notes?: string } | null
}

async function loadPrepIngredientsForRecipes(
  recipeIds: string[],
): Promise<PrepIngredient[]> {
  if (recipeIds.length === 0) return []
  const rows = await db
    .select({
      recipeId: recipeIngredients.recipeId,
      ingredientId: recipeIngredients.ingredientId,
      ingredientName: ingredients.name,
      prepRequirements: ingredients.prepRequirements,
    })
    .from(recipeIngredients)
    .innerJoin(ingredients, eq(recipeIngredients.ingredientId, ingredients.id))
    .where(
      and(
        inArray(recipeIngredients.recipeId, recipeIds),
        isNotNull(ingredients.prepRequirements),
      ),
    )
  return rows as PrepIngredient[]
}

async function loadUserHabits(userId: string): Promise<{
  habits: readonly string[]
  mealTimes: Partial<Record<Meal, string>>
}> {
  const rows = await db
    .select({ key: userMemories.key, value: userMemories.value })
    .from(userMemories)
    .where(eq(userMemories.userId, userId))
  let habits: readonly string[] = []
  let mealTimes: Partial<Record<Meal, string>> = {}
  for (const r of rows) {
    if (r.key === 'prep_habits' && Array.isArray(r.value)) {
      habits = (r.value as unknown[]).filter((x): x is string => typeof x === 'string')
    } else if (r.key === 'meal_times' && r.value && typeof r.value === 'object') {
      mealTimes = r.value as Partial<Record<Meal, string>>
    }
  }
  return { habits, mealTimes }
}

export interface EnqueueResult {
  inserted: number
  skipped: number
}

// ─── Recipe «preparativos con antelación» (PRO-220, D-069) ─────────

/**
 * Priority of every prep alert in the weekly cap (PRO-215, D-069): 1 = what
 * can't be fixed if forgotten (thaw, soak, temper, start cooking). Carried in
 * the row's payload (`payload.priority`) for the cap to read.
 */
export const PREP_ALERT_PRIORITY = 1

/** A late pick still gets its alert only for short preps (≤ 3 h) with at least half the time left. */
export const LATE_PREP_MAX_HOURS = 3

export interface RecipePrepPlan {
  fireAt: Date
  /** The dish was picked with less notice than the prep needs: send now. */
  late: boolean
}

/**
 * Pure: when the alert for a prep of `hoursBefore` goes out for a meal at
 * `cookAt`. Never in the past: if its time already went by, it goes out now
 * when there's still time (short preps, half the time left — «Para la cena:
 * saca ya el filete»), otherwise nothing (a 10 h soak picked at 13:00 for a
 * 14:30 meal).
 */
export function planRecipePrep(cookAt: Date, hoursBefore: number, now: Date): RecipePrepPlan | null {
  const leadMs = hoursBefore * 3_600_000
  const fireAt = new Date(cookAt.getTime() - leadMs)
  if (fireAt.getTime() > now.getTime()) return { fireAt, late: false }
  const leftMs = cookAt.getTime() - now.getTime()
  if (leftMs <= 0) return null
  if (hoursBefore <= LATE_PREP_MAX_HOURS && leftMs >= leadMs / 2) return { fireAt: now, late: true }
  return null
}

const MEAL_ES: Record<Meal, string> = { breakfast: 'el desayuno', lunch: 'la comida', snack: 'la merienda', dinner: 'la cena' }
const DAY_ES = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)
const noDot = (s: string) => s.trim().replace(/[.。]+$/, '')

/** Pure: the alert's words. */
export function recipePrepCopy(p: {
  text: string
  meal: Meal
  dayIndex: number
  recipeName: string
  late: boolean
}): { title: string; body: string } {
  if (p.late) {
    return { title: `Para ${MEAL_ES[p.meal]}: ${lowerFirst(noDot(p.text))}`, body: `Hazlo ya, que aún da tiempo (${p.recipeName}).` }
  }
  return { title: `Acuérdate: ${noDot(p.text)}`, body: `Para ${MEAL_ES[p.meal]} del ${DAY_ES[p.dayIndex] ?? 'día'}: ${p.recipeName}.` }
}

/** `menu:<id>:day:<n>:meal:<m>:recipe:<recipeId>:prep:<i>` */
export function recipePrepKey(menuId: string, dayIndex: number, meal: string, recipeId: string, i: number): string {
  return `menu:${menuId}:day:${dayIndex}:meal:${meal}:recipe:${recipeId}:prep:${i}`
}

export function parseRecipePrepKey(key: string): { menuId: string; dayIndex: number; meal: string; recipeId: string } | null {
  const m = /^menu:([0-9a-f-]{36}):day:(\d):meal:([a-z]+):recipe:([0-9a-f-]{36}):prep:\d+$/i.exec(key)
  if (!m) return null
  return { menuId: m[1], dayIndex: Number(m[2]), meal: m[3], recipeId: m[4] }
}

interface RecipePrepRow {
  id: string
  name: string
  advancePrep: Array<{ text: string; hoursBefore: number }> | null
}

async function loadRecipePreps(recipeIds: string[]): Promise<Map<string, RecipePrepRow>> {
  if (recipeIds.length === 0) return new Map()
  const rows = await db
    .select({ id: recipes.id, name: recipes.name, advancePrep: recipes.advancePrep })
    .from(recipes)
    .where(inArray(recipes.id, recipeIds))
  return new Map(rows.filter((r) => Array.isArray(r.advancePrep) && r.advancePrep.length > 0).map((r) => [r.id, r as RecipePrepRow]))
}

async function insertAlert(values: typeof notificationSchedule.$inferInsert): Promise<boolean> {
  try {
    await db.insert(notificationSchedule).values(values)
    return true
  } catch (err: any) {
    // 23505 = unique_violation on dedupKey. Idempotency by design.
    if (err?.code !== '23505') throw err
    return false
  }
}

export async function enqueuePrepAlertsForMenu(
  menuId: string,
  now: Date = new Date(),
): Promise<EnqueueResult> {
  const [menu] = await db.select().from(menus).where(eq(menus.id, menuId)).limit(1)
  if (!menu) return { inserted: 0, skipped: 0 }

  const { habits, mealTimes } = await loadUserHabits(menu.userId)
  const slots = flattenMenuSlots(menu.days)
  const recipeIds = Array.from(new Set(slots.map((s) => s.recipeId)))
  const weekStart = String(menu.weekStart)

  let inserted = 0
  let skipped = 0
  // PRO-230: «hoy cocina Pablo» — that day's alerts go to whoever cooks.
  const cooks = menu.householdId ? await cooksOfWeek(menu.householdId, weekStart) : new Map<number, string>()

  // PRO-220: the recipe's own «preparativos con antelación» — no prep habits
  // needed, they belong to the recipe, not to the household.
  const recipePreps = await loadRecipePreps(recipeIds)
  for (const slot of slots) {
    const r = recipePreps.get(slot.recipeId)
    if (!r?.advancePrep) continue
    const cookAt = resolveCookAt(weekStart, slot.dayIndex, slot.meal, mealTimes)
    for (let k = 0; k < r.advancePrep.length; k += 1) {
      const prep = r.advancePrep[k]
      const plan = planRecipePrep(cookAt, prep.hoursBefore, now)
      if (!plan) {
        skipped += 1
        continue
      }
      const dedupKey = recipePrepKey(menuId, slot.dayIndex, slot.meal, slot.recipeId, k)
      const copy = recipePrepCopy({ text: prep.text, meal: slot.meal, dayIndex: slot.dayIndex, recipeName: r.name, late: plan.late })
      const ok = await insertAlert({
        userId: cooks.get(slot.dayIndex) ?? menu.userId,
        dedupKey,
        fireAt: plan.fireAt,
        payload: { ...copy, url: `/menu?day=${slot.dayIndex}`, tag: dedupKey, priority: PREP_ALERT_PRIORITY },
        status: 'pending',
      })
      if (ok) inserted += 1
      else skipped += 1
    }
  }

  if (habits.length === 0) {
    // Ingredient-based alerts stay opt-in: no habit → none of them. The user
    // can grow into the feature by telling the assistant about their habits.
    return { inserted, skipped }
  }

  const prepIngs = await loadPrepIngredientsForRecipes(recipeIds)
  const recipeNames = await loadRecipeNames([...new Set(prepIngs.map((p) => p.recipeId))])

  // Build a recipeId → list of prep-bearing ingredients.
  const byRecipe = new Map<string, PrepIngredient[]>()
  for (const p of prepIngs) {
    if (!p.prepRequirements) continue
    // A recipe with its own preparativos already says what to soak, temper or
    // marinate; from its ingredients only thawing is still asked (PRO-220).
    if (recipePreps.has(p.recipeId) && !p.prepRequirements.method.startsWith('thaw_')) continue
    const list = byRecipe.get(p.recipeId) ?? []
    list.push(p)
    byRecipe.set(p.recipeId, list)
  }

  for (const slot of slots) {
    const ings = byRecipe.get(slot.recipeId) ?? []
    if (ings.length === 0) continue

    const cookAt = resolveCookAt(weekStart, slot.dayIndex, slot.meal, mealTimes)

    for (const ing of ings) {
      const req = ing.prepRequirements!
      if (!habitMatches(req.method, habits)) {
        skipped += 1
        continue
      }
      const hoursBefore = PREP_METHOD_HOURS_BEFORE[req.method]
      // PRO-236: never between 22:30 and 08:00 — a prep alert can't come
      // late, so it moves to the evening before (or, if that has passed,
      // the next 08:00 still before the meal).
      const fireAt = awakeFireAt(new Date(cookAt.getTime() - hoursBefore * 60 * 60 * 1000), now, cookAt)
      if (!fireAt || fireAt <= now) {
        skipped += 1
        continue
      }

      const dedupKey = `menu:${menuId}:day:${slot.dayIndex}:meal:${slot.meal}:ing:${ing.ingredientId}:method:${req.method}`
      const { title, body } = ingredientPrepCopy({
        ingredientName: ing.ingredientName,
        method: req.method,
        notes: req.notes,
        // PRO-221: a household that freezes only «a veces» gets the conditional text.
        conditional: isThaw(req.method) && thawIsConditional(habits),
        meal: slot.meal,
        dayIndex: slot.dayIndex,
        recipeName: recipeNames.get(slot.recipeId) ?? null,
      })

      const ok = await insertAlert({
        userId: cooks.get(slot.dayIndex) ?? menu.userId,
        dedupKey,
        fireAt,
        payload: { title, body, url: `/menu?day=${slot.dayIndex}`, tag: dedupKey, priority: PREP_ALERT_PRIORITY },
        status: 'pending',
      })
      if (ok) inserted += 1
      else skipped += 1
    }
  }

  return { inserted, skipped }
}

async function loadRecipeNames(recipeIds: string[]): Promise<Map<string, string>> {
  if (recipeIds.length === 0) return new Map()
  const rows = await db.select({ id: recipes.id, name: recipes.name }).from(recipes).where(inArray(recipes.id, recipeIds))
  return new Map(rows.map((r) => [r.id, r.name]))
}

/**
 * Pure: the words of an ingredient's prep alert. PRO-1303: it said «… para
 * la cena del día 4» for every meal (a Thursday lunch too) and «Sácalo del
 * congelador 24 h antes» on the day it had to come out; now the meal, the
 * weekday and the dish, like the recipe's own preparativos.
 */
export function ingredientPrepCopy(p: {
  ingredientName: string
  method: PrepMethod
  notes?: string | null
  conditional: boolean
  meal: Meal
  dayIndex: number
  recipeName: string | null
}): { title: string; body: string } {
  const what = p.conditional ? THAW_CONDITIONAL_TEXT : p.notes?.trim() || `${describeMethod(p.method)}.`
  const forWhat = `Para ${MEAL_ES[p.meal]} del ${DAY_ES[p.dayIndex] ?? 'día'}${p.recipeName ? `: ${p.recipeName}` : ''}.`
  return { title: `Acuérdate: ${p.ingredientName}`, body: `${noDot(what)}. ${forWhat}` }
}

function describeMethod(method: PrepMethod): string {
  switch (method) {
    case 'thaw_24h':
      return 'Sácalo hoy del congelador y déjalo en la nevera'
    case 'thaw_48h':
      return 'Sácalo hoy del congelador y déjalo en la nevera: necesita dos días'
    case 'soak_overnight':
      return 'Déjalo en remojo toda la noche'
    case 'soak_30min':
      return 'Déjalo en remojo 30 minutos antes'
    case 'temper_30min':
      return 'Sácalo de la nevera 30 min antes'
    case 'marinate_2h':
      return 'Empieza a marinarlo unas 2 h antes'
    case 'marinate_overnight':
      return 'Déjalo marinando toda la noche'
    case 'dough_rise_overnight':
      return 'Empieza la masa la noche antes'
    default:
      return 'Prepara con antelación'
  }
}

/** Idempotent: wipes pending alerts for a menu so the caller can re-enqueue
 *  cleanly after the menu was changed (e.g. swap_meal). Already-sent rows
 *  are kept for audit.
 */
export async function clearPendingForMenu(menuId: string): Promise<number> {
  const r = await db
    .delete(notificationSchedule)
    .where(
      and(
        eq(notificationSchedule.status, 'pending'),
        sql`${notificationSchedule.payload}->>'tag' LIKE ${`menu:${menuId}:%`}`,
      ),
    )
    .returning({ id: notificationSchedule.id })
  return r.length
}

// ─── Is a prep alert still true? ────────────────────────────────
//
// Alerts are written when a menu is generated, but the menu keeps changing:
// the week gets regenerated (a new menu row), a day is marked "sin cocinar",
// a dish is moved, noted or swapped through the assistant's REST paths. Only
// the legacy swap route re-enqueued, so on 2026-10-10/11 Miguel got "sácalo
// a la nevera: atún / costillas" for dishes no longer in his menu. Rather than
// chasing every mutation path, each prep alert is checked against the menu as
// it is right before it goes out, and cancelled when it no longer applies.

export interface PrepKey {
  menuId: string
  dayIndex: number
  meal: string
  ingredientId: string
}

/** `menu:<menuId>:day:<n>:meal:<m>:ing:<ingredientId>:method:<x>` → parts; null for other alerts. */
export function parsePrepKey(key: string): PrepKey | null {
  const m = /^menu:([0-9a-f-]{36}):day:(\d):meal:([a-z]+):ing:([0-9a-f-]{36}):method:/i.exec(key)
  if (!m) return null
  return { menuId: m[1], dayIndex: Number(m[2]), meal: m[3], ingredientId: m[4] }
}

/** Pure: why a prep alert no longer applies to the current menu, or null if it still does. */
export function prepAlertStaleReason(
  key: PrepKey,
  current: {
    /** The newest menu for that week and household/user, or null if none. */
    latestMenuId: string | null
    days: unknown
    skippedDays: readonly number[]
    /** Recipes (among the slot's) that use the alert's ingredient. */
    recipeIdsWithIngredient: ReadonlySet<string>
  },
): string | null {
  if (!current.latestMenuId) return 'el menú ya no existe'
  if (current.latestMenuId !== key.menuId) return 'el menú de esa semana se ha vuelto a generar'
  if (current.skippedDays.includes(key.dayIndex)) return 'ese día está marcado sin cocinar'
  const slot = flattenMenuSlots(current.days).filter((x) => x.dayIndex === key.dayIndex && x.meal === key.meal)
  if (!slot.some((x) => current.recipeIdsWithIngredient.has(x.recipeId))) return 'ese plato ya no está en el menú'
  return null
}

/** Loads the current state for `prepAlertStaleReason`. Null for non-prep alerts. */
export async function prepAlertStaleReasonFor(dedupKey: string): Promise<string | null> {
  const recipeKey = parseRecipePrepKey(dedupKey)
  const key: PrepKey | null = recipeKey
    ? { menuId: recipeKey.menuId, dayIndex: recipeKey.dayIndex, meal: recipeKey.meal, ingredientId: '' }
    : parsePrepKey(dedupKey)
  if (!key) return null
  const [menu] = await db
    .select({ userId: menus.userId, householdId: menus.householdId, weekStart: menus.weekStart })
    .from(menus)
    .where(eq(menus.id, key.menuId))
    .limit(1)
  if (!menu) return 'el menú ya no existe'
  // Same rule as the shopping list: the newest menu of that week wins.
  const [latest] = await db
    .select({ id: menus.id, days: menus.days, skippedDays: menus.skippedDays })
    .from(menus)
    .where(
      and(
        eq(menus.weekStart, menu.weekStart),
        menu.householdId ? eq(menus.householdId, menu.householdId) : eq(menus.userId, menu.userId),
      ),
    )
    .orderBy(desc(menus.createdAt))
    .limit(1)
  const slotRecipeIds = latest
    ? flattenMenuSlots(latest.days)
        .filter((x) => x.dayIndex === key.dayIndex && x.meal === key.meal)
        .map((x) => x.recipeId)
    : []
  // PRO-220: a recipe's preparativo applies while that recipe is still in the slot.
  const withIngredient = recipeKey
    ? slotRecipeIds.filter((id) => id === recipeKey.recipeId).map((recipeId) => ({ recipeId }))
    : slotRecipeIds.length
    ? await db
        .select({ recipeId: recipeIngredients.recipeId })
        .from(recipeIngredients)
        .where(and(inArray(recipeIngredients.recipeId, slotRecipeIds), eq(recipeIngredients.ingredientId, key.ingredientId)))
    : []
  return prepAlertStaleReason(key, {
    latestMenuId: latest?.id ?? null,
    days: latest?.days ?? [],
    skippedDays: (latest?.skippedDays as number[] | undefined) ?? [],
    recipeIdsWithIngredient: new Set(withIngredient.map((r) => r.recipeId)),
  })
}

// ─── One moment of prep alerts (PRO-215) ────────────────────────

type AlertPayload = { title: string; body: string; url?: string; tag?: string }

/**
 * Pure: several alerts due at once → one notification. One alert stays as
 * it is; more become «Acuérdate: A y B» with one line per alert.
 */
export function mergeAlertPayloads(payloads: readonly AlertPayload[]): AlertPayload {
  if (payloads.length === 1) return payloads[0]
  const names = payloads.map((p) => p.title.replace(/^Acuérdate:\s*/i, '').trim())
  const unique = [...new Set(names)]
  const title = `Acuérdate: ${unique.length > 1 ? `${unique.slice(0, -1).join(', ')} y ${unique[unique.length - 1]}` : unique[0]}`
  const body = payloads.map((p, i) => `${names[i]}: ${p.body}`).join('\n')
  return { title, body, url: payloads[0].url, tag: payloads[0].tag }
}

/**
 * Pure: what the budget log records for a moment that went out (or not) by
 * one channel (PRO-215 + PRO-234). A phone notification sent as WhatsApp's
 * fallback is the same message: `ok`, one unit at most (the plan decides).
 */
export function prepMomentDelivery(r: { status: 'sent' | 'failed'; errorMessage: string | null }): DeliveryResult {
  if (r.status === 'sent') return 'ok'
  return r.errorMessage?.includes('outside-24h-window') ? 'outside-window' : 'error'
}

async function deliverPrepMoment(userId: string, rows: Array<typeof notificationSchedule.$inferSelect>, now: Date): Promise<void> {
  // PRO-234 (D-080): one channel. WhatsApp when linked with «avisos» on; the
  // phone notification only as its fallback, or as the channel when there is
  // no WhatsApp. PRO-237: switched off in «Avisos» → not sent anywhere.
  let waState: WhatsAppAlertState = 'none'
  let paused = false
  // PRO-313 (piece 3): «Avisos por Telegram» on → Telegram instead of WhatsApp.
  let telegram = false
  try {
    telegram = Boolean(await telegramAvisoLink(userId))
    waState = telegram ? 'none' : await whatsAppAlertState(userId, 'prep_alerts')
    if (!alertKindOn('prep_alerts', await loadUserAlertPrefs(userId))) waState = 'kind_off'
    // PRO-1303: 3 avisos of any kind unanswered on WhatsApp → all of them wait
    // (prep alerts too, on every channel) until the person answers or writes.
    else if (waState === 'ready') paused = !(await prepAlertsMayGo(userId, now))
  } catch (err) {
    console.warn('[notificationScheduler] whatsapp state failed (trying push):', err)
  }
  const channels = paused ? [] : channelsFor('prep_alerts', waState, telegram)
  if (channels.length === 0) {
    // Nothing goes out, so nothing is a candidate for the weekly budget.
    for (const row of rows) {
      await db
        .update(notificationSchedule)
        .set({ status: 'cancelled', errorMessage: paused ? 'cancelado al enviar: avisos en pausa' : 'cancelado al enviar: aviso apagado' })
        .where(eq(notificationSchedule.id, row.id))
    }
    return
  }

  const budgetKey = await budgetKeyFor(userId)
  const candidates = rows.map((row) => ({ kind: 'prep_alerts', row }))
  const plan = planMoment(candidates, await loadFullBudgetState(budgetKey, now, false))
  for (const c of plan.dropped) {
    await db
      .update(notificationSchedule)
      .set({ status: 'cancelled', errorMessage: 'tope semanal de avisos' })
      .where(eq(notificationSchedule.id, c.row.id))
  }
  let delivery: DeliveryResult | null = null
  let channel: 'push' | 'whatsapp' | 'telegram' | null = null
  if (plan.send.length > 0) {
    // PRO-215: the moment is one merged message; PRO-234: it tries WhatsApp,
    // then push only if WhatsApp failed. Either way it is ONE message and
    // spends at most one unit (decided above by the plan, not per channel).
    const payload = mergeAlertPayloads(plan.send.map((c) => c.row.payload))
    const result = await deliverInOrder(channels, {
      whatsapp: () => deliverAlertOverWhatsApp(userId, payload, now),
      telegram: () => deliverAlertOverTelegram(userId, payload, now),
      push: () => pushOutcome(userId, payload),
    })
    for (const c of plan.send) {
      await db
        .update(notificationSchedule)
        .set({ status: result.status, sentAt: new Date(), errorMessage: result.errorMessage })
        .where(eq(notificationSchedule.id, c.row.id))
    }
    delivery = prepMomentDelivery(result)
    channel = result.channel
  }
  await recordNotices({ budgetKey, userId, entries: logEntriesFor(plan, delivery), channel, now })
}

// ─── Tick ───────────────────────────────────────────────────────

/** App-wide key for the scheduler's Postgres advisory lock. */
export const SCHEDULER_LOCK_KEY = 4_206_101

/**
 * Run `fn` only if no other process holds the scheduler lock. Railway starts
 * the new container before stopping the old one, so during a deploy two
 * schedulers tick at once; without this, both send the same prep alert and
 * the same WhatsApp brief. Session-level lock on a dedicated connection:
 * released on unlock, or by Postgres if the process dies. Returns null when
 * another process is ticking.
 */
export async function withSchedulerLock<T>(
  fn: () => Promise<T>,
  p: { connect: () => Promise<{ query: (q: string, v: unknown[]) => Promise<{ rows: any[] }>; release: () => void }> } = pool,
): Promise<T | null> {
  const client = await p.connect()
  try {
    const { rows } = await client.query('SELECT pg_try_advisory_lock($1) AS locked', [SCHEDULER_LOCK_KEY])
    if (!rows[0]?.locked) return null
    try {
      return await fn()
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [SCHEDULER_LOCK_KEY]).catch(() => {})
    }
  } finally {
    client.release()
  }
}

export async function tickScheduler(): Promise<void> {
  const ran = await withSchedulerLock(() => tickOnce())
  if (ran === null) console.log('[notificationScheduler] another process holds the lock; skipping this tick')
}

async function tickOnce(): Promise<true> {
  const now = new Date()
  // PRO-236: between 22:30 and 08:00 (Madrid) due alerts wait for the morning.
  const due = !isAwakeInstant(now) ? [] : await db
    .select()
    .from(notificationSchedule)
    .where(
      and(
        eq(notificationSchedule.status, 'pending'),
        lte(notificationSchedule.fireAt, now),
      ),
    )

  // PRO-215: the alerts due for one person in this tick are one moment: one
  // merged message, by one channel (PRO-234), that spends at most one unit of
  // the weekly budget.
  const live = new Map<string, typeof due>()
  for (const row of due) {
    let stale: string | null = null
    try {
      stale = await prepAlertStaleReasonFor(row.dedupKey)
    } catch (err) {
      // A failed check must not swallow a real alert: send it as before.
      console.warn('[notificationScheduler] prep alert check failed (sending anyway):', err)
    }
    // PRO-385 (D-158): the alerts aren't in the Gratis plan.
    if (!stale && (await isOnFreePlan(row.userId, now))) stale = 'plan Gratis'
    if (stale) {
      await db
        .update(notificationSchedule)
        .set({ status: 'cancelled', errorMessage: `cancelado al enviar: ${stale}` })
        .where(eq(notificationSchedule.id, row.id))
      continue
    }
    live.set(row.userId, [...(live.get(row.userId) ?? []), row])
  }

  for (const [userId, rows] of live) {
    try {
      await deliverPrepMoment(userId, rows, now)
    } catch (err) {
      console.error(`[notificationScheduler] prep alerts failed for ${userId}:`, err)
    }
  }

  // WhatsApp daily brief + Sunday menu nudge (no-op when not configured).
  try {
    await runProactiveTick(now)
  } catch (err) {
    console.error('[notificationScheduler] whatsapp proactive tick failed:', err)
  }

  // WhatsApp sign-up (19-nov): the health link and the avisos question,
  // ~10 min after the first menu, one at a time. Imported here: it reaches
  // inbound.ts, whose imports reach back to this module.
  try {
    const { runSignupFollowUps } = await import('./whatsapp/signupFollowUps.js')
    const n = await runSignupFollowUps(now)
    if (n) console.log(`[whatsapp] sign-up follow-ups: ${n} sent`)
  } catch (err) {
    console.error('[notificationScheduler] whatsapp sign-up follow-ups failed:', err)
  }

  // Daily conversation review (yesterday, once, after 07:00 Madrid).
  try {
    const review = await runDailyReviewIfDue(now)
    if (review) console.log(`[reviewer] ${review.day}: ${review.status}, ${review.findings?.length ?? 0} findings`)
  } catch (err) {
    console.error('[notificationScheduler] conversation review failed:', err)
  }

  // Household ficha (PRO-152): after 03:00 Madrid send the nightly refiner's
  // batch for yesterday (once); on Mondays from 04:00 the weekly pass
  // (PRO-320); collect ended batches.
  try {
    const r = await runProfileRefinerIfDue(now)
    if (r?.submit) console.log(`[refiner] ${r.submit.day}: ${r.submit.status}, ${r.submit.requested} hogares, omitidos ${JSON.stringify(r.submit.skipped)}`)
    if (r?.weekly) console.log(`[refiner] repaso semanal ${r.weekly.day}: ${r.weekly.status}, ${r.weekly.requested} hogares, omitidos ${JSON.stringify(r.weekly.skipped)}`)
    if (r?.collected) console.log(`[refiner] ${r.collected} fichas refinadas`)
  } catch (err) {
    console.error('[notificationScheduler] profile refiner failed:', err)
  }

  // Menú inteligente (PRO-258): on Saturday night, send next week's batch
  // (once); collect ended batches. In the shadow until PRO-257.
  try {
    const w = await runWeeklyPlannerIfDue(now)
    if (w?.submit) console.log(`[menuPlannerWeekly] ${w.submit.weekStart}: ${w.submit.status}, ${w.submit.requested} hogares, omitidos ${JSON.stringify(w.submit.skipped)}`)
    if (w?.collected) console.log(`[menuPlannerWeekly] ${w.collected} semanas pensadas`)
  } catch (err) {
    console.error('[notificationScheduler] weekly planner failed:', err)
  }

  // Piloto automático (PRO-381, D-158): from Thursday 18:00, next week done
  // for every household that has had a menu and doesn't have that one yet.
  try {
    const a = await runWeeklyAutoplanIfDue(now)
    if (a && (a.generated || a.failed)) console.log(`[autoplan] ${a.weekStart}: ${a.generated} semanas hechas, ${a.failed} fallidas, omitidos ${JSON.stringify(a.skipped)}`)
  } catch (err) {
    console.error('[notificationScheduler] weekly autoplan failed:', err)
  }
  // PRO-382: and tell the household, once, by the first channel that gets through.
  try {
    const n = await sendAutoplanNoticesIfDue(now)
    if (n && (n.dropped || n.failed || Object.values(n.sent).some(Boolean)))
      console.log(`[autoplan] avisos ${n.weekStart}: enviados ${JSON.stringify(n.sent)}, tope ${n.dropped}, fallidos ${n.failed}, omitidos ${n.skipped}`)
  } catch (err) {
    console.error('[notificationScheduler] autoplan notices failed:', err)
  }

  // PRO-1023: uso de cada función por hogar, desde los eventos de ayer
  // (una vez por día de Madrid, desde la 01:00; antes de la purga).
  try {
    const r = await runFeatureUsagePassIfDue(now)
    if (r) console.log(`[feature-usage] ${r.features} funciones, ${r.rows} filas, ${r.newUses} usos nuevos`)
  } catch (err) {
    console.error('[notificationScheduler] feature usage pass failed:', err)
  }

  // Product analytics retention: usage events older than 180 days (once a day).
  try {
    const purged = await purgeOldUsageEventsIfDue(now)
    if (purged) console.log(`[usage] purged ${purged} events older than 180 days`)
  } catch (err) {
    console.error('[notificationScheduler] usage events purge failed:', err)
  }

  // Web chat retention (PRO-148): messages older than 90 days (once a day).
  try {
    const purged = await purgeOldChatMessagesIfDue(now)
    if (purged) console.log(`[chat] purged ${purged} web chat messages older than ${CHAT_RETENTION_DAYS} days`)
  } catch (err) {
    console.error('[notificationScheduler] web chat purge failed:', err)
  }

  // Referrals (PRO-165): a pending reward per invited household that reached
  // its week 3 (checked once an hour; giving it is PRO-166).
  try {
    const created = await recordPendingReferralRewardsIfDue(now)
    if (created) console.log(`[referrals] ${created} pending rewards`)
  } catch (err) {
    console.error('[notificationScheduler] referral rewards failed:', err)
  }

  // Newsletter (PRO-1123): the issue Miguel scheduled for Friday 9:00, once,
  // only with the proof of the template he saved that week.
  try {
    // Imported here: the newsletter's own imports reach back to this module.
    const { runScheduledNewsletterIfDue } = await import('./newsletterDrafts.js')
    for (const r of await runScheduledNewsletterIfDue(now)) {
      console.log(`[newsletter] scheduled ${r.issueId}: ${r.skipped ? `not sent (${r.skipped})` : `${r.sent} sent`}`)
    }
  } catch (err) {
    console.error('[notificationScheduler] scheduled newsletter failed:', err)
  }

  // Waitlist (PRO-97): one reminder 3 days after the invitation, if they
  // haven't created the account (checked once an hour).
  try {
    const r = await sendWaitlistInviteRemindersIfDue(now)
    if (r && r.sent + r.failed + r.skipped > 0) {
      console.log(`[waitlist] invite reminders: ${r.sent} sent, ${r.failed} failed, ${r.skipped} skipped`)
    }
  } catch (err) {
    console.error('[notificationScheduler] waitlist invite reminders failed:', err)
  }

  // Waitlist retention (PRO-171): from 2027-05-16 (Madrid), once a day,
  // remove email and name of every entry without the Friday newsletter.
  try {
    const purged = await purgeWaitlistPersonalDataIfDue(now)
    if (purged) console.log(`[waitlist] anonymised ${purged} entries (retention ${WAITLIST_RETENTION_DATE})`)
  } catch (err) {
    console.error('[notificationScheduler] waitlist retention purge failed:', err)
  }

  // PRO-135: «te quedan 2 días de prueba» to each household owner, once
  // (from launch day only; checked once an hour).
  try {
    const r = await sendTrialEndingEmailsIfDue(now)
    if (r && r.sent + r.failed + r.skipped > 0) {
      console.log(`[trial] ending emails: ${r.sent} sent, ${r.failed} failed, ${r.skipped} skipped`)
    }
  } catch (err) {
    console.error('[notificationScheduler] trial ending emails failed:', err)
  }

  // PRO-136: the day-7 founder-price offer (from launch day) and the legal
  // notice 15 days before a first charge (checked once an hour each).
  try {
    const r = await sendFounderOffersIfDue(now)
    if (r && r.offered > 0) console.log(`[founder-offer] ${r.offered} offered (${r.email.sent} emails, ${r.whatsapp} WhatsApp)`)
  } catch (err) {
    console.error('[notificationScheduler] founder offers failed:', err)
  }
  try {
    const r = await sendChargeNoticesIfDue(now)
    if (r && r.sent + r.failed + r.skipped > 0) console.log(`[charge-notice] ${r.sent} sent, ${r.failed} failed, ${r.skipped} skipped`)
  } catch (err) {
    console.error('[notificationScheduler] charge notices failed:', err)
  }
  // Plazas regaladas: free the seats 21 days without real use (admins hear
  // it) and the owners' «se acaba» email, 7 days before (once a day, 09:00).
  try {
    const r = await rotatePlanGrantsIfDue(now)
    if (r && r.freed + r.endNotices > 0) console.log(`[plan-grants] ${r.freed} freed, ${r.endNotices} end notices`)
  } catch (err) {
    console.error('[notificationScheduler] plan grant rotation failed:', err)
  }
  return true
}

let intervalHandle: NodeJS.Timeout | null = null

/** Kick off the periodic tick. Idempotent — calling twice is a no-op. */
export function startScheduler(opts: { intervalMs?: number } = {}): void {
  if (intervalHandle) return
  const intervalMs = opts.intervalMs ?? 5 * 60 * 1000
  // A tick can outlive the interval now that it also sends WhatsApp messages
  // (20 s Graph timeout each); overlapping ticks would re-read the same
  // pending rows and double-send. Skip a tick while the previous one runs.
  let running = false
  intervalHandle = setInterval(() => {
    if (running) return
    running = true
    tickScheduler()
      .catch((err) => {
        console.error('[notificationScheduler] tick failed:', err)
      })
      .finally(() => {
        running = false
      })
  }, intervalMs)
  console.log(
    `[notificationScheduler] started; tick every ${Math.round(intervalMs / 1000)}s`,
  )
}

export function stopScheduler(): void {
  if (intervalHandle) {
    clearInterval(intervalHandle)
    intervalHandle = null
  }
}
