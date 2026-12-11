import { addDaysIso, weekdayNameOfIso, type DayMenu } from '@ona/shared'
import { mealEntriesForDay } from '../menuText.js'

/**
 * PRO-1384: what `get_menu_history` reads of each past week — the dishes
 * planned in every meal (multi-dish slots: recipes and written dishes) and
 * whether the meal was marked as eaten (`slot.eaten`, PRO-185). It used to
 * look for a `recipeName` on the slot, gone since the multi-dish menus, so
 * every week came back empty.
 */

export interface MenuHistoryMeal {
  date: string
  weekday: string
  meal: string
  label: string
  dishes: string[]
  eaten: boolean
}

export interface MenuHistoryWeek {
  weekStart: string
  meals: MenuHistoryMeal[]
}

/** Pure: one menu row → its meals with dishes, Monday first. */
export function menuHistoryWeek(weekStart: string, days: unknown): MenuHistoryWeek {
  const meals: MenuHistoryMeal[] = []
  const list = Array.isArray(days) ? (days as DayMenu[]) : []
  list.forEach((day, i) => {
    const date = addDaysIso(weekStart, i)
    for (const entry of mealEntriesForDay(day)) {
      meals.push({
        date,
        weekday: weekdayNameOfIso(date),
        meal: entry.meal,
        label: entry.label,
        dishes: entry.dishes,
        eaten: day?.[entry.meal]?.eaten === true,
      })
    }
  })
  return { weekStart, meals }
}

/** Pure: the line Mimo reads for one week. */
export function menuHistoryLine(week: MenuHistoryWeek): string {
  if (week.meals.length === 0) return `Semana del ${week.weekStart}: sin platos en el menu.`
  const meals = week.meals
    .map((m) => `${m.weekday} ${m.date.slice(5)} ${m.label}: ${m.dishes.join(' + ')}${m.eaten ? ' (comida)' : ''}`)
    .join('; ')
  return `Semana del ${week.weekStart}: ${meals}.`
}
