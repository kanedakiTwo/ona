"use client"

/**
 * «Mover a otro día…» (PRO-1031): the way to move a meal without dragging,
 * from its «···» in Vista día and in Vista semana (and with a screen reader
 * or the keyboard). The week's 7 days, each with its meals and the dish they
 * have: tapping an empty meal moves it there («Mover aquí»), a meal with a
 * dish swaps the two («Intercambiar»). A day «sin cocinar» and a «comida
 * fija» don't take it (greyed, not buttons). The page checks the week and
 * moves (`requestMove`): the sheet only says where.
 */
import { isFixedMealSlot, type DayMenu, type MealSlot } from "@ona/shared"
import { MenuSheet } from "@/components/menu/MenuSheet"
import { shortRecipeName } from "@/lib/recipeView"
import { mealLabel } from "@/lib/labels"

const DAY_NAMES = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"]
const MEAL_ORDER = ["breakfast", "lunch", "snack", "dinner"] as const

export interface SlotAt {
  day: number
  meal: string
}

/** Pure: what a meal holds, in a few words («Tortilla de patatas», «Lentejas + 1»). */
export function slotDishLine(slot: MealSlot | undefined): string | null {
  const dishes = slot?.dishes ?? []
  if (dishes.length === 0) return null
  const first = dishes[0]
  const name = first.kind === "recipe" ? shortRecipeName(first.recipeName ?? "Receta") : first.text
  return dishes.length > 1 ? `${name} + ${dishes.length - 1}` : name
}

export function MoveMealSheet({
  open,
  onClose,
  from,
  days,
  skippedDays,
  dayDate,
  onPick,
}: {
  open: boolean
  onClose: () => void
  /** The meal being moved. */
  from: SlotAt | null
  days: DayMenu[]
  skippedDays: number[]
  /** Day of the month of each weekday (`8`). */
  dayDate: (day: number) => number
  onPick: (to: SlotAt) => void
}) {
  if (!from) return null
  const skipped = new Set(skippedDays)
  // The meals the week has somewhere, and the one being moved.
  const meals = MEAL_ORDER.filter((m) => m === from.meal || days.some((d) => d?.[m] != null))
  const fromLine = slotDishLine(days[from.day]?.[from.meal]) ?? mealLabel(from.meal)

  return (
    <MenuSheet
      open={open}
      onClose={onClose}
      eyebrow={`${mealLabel(from.meal)} · ${DAY_NAMES[from.day].toLowerCase()} ${dayDate(from.day)}`}
      title="Mover a otro día"
      sheet="comida"
    >
      <p className="-mt-1 mb-3 text-[13.5px] leading-snug text-ink-muted">
        Elige dónde va «{fromLine}». Si ahí ya hay un plato, se intercambian.
      </p>
      <ol className="flex flex-col gap-2" data-testid="move-meal-days">
        {days.map((day, d) => (
          <li key={d} className="rounded-2xl border border-border-soft bg-paper px-3 py-2">
            <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-ink-muted">
              {DAY_NAMES[d]} {dayDate(d)}
              {skipped.has(d) && <span className="ml-2 font-medium normal-case tracking-normal">· Sin cocinar</span>}
            </p>
            {!skipped.has(d) && (
              <ul className="mt-1 flex flex-col">
                {meals.map((meal) => {
                  const slot = day?.[meal]
                  const here = d === from.day && meal === from.meal
                  const fixed = isFixedMealSlot(slot)
                  const line = slotDishLine(slot)
                  const name = `${DAY_NAMES[d]}, ${mealLabel(meal).toLowerCase()}: ${line ?? "vacío"}`
                  const hint = here ? "Está aquí" : fixed ? "Comida fija" : line ? "Intercambiar" : "Mover aquí"
                  return (
                    <li key={meal}>
                      <button
                        type="button"
                        disabled={here || fixed}
                        aria-label={here || fixed ? `${name} (${hint.toLowerCase()})` : `${name}. ${hint}`}
                        data-move-target={`${d}-${meal}`}
                        onClick={() => onPick({ day: d, meal })}
                        className="flex min-h-[44px] w-full items-center gap-3 rounded-xl px-1 text-left transition-colors hover:bg-cream-deep disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent focus-visible:outline-2 focus-visible:outline-ink"
                      >
                        <span className="w-[72px] shrink-0 text-[11px] uppercase tracking-[0.12em] text-ink-muted">{mealLabel(meal)}</span>
                        <span className={`min-w-0 flex-1 truncate text-[14.5px] ${line ? "text-ink" : "italic text-ink-muted"}`}>{line ?? "Vacío"}</span>
                        <span className="shrink-0 text-[12.5px] font-medium text-terracotta-deep">{hint}</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </li>
        ))}
      </ol>
    </MenuSheet>
  )
}
