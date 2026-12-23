/**
 * PRO-1262 · La semana en lote. A household that cooks in batches («Batch
 * cooking» in «¿Cómo cocináis en casa?», or the ficha's `batch_cooking`;
 * `batchCookingOf` in `profile/reader.ts`) got from the generator a
 * different dish in every meal, each «Solo hoy: 2» and no leftovers (Dani y
 * Sara, the week Mimo made on Thursday 12-nov). Now the drawn week comes out
 * as a batch: Monday to Thursday, the lunch and the dinner of Monday and of
 * Wednesday are cooked on the batch day (the Sunday before, or the Saturday;
 * `batchDate`, the día de lote of PRO-1046) and the next day eats their
 * leftovers (`variant: 'leftover'`, «Sobras de lun comida»). Friday and the
 * weekend stay as drawn.
 *
 * Only the draw's slots: never a locked one, a «sin cocinar» day, the week
 * type's preset or táper slots (`keep`), nor a slot with a note. A leftover
 * day whose dishes the week type asked for (a type) stays as drawn. A dish
 * that wouldn't keep until its last day (`fridgeDays`, or eggs that don't reheat,
 * PRO-1371, the caller's `keeps`) is swapped for one
 * that does (`replace`); with none, that pair is cooked each day as drawn.
 * Pure: returns copies.
 */
import { addDaysIso, isTaperVariant, reheatsBadly, type DayMenu, type LockedSlots, type MealSlot, type RecipeDish } from '@ona/shared'

/** Monday + Tuesday and Wednesday + Thursday: the first day cooked in the batch, the second its leftovers. */
export const BATCH_PAIRS: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [2, 3],
]
export const BATCH_MEALS = ['lunch', 'dinner'] as const

export interface BatchWeekOptions {
  weekStart: string
  /** Days before Monday the batch is cooked: 1 = Sunday (default), 2 = Saturday. */
  daysBefore?: number
  locked?: LockedSlots
  skippedDays?: ReadonlySet<number>
  /** Slots that aren't the draw's (the week type's preset or táper slots): never touched. */
  keep?: (dayIndex: number, meal: string) => boolean
  /** The recipe keeps `days` days in the fridge after it is cooked. Absent = every recipe keeps. */
  keeps?: (recipeId: string, days: number) => boolean
  /** Another recipe for that dish of the slot that keeps `days` days, or null. */
  replace?: (dayIndex: number, meal: string, dish: RecipeDish, days: number, used: ReadonlySet<string>) => RecipeDish | null
  /**
   * Simulación del alta (2026-12-01): the batch is never dated before this
   * day (today, the sign-up day). A batch day before it moves to it; a pair
   * whose first day is before it isn't batched.
   */
  notBefore?: string
}

/**
 * The recipe can be cooked `days` days ahead: it keeps that long in the
 * fridge (`fridgeDays`, unknown = it keeps) and it holds reheated — never
 * fried or set eggs (`reheatsBadly`, PRO-1371: «huevos con cordero ×4» in
 * Sunday's batch, «quedan gomosos»). The generator's `keeps`.
 */
export function keepsInBatch(recipe: { name?: string | null; fridgeDays?: number | null } | null | undefined, days: number): boolean {
  if (reheatsBadly(recipe?.name)) return false
  const fridgeDays = recipe?.fridgeDays
  return fridgeDays == null || fridgeDays >= days
}

