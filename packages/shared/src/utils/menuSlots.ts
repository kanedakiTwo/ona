import type { DayMenu, LockedSlots, MealSlot } from '../types/menu.js'
import type { Dish } from '../types/menuDish.js'

/**
 * Pure: moves the slot `from` to `to` in a week (or swaps them when `to` has
 * dishes). Each slot travels whole («Solo hoy» included), and the leftovers
 * that point at a moved slot (`leftoverOf`) point at its new place, so the
 * dish still cooks the táper (PRO-102: Laura moved Monday's curry for 2 with
 * leftovers to Thursday and its batch lost the leftover's servings). Returns
 * a new array; the input isn't mutated.
 *
 * Shared (2026-11-10) by `POST /menu/:id/move-slot` and the web's drag and
 * drop, which draws the move before the server answers.
 */
export function moveSlotInWeek(
  days: DayMenu[],
  from: { day: number; meal: string },
  to: { day: number; meal: string },
): DayMenu[] {
  const next: DayMenu[] = days.map((d) => ({ ...(d ?? {}) }))
  const source = next[from.day]?.[from.meal]
  const target = next[to.day]?.[to.meal]
  const swap = !!target && Array.isArray(target.dishes) && target.dishes.length > 0
  next[to.day] = next[to.day] ?? {}
  next[to.day][to.meal] = source
  if (swap) next[from.day][from.meal] = target
  else delete next[from.day][from.meal]

  const repoint = (ref: { day: number; meal: string }) => {
    if (ref.day === from.day && ref.meal === from.meal) return to
    if (swap && ref.day === to.day && ref.meal === to.meal) return from
    return null
  }
  for (const day of next) {
    for (const meal of Object.keys(day)) {
      const slot = day[meal]
      if (!slot || !Array.isArray(slot.dishes)) continue
      let changed = false
      const dishes = slot.dishes.map((d) => {
        if (d.kind !== 'recipe' || d.variant !== 'leftover' || !d.leftoverOf) return d
        const moved = repoint(d.leftoverOf)
        if (!moved) return d
        changed = true
        return { ...d, leftoverOf: { ...d.leftoverOf, day: moved.day, meal: moved.meal } }
      })
      if (changed) day[meal] = { ...slot, dishes }
    }
  }
  return next
}

/** PRO-1031: why a meal can't be moved there (or from there). */
export type MoveClosedReason = 'saltado' | 'fija'

/** Error code of the 409 `POST /menu/:id/move-slot` answers on a closed slot. */
export const MOVE_CLOSED_CODE = 'MOVE_SLOT_CLOSED'

/** What the web and the route say on a slot that doesn't take the dish. */
export const MOVE_CLOSED_TEXT: Record<MoveClosedReason, string> = {
  saltado: 'Ese día no se cocina: no se puede mover ahí.',
  fija: 'Esa comida es fija: no se puede mover ahí.',
}

/** Pure: a meal with a «comida fija» (PRO-218: its note carries the items). */
export function isFixedMealSlot(slot: MealSlot | null | undefined): boolean {
  return (slot?.dishes ?? []).some((d) => d.kind === 'note' && !!d.fixed)
}

/**
 * Pure (PRO-1031): a day marked «sin cocinar» and a «comida fija» don't take
 * a moved dish (nor give one); anything else moves or swaps.
 */
export function moveClosedReason(
  days: readonly DayMenu[],
  skippedDays: readonly number[] | null | undefined,
  from: { day: number; meal: string },
  to: { day: number; meal: string },
): MoveClosedReason | null {
  const skipped = new Set(skippedDays ?? [])
  if (skipped.has(to.day) || skipped.has(from.day)) return 'saltado'
  if (isFixedMealSlot(days[to.day]?.[to.meal]) || isFixedMealSlot(days[from.day]?.[from.meal])) return 'fija'
  return null
}

/**
 * What a change by position expects to find (2026-11-10). The web draws its
 * changes at once and sends them one after the other; if one fails, the next
 * one's «position 1» may no longer be the dish the person touched. Each such
 * request carries the dish (`dishKey`) or the meal (`slotKey`) it saw, and the
 * route answers 409 `MENU_CHANGED` when the week no longer has it there.
 */
export function dishKey(dish: Dish | null | undefined): string {
  if (!dish) return '∅'
  return dish.kind === 'recipe' ? `r:${dish.recipeId}` : `n:${dish.text}`
}

/** The whole meal: its dishes in order, `∅` when the day doesn't have it. */
export function slotKey(slot: MealSlot | null | undefined): string {
  if (!slot) return '∅'
  return `[${(slot.dishes ?? []).map(dishKey).join('|')}]`
}

/** Error code of the 409 a route answers when the expectation doesn't hold. */
export const MENU_CHANGED_CODE = 'MENU_CHANGED'

/**
 * PRO-1175 (D-182, «Fijar» con el bloqueo implícito): a meal is kept when the
 * week is redone («Que no cambie si rehago la semana») when the household
 * chose its dish by hand (a recipe from the picker, a written dish, a dish
 * added) or asked for it. The lock never blocks a change to that meal: it only
 * protects it from «Rehacer la semana», «Vaciar semana» and «Saltar día».
 * Pure: a copy of `locked` with (day, meal) on or off.
 */
export function withLock(locked: LockedSlots | null | undefined, day: number, meal: string, on: boolean): LockedSlots {
  const out: LockedSlots = { ...(locked ?? {}) }
  const key = String(day)
  const dayLocks = { ...(out[key] ?? {}) }
  if (on) dayLocks[meal] = true
  else delete dayLocks[meal]
  if (Object.keys(dayLocks).length > 0) out[key] = dayLocks
  else delete out[key]
  return out
}

/** Pure: a slot moved (or swapped) by drag and drop takes its lock with it. */
export function swapLocks(locked: LockedSlots | null | undefined, a: { day: number; meal: string }, b: { day: number; meal: string }): LockedSlots {
  const isA = !!locked?.[String(a.day)]?.[a.meal]
  const isB = !!locked?.[String(b.day)]?.[b.meal]
  return withLock(withLock(locked, a.day, a.meal, isB), b.day, b.meal, isA)
}
