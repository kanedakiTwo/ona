/**
 * PRO-1340 · «Como mucho un capricho por semana» (D-1033, propuesta
 * 2026-11-26-precio-en-el-menu): Cocina marks the dishes whose shopping is
 * a treat with the internal tag `precio:capricho` (COC-515), and the paths
 * that choose dishes on their own (the week, the autopilot, the sign-up's
 * first menu, «Cambiar» at random and Mimo's `swap_meal`) put at most the
 * household's quota of them in a week: 1 by default, 2 in a week of 14
 * lunches and dinners, better on Saturday or Sunday. What the household
 * chose (a locked meal, the week type's recipe, a favourite) and the dishes
 * of a special occasion (a holiday, a meal with guests) never count nor are
 * capped. Searched first within the quota, then without it, so a meal is
 * never left empty (`withWorkCapFallback`). Nothing shows euros.
 */
import type { DayMenu, LockedSlots } from '@ona/shared'

export const CAPRICHO_TAG = 'precio:capricho'

/** The household's quota when it said nothing (`caprichos_per_week` in memory). */
export const DEFAULT_CAPRICHOS = 1

/** The quotas a household can say: «vamos justos» 0, the default 1, «nos da igual el precio» 3. */
export const MAX_CAPRICHOS = 3

/** Lunches and dinners of a week from which the default quota is 2. */
export const FULL_WEEK_MEALS = 14

export function isCapricho(recipe: { internalTags?: readonly string[] | null } | null | undefined): boolean {
  return !!recipe?.internalTags?.includes(CAPRICHO_TAG)
}

/** Pure: the quota the household said (memory `caprichos_per_week`), else the default. */
export function householdCaprichos(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_CAPRICHOS ? value : DEFAULT_CAPRICHOS
}

/** Pure: the week's cap. The default quota doubles in a week of 14 lunches and dinners; one the household said stays as it is. */
export function weekCaprichoCap(quota: number, lunchesAndDinners: number): number {
  return quota === DEFAULT_CAPRICHOS && lunchesAndDinners >= FULL_WEEK_MEALS ? 2 : quota
}

/** Pure: lunches and dinners a template asks for (days skipped left out). */
export function lunchesAndDinnersOf(template: ReadonlyArray<Record<string, unknown>>, skippedDays?: ReadonlySet<number>): number {
  let n = 0
  template.forEach((day, d) => {
    if (skippedDays?.has(d)) return
    if (day?.lunch) n++
    if (day?.dinner) n++
  })
  return n
}

export interface CaprichoRule {
  /** Caprichos the menu may choose this week (`weekCaprichoCap`). */
  cap: number
  /** What the household chose (its favourites): never capped nor counted. */
  exempt: ReadonlySet<string>
  /** A special occasion (a holiday, a meal with guests): no cap there, and it doesn't count. */
  special?: (dayIndex: number, meal: string) => boolean
}

/**
 * Pure: the caprichos the menu chose in `days` — the household's choices
 * (locked meals, favourites), special occasions, leftovers and the ficha's
 * fixed dishes left out; `skip` leaves one slot out (the one being changed).
 */
export function countChosenCaprichos(
  days: readonly DayMenu[],
  isCaprichoId: (id: string) => boolean,
  rule: Pick<CaprichoRule, 'exempt' | 'special'>,
  opts: { locked?: LockedSlots | null; skip?: { dayIndex: number; meal: string } } = {},
): number {
  let n = 0
  days.forEach((day, d) => {
    for (const [meal, slot] of Object.entries(day ?? {})) {
      if (opts.skip && opts.skip.dayIndex === d && opts.skip.meal === meal) continue
      if (opts.locked?.[String(d)]?.[meal] || rule.special?.(d, meal)) continue
      for (const dish of slot?.dishes ?? []) {
        if (dish.kind !== 'recipe' || dish.leftoverOf || dish.fixedDish || rule.exempt.has(dish.recipeId)) continue
        if (isCaprichoId(dish.recipeId)) n++
      }
    }
  })
  return n
}

/** Pure: every capricho in the week, whoever chose it (`menu_generated.caprichos`). */
export function countCaprichos(days: readonly DayMenu[], isCaprichoId: (id: string) => boolean): number {
  let n = 0
  for (const day of days) {
    for (const slot of Object.values(day ?? {})) {
      for (const dish of slot?.dishes ?? []) if (dish.kind === 'recipe' && !dish.leftoverOf && isCaprichoId(dish.recipeId)) n++
    }
  }
  return n
}
