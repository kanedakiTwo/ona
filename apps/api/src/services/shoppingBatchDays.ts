import { addDaysIso, isBatchCooked, isValidBatchDate, type DayMenu, type MealSlot } from '@ona/shared'

/**
 * PRO-1401 (Dani y Sara, 2026-12-05 → 12-30; `specs/shopping.md` → «El día
 * de lote»): the rolling list puts each dish on the day it is **cooked**, not
 * the day it is eaten. A dish cooked in a batch (`batchDate`, PRO-1046) and
 * the leftovers of that batch are bought for the batch day: on Saturday 5,
 * «Mañana» (Sunday 6) shows what the Sunday's lote needs, and those lines say
 * «Esta semana», not «La que viene» (the Monday it is eaten). A batch day
 * before the range was already bought and cooked: it is not on the list.
 *
 * `weeks` are the menus by Monday, their leftovers already resolved
 * (`withLeftoverBatches`); the answer has one `DayMenu` per date of
 * `[from, to]`. A moved dish keeps its slot (diners, «Solo hoy», táper) under
 * a `lote:<date>:<meal>` key, which no meal cutoff of today drops. Pure.
 */
export function rangeDaysByCookDate(
  weeks: ReadonlyMap<string, ReadonlyArray<DayMenu | null | undefined>>,
  from: string,
  to: string,
): DayMenu[] {
  const byDate = new Map<string, DayMenu>()
  const dayOf = (date: string) => {
    let d = byDate.get(date)
    if (!d) byDate.set(date, (d = {}))
    return d
  }
  for (const [weekStart, days] of weeks) {
    // Where each batch dish of this week is cooked: `${day}|${meal}|${pos}` → batch date.
    const batchOf = new Map<string, string>()
    days.forEach((day, i) => {
      for (const [meal, slot] of Object.entries(day ?? {})) {
        ;(slot?.dishes ?? []).forEach((dish, pos) => {
          if (isBatchCooked(dish) && isValidBatchDate(dish.batchDate, addDaysIso(weekStart, i))) batchOf.set(`${i}|${meal}|${pos}`, dish.batchDate)
        })
      }
    })
    days.forEach((day, i) => {
      const date = addDaysIso(weekStart, i)
      const here = dayOf(date)
      for (const [meal, slot] of Object.entries(day ?? {}) as [string, MealSlot | undefined][]) {
        if (!slot) continue
        const stay: MealSlot['dishes'] = []
        const moved = new Map<string, MealSlot['dishes']>()
        ;(slot.dishes ?? []).forEach((dish, pos) => {
          const src =
            dish.kind === 'recipe' && dish.variant === 'leftover' && dish.leftoverOf
              ? `${dish.leftoverOf.day}|${dish.leftoverOf.meal}|${dish.leftoverOf.dishPosition ?? 0}`
              : `${i}|${meal}|${pos}`
          const batchDate = batchOf.get(src)
          if (!batchDate) return void stay.push(dish)
          moved.set(batchDate, [...(moved.get(batchDate) ?? []), dish])
        })
        if (moved.size === 0) {
          here[meal] = slot
          continue
        }
        if (stay.length > 0) here[meal] = { ...slot, dishes: stay }
        for (const [batchDate, dishes] of moved) dayOf(batchDate)[`lote:${date}:${meal}`] = { ...slot, dishes }
      }
    })
  }
  const out: DayMenu[] = []
  for (let date = from; date <= to; date = addDaysIso(date, 1)) out.push(byDate.get(date) ?? {})
  return out
}