/** Whole days from `from` to `to` (ISO dates). */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to.slice(0, 10)}T12:00:00Z`) - Date.parse(`${from.slice(0, 10)}T12:00:00Z`)) / 86_400_000)
}

const isDrawnRecipe = (d: unknown): d is RecipeDish => {
  const dish = d as RecipeDish
  return !!dish && dish.kind === 'recipe' && !dish.leftoverOf && dish.variant !== 'leftover' && !isTaperVariant(dish.variant) && !dish.fixedDish
}

function usedIn(days: readonly DayMenu[]): Set<string> {
  const used = new Set<string>()
  for (const day of days) for (const slot of Object.values(day ?? {})) for (const d of slot?.dishes ?? []) if (d.kind === 'recipe') used.add(d.recipeId)
  return used
}

/** A slot of the draw the batch may take: there, not locked, not «sin cocinar», not the week type's, only drawn recipes. */
function free(days: readonly DayMenu[], dayIndex: number, meal: string, o: BatchWeekOptions): MealSlot | null {
  const slot = days[dayIndex]?.[meal]
  if (!slot?.dishes?.length) return null
  if (o.skippedDays?.has(dayIndex) || o.locked?.[String(dayIndex)]?.[meal] || o.keep?.(dayIndex, meal)) return null
  if (slot.taper || !slot.dishes.every(isDrawnRecipe)) return null
  return slot
}

export function applyBatchWeek(days: DayMenu[], o: BatchWeekOptions): DayMenu[] {
  const daysBefore = o.daysBefore ?? 1
  const weekStart = o.weekStart.slice(0, 10)
  const usual = addDaysIso(weekStart, -daysBefore)
  // Never before today or the sign-up day (2026-12-01: a batch «cooked» two days before the account existed).
  const batchDate = o.notBefore && o.notBefore.slice(0, 10) > usual ? o.notBefore.slice(0, 10) : usual
  const out = days.map((d) => ({ ...(d ?? {}) }))
  const used = usedIn(out)
  for (const meal of BATCH_MEALS) {
    for (const [first, second] of BATCH_PAIRS) {
      if (addDaysIso(weekStart, first) < batchDate) continue
      const source = free(out, first, meal, o)
      if (!source) continue
      const target = free(out, second, meal, o)
      // The day after only takes the leftovers when the week type didn't ask for a type there.
      const withLeftovers = !!target && target.dishes.every((d) => !(d as RecipeDish).fromWeekType)
      // Days in the fridge, from the batch day to the last day it is eaten.
      const lastDay = daysBetween(batchDate, addDaysIso(weekStart, withLeftovers ? second : first))
      const cooked: RecipeDish[] = []
      for (const d of source.dishes as RecipeDish[]) {
        if (!o.keeps || o.keeps(d.recipeId, lastDay)) {
          cooked.push(d)
          continue
        }
        const other = o.replace?.(first, meal, d, lastDay, used) ?? null
        if (!other) break
        used.delete(d.recipeId)
        used.add(other.recipeId)
        cooked.push(other)
      }
      if (cooked.length !== source.dishes.length) continue
      out[first][meal] = { ...source, dishes: cooked.map((d) => ({ ...d, batchDate })) }
      if (!withLeftovers) continue
      for (const d of target!.dishes) if (d.kind === 'recipe') used.delete(d.recipeId)
      out[second][meal] = {
        ...(target!.servings != null ? { servings: target!.servings } : {}),
        dishes: cooked.map((d, dishPosition) => {
          const { batchDate: _b, why: _w, replaced: _r, fromWeekType: _t, ...rest } = d
          return { ...rest, variant: 'leftover', leftoverOf: { day: first, meal, dishPosition } } as RecipeDish
        }),
      }
    }
  }
  return out
}

/**
 * Pure (simulación del alta, 2026-12-01): a leftover whose source slot no
 * longer has that recipe (a later step swapped it) is cooked that day
 * instead — no «Sobras de» a dish that isn't in the menu (the shopping list
 * would buy it with nothing to say why).
 */
export function dropOrphanLeftovers(days: DayMenu[]): DayMenu[] {
  let changed = false
  const out = days.map((day) => {
    let dayChanged = false
    const next: DayMenu = { ...(day ?? {}) }
    for (const [meal, slot] of Object.entries(day ?? {})) {
      if (!slot?.dishes?.some((d) => d.kind === 'recipe' && d.leftoverOf)) continue
      const dishes = slot.dishes.map((d) => {
        if (d.kind !== 'recipe' || !d.leftoverOf) return d
        const src = days[d.leftoverOf.day]?.[d.leftoverOf.meal]?.dishes?.[d.leftoverOf.dishPosition]
        if (src?.kind === 'recipe' && src.recipeId === d.recipeId) return d
        const { leftoverOf: _l, variant: _v, ...rest } = d
        dayChanged = true
        return rest as RecipeDish
      })
      if (dayChanged) next[meal] = { ...slot, dishes }
    }
    if (dayChanged) changed = true
    return dayChanged ? next : day
  })
  return changed ? out : days
}
