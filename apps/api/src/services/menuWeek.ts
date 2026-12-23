import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { isBatchCooked, isTaperVariant, pastDayIndexes, type DayMenu, type LockedSlots, type Meal } from '@ona/shared'
import { db as defaultDb } from '../db/connection.js'
import { cookLogs, menuBlindVotes, menuEdits, menuLogs, menuPlans, menus, shoppingLists } from '../db/schema.js'
import { resolveScope, scopeWhere } from './scopeResolver.js'

/**
 * What a (re)generation of a week must carry over from the week's current
 * menu: locked slots (the user said "don't touch"), vetoed recipes and
 * "sin cocinar" days. The previous row stays in the DB as history (unless
 * it is an empty one: `saveWeekRow`, PRO-1144); the new row is what the UI reads. Used by POST /menu/generate and the assistant's
 * generate_weekly_menu so both keep the same promises.
 */
export interface PreviousWeek {
  /** The week's current menu row (none → undefined). */
  menuId?: string
  /** PRO-1298: when that row was made (a menu made after the request = the request was a repeat). */
  createdAt?: Date
  days: DayMenu[] | undefined
  locked: LockedSlots
  bannedRecipeIds: Set<string>
  skippedDays: Set<number>
}

export async function loadPreviousWeek(userId: string, weekStart: string, db: any = defaultDb): Promise<PreviousWeek> {
  const scope = await resolveScope(userId, db)
  const [previous] = await db
    .select({
      id: menus.id,
      days: menus.days,
      locked: menus.locked,
      bannedRecipeIds: menus.bannedRecipeIds,
      skippedDays: menus.skippedDays,
      createdAt: menus.createdAt,
    })
    .from(menus)
    .where(and(scopeWhere(menus.userId, menus.householdId, scope), eq(menus.weekStart, weekStart)))
    .orderBy(desc(menus.createdAt))
    .limit(1)
  return {
    ...(typeof previous?.id === 'string' ? { menuId: previous.id } : {}),
    ...(previous?.createdAt instanceof Date ? { createdAt: previous.createdAt } : {}),
    days: Array.isArray(previous?.days) ? (previous.days as DayMenu[]) : undefined,
    locked: lockedThatExist((previous?.locked as LockedSlots | null) ?? {}, previous?.days as DayMenu[] | undefined),
    bannedRecipeIds: new Set<string>(previous?.bannedRecipeIds ?? []),
    skippedDays: new Set<number>(previous?.skippedDays ?? []),
  }
}

/**
 * PRO-1144 · One row per week. Generating (the web, Mimo and the Thursday
 * autopilot) or emptying a week fills the row it already has when that row
 * is the empty one a visit left — opening a week with no menu makes it — so
 * the household doesn't end up with two rows for that week. A row with
 * dishes stays as history and the new week goes in a new row, as before.
 * An empty row something already points at (a shopping list, a log, an
 * edit, Mimo's shadow plan…) isn't reused either: those belong to it.
 */
export async function saveWeekRow(
  previous: Pick<PreviousWeek, 'menuId' | 'days'>,
  values: typeof menus.$inferInsert,
  db: any = defaultDb,
): Promise<typeof menus.$inferSelect> {
  if (previous.menuId && !menuHasDishes(previous.days) && !(await rowIsReferenced(previous.menuId, db))) {
    const [filled] = await db
      .update(menus)
      // Newest again, as an insert would be; the old verdict was of nothing.
      .set({ ...values, fit: null, createdAt: new Date() })
      .where(eq(menus.id, previous.menuId))
      .returning()
    if (filled) return filled
  }
  const [menu] = await db.insert(menus).values(values).returning()
  return menu
}

/** Does any other table point at this menu row? */
async function rowIsReferenced(menuId: string, db: any): Promise<boolean> {
  for (const table of [shoppingLists, menuLogs, cookLogs, menuEdits, menuPlans, menuBlindVotes]) {
    const [row] = await db.select({ id: table.id }).from(table).where(eq(table.menuId, menuId)).limit(1)
    if (row) return true
  }
  return false
}

/** Locks that still point at a slot with dishes (a lock on an empty slot protects nothing). */
export function lockedThatExist(locked: LockedSlots, days: DayMenu[] | undefined): LockedSlots {
  const out: LockedSlots = {}
  if (!days) return out
  for (const [day, meals] of Object.entries(locked ?? {})) {
    for (const [meal, isLocked] of Object.entries(meals ?? {})) {
      const slot = days[Number(day)]?.[meal] as { dishes?: unknown[] } | undefined
      if (isLocked && Array.isArray(slot?.dishes) && slot!.dishes!.length > 0) {
        out[day] = { ...(out[day] ?? {}), [meal]: true }
      }
    }
  }
  return out
}

/** True when any slot of the week holds at least one dish. */
export function menuHasDishes(days: DayMenu[] | undefined): boolean {
  if (!Array.isArray(days)) return false
  return days.some((day) =>
    Object.values(day ?? {}).some((slot: any) => Array.isArray(slot?.dishes) && slot.dishes.length > 0),
  )
}

/**
 * 2026-12-09 · Pure: is this week still unfilled — never had a dish and was
 * never generated? `rows` are all its rows (any order); `generated`, whether
 * any of them has a menu log (a generation, even one that came out empty).
 * True for the empty row a visit left (or no row at all): the page fills it
 * with the semana tipo. False for a week emptied on purpose («Vaciar semana»
 * leaves the old row with its dishes as history).
 */
export function weekIsUnfilled(rows: ReadonlyArray<{ days: unknown }>, generated: boolean): boolean {
  if (generated) return false
  return !rows.some((r) => menuHasDishes(r.days as DayMenu[] | undefined))
}

