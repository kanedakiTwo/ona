/**
 * Pure view helpers for the /menu "D · Luz y foto" layout.
 *
 * No React, no `@/` aliases: this file is imported by the API's vitest
 * suite (`apps/api/src/tests/menuDayView.test.ts`) through a relative path,
 * so keep it dependency-free apart from `@ona/shared` types.
 */
import type { DayMenu, Dish, MealSlot, RecipeDish } from "@ona/shared"
import { batchServingsOf, recipeActiveMinutes, recipeTotalMinutes, workTotalLabel } from "@ona/shared"

export type MealKey = "breakfast" | "lunch" | "snack" | "dinner"

/** Chronological order of a day's meals (merienda before cena). */
export const DAY_MEAL_ORDER: MealKey[] = ["breakfast", "lunch", "snack", "dinner"]

const MONTHS = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
]
const WEEKDAYS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]
const WEEKDAYS_SHORT = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"]
/** One-letter day initials used by the day strip (X = miércoles, Spanish convention). */
export const DAY_INITIALS = ["L", "M", "X", "J", "V", "S", "D"]

function parseLocal(weekStart: string): Date {
  const [y, m, d] = weekStart.split("-").map(Number)
  return new Date(y, (m ?? 1) - 1, d ?? 1)
}

/** Date (local) of day `i` (0 = Monday) of the week starting `weekStart`. */
export function dateOfDay(weekStart: string, i: number): Date {
  const d = parseLocal(weekStart)
  d.setDate(d.getDate() + i)
  return d
}

/**
 * "Semana del 5 al 11 de octubre", "Semana del 28 de septiembre al 4 de
 * octubre", "Semana del 29 de diciembre al 4 de enero".
 */
export function weekRangeLabel(weekStart: string): string {
  const start = dateOfDay(weekStart, 0)
  const end = dateOfDay(weekStart, 6)
  if (start.getMonth() === end.getMonth()) {
    return `Semana del ${start.getDate()} al ${end.getDate()} de ${MONTHS[end.getMonth()]}`
  }
  return `Semana del ${start.getDate()} de ${MONTHS[start.getMonth()]} al ${end.getDate()} de ${MONTHS[end.getMonth()]}`
}

export interface DayHeading {
  /** Plain lead-in, e.g. "Hoy, " / "Mañana, " / "" */
  lead: string
  /** Italic terracotta part, e.g. "jueves" / "Viernes" */
  accent: string
  /** Trailing plain part, e.g. " 9" (empty for today on mobile) */
  tail: string
}

/**
 * Heading for the selected day.
 *   today            → "Hoy, *jueves*"        (withDate: "Hoy, *jueves 8*")
 *   today + 1        → "Mañana, *viernes*"     (withDate: "Mañana, *viernes 9*")
 *   any other day    → "*Viernes* 9"
 */
export function dayHeading(
  weekStart: string,
  dayIndex: number,
  todayIndex: number,
  opts: { withDate?: boolean } = {},
): DayHeading {
  const date = dateOfDay(weekStart, dayIndex).getDate()
  const name = WEEKDAYS[dayIndex] ?? ""
  const dated = opts.withDate ? `${name} ${date}` : name
  if (todayIndex >= 0 && dayIndex === todayIndex) return { lead: "Hoy, ", accent: dated, tail: "" }
  if (todayIndex >= 0 && dayIndex === todayIndex + 1) return { lead: "Mañana, ", accent: dated, tail: "" }
  return { lead: "", accent: name.charAt(0).toUpperCase() + name.slice(1), tail: ` ${date}` }
}

/** "Lun 5" / "Hoy, jue 8" — the day label of a desktop week column. */
export function weekColumnLabel(weekStart: string, dayIndex: number, todayIndex: number): string {
  const date = dateOfDay(weekStart, dayIndex).getDate()
  const short = WEEKDAYS_SHORT[dayIndex] ?? ""
  if (dayIndex === todayIndex) return `Hoy, ${short} ${date}`
  return `${short.charAt(0).toUpperCase()}${short.slice(1)} ${date}`
}

/** Full weekday name, lower-case ("viernes"). */
export function weekdayName(dayIndex: number): string {
  return WEEKDAYS[dayIndex] ?? ""
}

