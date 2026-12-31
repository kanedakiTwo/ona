import { isBatchCooked, type Dish, type MealDishCounts, type Course, type Meal, type MealSlot, type DayMenu, type RecipeDish } from '@ona/shared'

export function addDish(dishes: Dish[], next: Dish): Dish[] {
  return [...dishes, next]
}

export function removeDishAt(dishes: Dish[], index: number): Dish[] {
  if (index < 0 || index >= dishes.length) {
    throw new Error(`removeDishAt: index ${index} out of range (length ${dishes.length})`)
  }
  return [...dishes.slice(0, index), ...dishes.slice(index + 1)]
}

export function reorderDish(dishes: Dish[], from: number, to: number): Dish[] {
  if (from < 0 || from >= dishes.length || to < 0 || to >= dishes.length) {
    throw new Error(`reorderDish: index out of range`)
  }
  if (from === to) return dishes
  const next = [...dishes]
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)
  return next
}

/**
 * Patch a single dish. Fields that don't apply to the dish's kind are silently
 * ignored (e.g. `text` on a recipe dish, `course` on a note dish). This
 * lets the route handler accept a uniform body shape without dispatching on kind.
 */
export interface DishPatch {
  text?: string
  course?: Course | null
  /** «Son sobras de otro día» (`cooked`) on a dish already in the menu (2026-10-20); never on a leftover. */
  variant?: 'planned' | 'freezer' | 'cooked'
  /** PRO-1046: cooked in the batch of that day (YYYY-MM-DD), or null to cook it on its own day. Checked by the route. */
  batchDate?: string | null
}

export function patchDish(dishes: Dish[], index: number, patch: DishPatch): Dish[] {
  if (index < 0 || index >= dishes.length) {
    throw new Error(`patchDish: index ${index} out of range`)
  }
  const current = dishes[index]
  const next: Dish =
    current.kind === 'recipe'
      ? {
          ...current,
          ...(patch.course !== undefined && { course: patch.course }),
          ...(patch.variant !== undefined && current.variant !== 'leftover' && { variant: patch.variant }),
          ...(patch.batchDate !== undefined && current.variant !== 'leftover' && { batchDate: patch.batchDate }),
        }
      : patch.text !== undefined && patch.text !== current.text
        ? // Written by hand now: no longer the week type's (PRO-1186's chip goes).
          (({ fromWeekType: _w, fixedDish: _f, ...rest }) => ({ ...rest, text: patch.text! }))(current)
        : current
  // A táper is already cooked: it isn't in any batch (PRO-1046).
  if (next.kind === 'recipe' && next.batchDate && (next.variant === 'freezer' || next.variant === 'cooked' || next.variant === 'fridge')) {
    const { batchDate: _b, ...rest } = next
    return [...dishes.slice(0, index), rest, ...dishes.slice(index + 1)]
  }
  return [...dishes.slice(0, index), next, ...dishes.slice(index + 1)]
}

/**
 * PRO-1347: another recipe in place of a dish cooked in a batch stays in that
 * batch (Dani y Sara, 2026-12-28: the generated week had Monday in Sunday's
 * lote; Mimo put their pollo a la cerveza there and Monday was «Empezar a
 * cocinar · 8 raciones» again). «Lo cocino su día» takes it out. Pure.
 */
export function keepBatchOf(previous: Dish | null | undefined, next: RecipeDish): RecipeDish {
  return isBatchCooked(previous) ? { ...next, batchDate: previous.batchDate } : next
}

/**
 * True when a leftover somewhere in the week points at this dish: it is the
 * batch that gets cooked, so it can't become a freezer táper (PRO-82).
 */
export function isLeftoverSource(days: DayMenu[], day: number, meal: string, position: number): boolean {
  return days.some((d) =>
    Object.values(d ?? {}).some((slot) =>
      (slot?.dishes ?? []).some(
        (x) =>
          x.kind === 'recipe' &&
          x.variant === 'leftover' &&
          x.leftoverOf?.day === day &&
          x.leftoverOf?.meal === meal &&
          (x.leftoverOf?.dishPosition ?? 0) === position,
      ),
    ),
  )
}

export function dishCountFor(meal: Meal, counts: MealDishCounts): 1 | 2 | 3 {
  return counts[meal] ?? 1
}

/**
 * Convention map: number of dishes → courses to ask the matcher for.
 *   1 → [null]                       (no course constraint; matcher restricts to main/null)
 *   2 → ['starter', 'main']
 *   3 → ['starter', 'main', 'dessert']
 */
export function coursesFor(count: 1 | 2 | 3): (Course | null)[] {
  if (count === 1) return [null]
  if (count === 2) return ['starter', 'main']
  return ['starter', 'main', 'dessert']
}

/**
 * The slot with new dishes, keeping the rest of it — above all `servings`
 * («Solo hoy: N»). PRO-102: changing a dish with Mimo (`swap_meal`) used to
 * write `{ dishes }` alone, and the Ruiz family's «Solo hoy: 4» went back to
 * the household's 5.
 */
export function slotWithDishes(slot: MealSlot | null | undefined, dishes: Dish[]): MealSlot {
  return { ...(slot ?? {}), dishes }
}

/** Moved to `@ona/shared` (2026-11-10): the web draws the same move before the server answers. */
export { moveSlotInWeek } from '@ona/shared'
