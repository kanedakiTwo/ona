import { eq } from 'drizzle-orm'
import { batchServingsOf, type DayMenu } from '@ona/shared'
import { users } from '../../db/schema.js'
import { householdDiners } from './menuFacts.js'
import type { SkillContext } from './types.js'

/**
 * PRO-1525 (Laura, alone, 2026-12-23): «ponla para 2 raciones porfa, q la otra
 * es el taper de mañana». Mimo set the dinner's «Solo hoy» to 2 and said «queda
 * para 2 raciones», but the táper of tomorrow always adds its own ration
 * (PRO-223), so the recipe opened at 3 (800 g of acelgas). `set_meal_servings`
 * now takes `rations` too — what is cooked in total, every táper and leftover of
 * that meal included — and finds the diners that give it; and every reply says
 * the rations the app shows (`batchServingsOf`), not only the diners.
 * Pure helpers, plus the household read.
 */

/** The household's diners as the menu page counts them; 2 (the page's default) if the read fails. */
export async function householdDinersOf(ctx: SkillContext): Promise<number> {
  try {
    const [u] = await ctx.db.select({ adults: users.adults, kidsCount: users.kidsCount }).from(users).where(eq(users.id, ctx.userId)).limit(1)
    return householdDiners(u)
  } catch {
    return householdDiners(null)
  }
}

/** `days` with the slot's «Solo hoy» set to `servings` (null clears it). */
export function withSlotServings(days: readonly (DayMenu | null | undefined)[], dayIndex: number, meal: string, servings: number | null): DayMenu[] {
  return days.map((d, i) => {
    if (i !== dayIndex) return (d ?? {}) as DayMenu
    const slot = d?.[meal] ?? { dishes: [] }
    return { ...d, [meal]: { ...slot, servings } }
  })
}

/** Rations the app shows for that meal (`batchServingsOf`): its diners plus every táper and leftover it feeds. */
export function rationsWith(days: readonly (DayMenu | null | undefined)[], dayIndex: number, meal: string, servings: number | null, household: number): number {
  return batchServingsOf(withSlotServings(days, dayIndex, meal, servings), dayIndex, meal, household)
}

/**
 * The «Solo hoy» that makes the meal cook `rations` in total, or `{ min }` when
 * its tápers and leftovers alone already need more. The fewest diners that
 * give it (Laura: 2 rations, 1 táper → 1 eats tonight); null when that is the
 * household, so the meal shows no «Solo hoy».
 */
export function servingsForRations(
  days: readonly (DayMenu | null | undefined)[],
  dayIndex: number,
  meal: string,
  rations: number,
  household: number,
): { servings: number | null } | { min: number } {
  for (let n = 1; n <= rations; n++) {
    if (rationsWith(days, dayIndex, meal, n, household) === rations) return { servings: n === household ? null : n }
  }
  return { min: rationsWith(days, dayIndex, meal, 1, household) }
}