export function firstRecipeDish(slot: MealSlot | undefined | null): RecipeDish | null {
  const dishes: Dish[] = slot?.dishes ?? []
  return (dishes.find((d) => d.kind === "recipe") as RecipeDish | undefined) ?? null
}

/** A dish's name as the menu shows it (a recipe without its name: «Receta»). */
export function dishName(d: Dish): string {
  return d.kind === "recipe" ? d.recipeName?.trim() || "Receta" : d.text
}

/**
 * Every dish of a meal (Miguel, 2026-11-10: «si hay más de un plato en una
 * comida, no aparece… prefiero ver todo lo que hay»): the main one — the
 * first recipe, else the first dish — shown big, and the others, in their
 * order, as lines with their name. `position` is the dish's index in the slot
 * (for «Quitar»).
 */
export function slotDishParts(slot: MealSlot | undefined | null): {
  main: Dish | null
  others: { dish: Dish; position: number }[]
} {
  const dishes: Dish[] = slot?.dishes ?? []
  const mainAt = Math.max(0, dishes.findIndex((d) => d.kind === "recipe"))
  const main = dishes[mainAt] ?? null
  return {
    main,
    others: dishes.map((dish, position) => ({ dish, position })).filter((x) => x.position !== mainAt),
  }
}

export interface DaySlot {
  meal: MealKey
  slot: MealSlot
}

/** The day's slots that exist (template-active), in chronological order. */
export function orderedSlots(day: DayMenu | undefined | null): DaySlot[] {
  if (!day) return []
  return DAY_MEAL_ORDER.filter((m) => day[m] != null).map((m) => ({
    meal: m,
    slot: day[m] as MealSlot,
  }))
}

/**
 * Which meal takes the photo places first: lunch, then dinner; breakfast
 * and snack only when neither has a recipe (Miguel, 2026-10-20: «la comida
 * y la cena siempre en los lugares destacados»).
 */
export const FEATURED_MEAL_ORDER: MealKey[] = ["lunch", "dinner", "breakfast", "snack"]

/**
 * Split a day into the featured meal (the first one, in
 * `FEATURED_MEAL_ORDER`, that has a recipe — it gets the photo hero and
 * "Empezar a cocinar") and the rest, which keep their chronological order.
 * A day with no recipe at all has no featured meal.
 */
export function splitDay(day: DayMenu | undefined | null): { featured: DaySlot | null; rest: DaySlot[] } {
  const slots = orderedSlots(day)
  const featured =
    FEATURED_MEAL_ORDER.map((m) => slots.find((s) => s.meal === m)).find((s) => s && firstRecipeDish(s.slot) != null) ??
    null
  return { featured, rest: slots.filter((s) => s !== featured) }
}

/** Meals the day doesn't have yet (what "Añadir comida" can create). */
export function missingMeals(day: DayMenu | undefined | null): MealKey[] {
  return DAY_MEAL_ORDER.filter((m) => !day || day[m] == null)
}

/**
 * Meals the rest of the week has and this day lacks (no slot at all), so the
 * day can say «El viernes no hay comida» instead of letting its dinner pass
 * for lunch (Miguel, 2026-10-19). A meal is the week's when at least half of
 * the cooked (not skipped) days have it, and two at least: a household that
 * never has lunch at home sees nothing. A skipped day lacks nothing.
 */
export function absentMeals(
  days: (DayMenu | undefined | null)[],
  dayIndex: number,
  skippedDays: number[],
): MealKey[] {
  if (skippedDays.includes(dayIndex)) return []
  const cooked = days.filter((_, i) => !skippedDays.includes(i))
  const needed = Math.max(2, Math.ceil(cooked.length / 2))
  return DAY_MEAL_ORDER.filter(
    (m) => days[dayIndex]?.[m] == null && cooked.filter((d) => d?.[m] != null).length >= needed,
  )
}

/**
 * The rows of the desktop «La semana» (opción C, Miguel 2026-10-27): one per
 * meal the week uses — a cooked (not skipped) day has a slot for it, empty or
 * not — in the order of the day (desayuno, comida, merienda, cena). A week
 * with none (every day skipped or emptied) still gets lunch and dinner, so
 * each day keeps somewhere to click and to drop a dish.
 */
