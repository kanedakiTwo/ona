/**
 * «Tu semana tipo» a pantalla completa (2026-12-12): what each cell of the
 * board says. Pure, so the rules are unit-tested
 * (apps/api/src/tests/weekTypeBoard.test.ts).
 *
 * The time is per day (Miguel, 12-dic): the `time_available` the menu already
 * uses (`weekTimeBudgets`, `@ona/shared`): what the household said in the
 * sign-up («Lo mínimo», «Rápido»…) or told Mimo since; without it, the
 * generator's own default.
 */
import { minutesText, type DayTimeBudget, type Meal, type WeekTypeSlot } from "@ona/shared"

/** The time chips of a day, in order (the sign-up's own limits: 20 min, half an hour; plus an hour). */
export const DAY_TIME_CHOICES: ReadonlyArray<{ minutes: number; label: string }> = [
  { minutes: 20, label: "Hasta 20 min" },
  { minutes: 30, label: "Hasta media hora" },
  { minutes: 60, label: "Hasta una hora" },
]

export interface DayTimeCell {
  /** «Preparar»: the cook's own time, at most. */
  prep: string
  /** «Total»: from starting to the table, at most. */
  total: string
  /** One line for the phone's day column. */
  short: string
  /** No limit that day («Sin prisa»). */
  slow: boolean
  /** What a screen reader hears. */
  label: string
}

/**
 * Pure: a day's limit as the board shows it. «activo» limits only the cook's
 * time (it may then cook by itself); «total», the whole thing (so the
 * preparation fits in it too); none, «Sin prisa».
 */
export function dayTimeCell(budget: DayTimeBudget | null | undefined): DayTimeCell {
  if (!budget || !(budget.minutes > 0)) {
    return { prep: "Sin límite", total: "Sin límite", short: "Sin prisa", slow: true, label: "sin prisa, sin límite de tiempo" }
  }
  const t = minutesText(budget.minutes)
  if (budget.mode === "activo") {
    return { prep: t, total: "Sin límite", short: `Preparar ${t}`, slow: false, label: `preparar como mucho ${t}, aunque luego se haga solo` }
  }
  return { prep: t, total: t, short: `${t} en total`, slow: false, label: `como mucho ${t} en total, de empezar a la mesa` }
}

/** Pure: how many eat in a slot, and whether it differs from the household's usual number (drawn in terracotta). */
export function slotDiners(slot: WeekTypeSlot, householdDiners: number): { n: number; differs: boolean } {
  const n = slot.diners ?? householdDiners
  return { n, differs: n !== householdDiners }
}

const OFF_TEXT: Record<Meal, { long: string; short: string }> = {
  breakfast: { long: "Sin desayuno", short: "No hay" },
  lunch: { long: "No comemos en casa", short: "Fuera" },
  snack: { long: "Sin merienda", short: "No hay" },
  dinner: { long: "No cenamos en casa", short: "Fuera" },
}

/** Pure: what a «no hay» slot says (lunch and dinner: eaten out; breakfast and snack: there's none). */
export function offSlotText(meal: Meal): { long: string; short: string } {
  return OFF_TEXT[meal]
}

