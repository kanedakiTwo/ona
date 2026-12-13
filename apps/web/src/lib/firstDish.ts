/**
 * «Hoy no hay nada que cocinar. Tu primer plato es mañana.» (reenfoque,
 * 2026-12-11; specs/menus.md). Who signs up at night lands on a «Hoy» with
 * nothing in it, because the first menu starts with the next meal: the day
 * says when the first dish comes and takes you there. Pure, so it can be
 * unit-tested (apps/api/src/tests/firstDish.test.ts).
 */
import type { DayMenu } from "@ona/shared"

type Day = DayMenu | undefined | null
type Slot = { dishes?: readonly unknown[] } | null | undefined

/** The day has at least one dish (a recipe, a written dish or a táper). */
export function dayHasDish(day: Day): boolean {
  return Object.values(day ?? {}).some((slot) => ((slot as Slot)?.dishes?.length ?? 0) > 0)
}

export interface NextDish {
  /** 0 = the week on screen, 1 = the next one. */
  weekOffset: 0 | 1
  /** 0 = Monday … 6 = Sunday, in its week. */
  day: number
  /** Days from today (1 = tomorrow). */
  daysAway: number
  /** Today's week already had dishes before today: «próximo», not «primer». */
  afterEarlierDishes: boolean
}

/**
 * The first day after today with a dish, in this week or the next; null when
 * today has dishes, is a day the household doesn't cook, or nothing comes.
 */
export function nextDishAfterToday(
  days: readonly Day[],
  skippedDays: readonly number[],
  todayIndex: number,
  nextWeek?: { days: readonly Day[]; skippedDays?: readonly number[] } | null,
): NextDish | null {
  if (todayIndex < 0 || todayIndex > 6) return null
  if (skippedDays.includes(todayIndex) || dayHasDish(days[todayIndex])) return null
  const afterEarlierDishes = days.slice(0, todayIndex).some((d, i) => !skippedDays.includes(i) && dayHasDish(d))
  for (let d = todayIndex + 1; d <= 6; d++) {
    if (!skippedDays.includes(d) && dayHasDish(days[d])) return { weekOffset: 0, day: d, daysAway: d - todayIndex, afterEarlierDishes }
  }
  if (nextWeek) {
    const skipped = nextWeek.skippedDays ?? []
    for (let d = 0; d <= 6; d++) {
      if (!skipped.includes(d) && dayHasDish(nextWeek.days[d])) {
        return { weekOffset: 1, day: d, daysAway: 7 - todayIndex + d, afterEarlierDishes }
      }
    }
  }
  return null
}

export const TODAY_EMPTY_LEAD = "Hoy no hay nada que cocinar."

/** «Tu primer plato es mañana.» / «Tu primer plato es el sábado.» («próximo» when the week already had some). */
export function firstDishLine(next: Pick<NextDish, "daysAway" | "afterEarlierDishes">, weekdayName: string): string {
  const which = next.afterEarlierDishes ? "próximo" : "primer"
  const when = next.daysAway === 1 ? "mañana" : `el ${weekdayName}`
  return `Tu ${which} plato es ${when}.`
}