/** `weekIsUnfilled` for a household's week, from the DB. */
export async function loadWeekIsUnfilled(userId: string, weekStart: string, db: any = defaultDb): Promise<boolean> {
  const scope = await resolveScope(userId, db)
  const rows: Array<{ id: string; days: unknown }> = await db
    .select({ id: menus.id, days: menus.days })
    .from(menus)
    .where(and(scopeWhere(menus.userId, menus.householdId, scope), eq(menus.weekStart, weekStart)))
  if (!weekIsUnfilled(rows, false)) return false
  if (rows.length === 0) return true
  const [log] = await db
    .select({ id: menuLogs.id })
    .from(menuLogs)
    .where(inArray(menuLogs.menuId, rows.map((r) => r.id)))
    .limit(1)
  return !log
}

/** Copy locked slots from the previous week into freshly built days (in place) and return them. */
export function keepLockedSlots(days: DayMenu[], previous: DayMenu[] | undefined, locked: LockedSlots): DayMenu[] {
  if (!previous) return days
  for (const [day, meals] of Object.entries(locked)) {
    const d = Number(day)
    for (const [meal, isLocked] of Object.entries(meals)) {
      if (!isLocked || !days[d] || !previous[d]?.[meal]) continue
      days[d][meal] = previous[d][meal]
    }
  }
  return days
}

/**
 * «¿Rehago la semana que viene con vuestros platos?» (after the repertoire
 * cards): the redo keeps what is already cooked, as it keeps the locked
 * meals — a meal marked eaten, a táper already made (freezer, fridge,
 * «sobras de otro día») and a batch dish whose batch day is `today` or
 * before. Pure: the week's locks plus those slots, for the generator only
 * (the stored `locked` stays the household's own).
 */
export function withCookedLocks(locked: LockedSlots, days: DayMenu[] | undefined, today: string): LockedSlots {
  const out: LockedSlots = Object.fromEntries(Object.entries(locked).map(([d, m]) => [d, { ...m }]))
  ;(days ?? []).forEach((day, dayIndex) => {
    for (const [meal, slot] of Object.entries(day ?? {})) {
      const cooked =
        slot?.eaten === true ||
        (slot?.dishes ?? []).some((d) => (d.kind === 'recipe' && isTaperVariant(d.variant)) || (isBatchCooked(d) && d.batchDate <= today))
      if (!cooked) continue
      out[String(dayIndex)] = { ...(out[String(dayIndex)] ?? {}), [meal]: true }
    }
  })
  return out
}

/**
 * How many different weeks the caller's household has had GENERATED (the
 * snowball line, 2026-10-15): menus with a `menu_logs` row — written only by
 * generate_weekly_menu / POST /menu/generate, never by the empty row the web
 * creates when opening a week — counted by `week_start`, so regenerating the
 * same week doesn't count twice. Read after the turn: includes this week.
 * Used by WhatsApp (week digest/caption) and the web chat (PRO-170).
 */
export async function generatedWeeksOf(userId: string, db: any = defaultDb): Promise<number> {
  const scope = scopeWhere(menus.userId, menus.householdId, await resolveScope(userId, db))
  const [row] = await db
    .select({ n: sql<number>`count(distinct ${menus.weekStart})::int` })
    .from(menus)
    .innerJoin(menuLogs, eq(menuLogs.menuId, menus.id))
    .where(scope)
  return Number(row?.n ?? 0)
}

/**
 * PRO-244: the days the matcher leaves empty — the week's "sin cocinar"
 * days plus, for a first menu (`fromDate`, the sign-up day), the days of
 * the week that already went by. Only for generation: the stored
 * `skippedDays` stay the user's own.
 */
export function generationSkips(skippedDays: Set<number>, weekStart: string, fromDate?: string | null): Set<number> {
  if (!fromDate) return skippedDays
  return new Set<number>([...skippedDays, ...pastDayIndexes(weekStart, fromDate)])
}

/**
 * 19-nov: the first menu starts with the next meal that hasn't gone by. The
 * meals of `fromDate` in `pastMeals` (a 15:00 sign-up: breakfast and lunch)
 * are left without dishes, like the days before it. Returns a copy.
 */
export function withoutPastMeals(days: DayMenu[], weekStart: string, fromDate: string | null | undefined, pastMeals: readonly Meal[]): DayMenu[] {
  if (!fromDate || pastMeals.length === 0) return days
  const i = pastDayIndexes(weekStart, fromDate).length
  // Only when `fromDate` falls in this week (next week's Monday is not «today»).
  const date = new Date(`${weekStart.slice(0, 10)}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + i)
  if (i > 6 || !days[i] || date.toISOString().slice(0, 10) !== fromDate.slice(0, 10)) return days
  const day = { ...days[i] } as Record<string, unknown>
  for (const meal of pastMeals) delete day[meal]
  return days.map((d, j) => (j === i ? (day as DayMenu) : d))
}

/**
 * PRO-349: a dish put on a «sin cocinar» day reactivates it. Every write that
 * places a dish on a day stores `skippedDays: unskipDay(menu.skippedDays, day)`
 * next to its `days`. Before, Mimo put «arroz de limpieza» on a skipped
 * Saturday: the list counted it and the day still said «Día marcado sin
 * cocinar» (Dani y Sara, 2026-10-22).
 */
export function unskipDay(skippedDays: readonly number[] | null | undefined, dayIndex: number): number[] {
  return (skippedDays ?? []).filter((d) => d !== dayIndex)
}