export function weekMealRows(days: (DayMenu | undefined | null)[], skippedDays: number[]): MealKey[] {
  const used = DAY_MEAL_ORDER.filter((m) => days.some((d, i) => !skippedDays.includes(i) && d?.[m] != null))
  return used.length > 0 ? used : ["lunch", "dinner"]
}

/** True when a leftover of the week points at this slot: it's the batch, so it can't be a freezer táper. */
export function feedsLeftovers(days: (DayMenu | undefined | null)[], day: number, meal: string): boolean {
  return days.some((d) =>
    Object.values(d ?? {}).some((s) =>
      ((s as MealSlot | undefined)?.dishes ?? []).some(
        (x) => x.kind === "recipe" && x.variant === "leftover" && x.leftoverOf?.day === day && x.leftoverOf?.meal === meal,
      ),
    ),
  )
}

/**
 * The time shown for a slot (reenfoque, 2026-12-11): the cook's own time,
 * and the total only when it waits more than 5 minutes on top («5 min tuyos ·
 * 45 en total», `workTotalLabel` in `@ona/shared`). With several recipes, the
 * longest of each (PRO-1078: it showed only the first one's). Null without
 * any time.
 */
export function slotTimeLabel(slot: MealSlot | undefined | null): string | null {
  let active: number | null = null
  let total: number | null = null
  for (const d of slot?.dishes ?? []) {
    if (d.kind !== "recipe") continue
    const a = recipeActiveMinutes(d)
    const t = recipeTotalMinutes(d)
    if (a != null) active = Math.max(active ?? 0, a)
    if (t != null) total = Math.max(total ?? 0, t)
  }
  return workTotalLabel(active, total) || null
}

/** "Comida · 28 min · 3 raciones" (parts that are unknown are skipped). */
export function mealEyebrow(label: string, time: string | null, servings?: number | null): string {
  const parts = [label]
  if (time) parts.push(time)
  if (servings != null && servings > 0) parts.push(`${servings} ${servings === 1 ? "ración" : "raciones"}`)
  return parts.join(" · ")
}

/** True when at least one slot of the week holds a dish. */
export function weekHasDishes(days: (DayMenu | undefined | null)[] | undefined | null): boolean {
  return (days ?? []).some((day) =>
    Object.values(day ?? {}).some((slot) => ((slot as MealSlot | undefined)?.dishes?.length ?? 0) > 0),
  )
}

/**
 * Servings to open a menu dish's recipe and cook mode with (PRO-75): the
 * whole batch, leftovers and tápers included. Same rule as the shopping list
 * (`withLeftoverBatches` in apps/api/src/services/shoppingList.ts) and Mimo
 * (`mealServings`): `batchServingsOf` in `@ona/shared` (PRO-298: a «Solo hoy»
 * that is only who eats that meal no longer hides the other days' leftovers).
 * A leftover slot opens at its own diners (it isn't cooked again).
 */
export function batchServings(
  days: (DayMenu | undefined | null)[],
  day: number,
  meal: string,
  defaultDiners: number,
): number {
  return batchServingsOf(days, day, meal, defaultDiners)
}

/**
 * PRO-223: the dinner a meal can be the táper of — the day before's dinner
 * with a cooked recipe, same week (not for Monday, not for a dinner).
 */
export function taperSourceOf(
  days: (DayMenu | undefined | null)[],
  day: number,
  meal: string,
  dayName: (dayIndex: number) => string,
): { dayLabel: string; recipeName: string } | null {
  if (day < 1 || meal === "dinner") return null
  const dinner = days[day - 1]?.dinner
  // Not a táper (freezer, fridge, «sobras de otro día»): it isn't cooked that evening.
  const dish = (dinner?.dishes ?? []).find(
    (d) => d.kind === "recipe" && d.variant !== "leftover" && d.variant !== "freezer" && d.variant !== "fridge" && d.variant !== "cooked",
  )
  if (!dish || dish.kind !== "recipe") return null
  return { dayLabel: dayName(day - 1), recipeName: dish.recipeName ?? "la cena" }
}
