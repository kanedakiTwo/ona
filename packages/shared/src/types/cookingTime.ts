/**
 * Time to cook per weekday (PRO-138). «Una cosa es tener poco tiempo para
 * cocinar y otra poco tiempo para dedicar»: a day has two limits, each
 * optional (Miguel, 2026-12-15: «los dos a la vez»): the cook's own time
 * («preparar», hands-on) and the recipe's total time («hasta la mesa»). A
 * recipe fits the day when it keeps to both.
 *
 * Stored in the `time_available` memory fact, one entry per weekday:
 *   - `{ activo?: N, total?: N }` (since 2026-12-15, the one written now);
 *   - a plain number (the original shape) = N minutes in total;
 *   - `{ mode: 'total' | 'activo', minutes }` (until 2026-12-15: one limit).
 * The older two are still read, as the limit they had. A missing day, 0
 * minutes or no limit = no limit that day.
 */
import { z } from 'zod'
import { isTaperVariant } from './menuDish.js'

export const COOKING_WEEKDAYS = [
  'lunes',
  'martes',
  'miercoles',
  'jueves',
  'viernes',
  'sabado',
  'domingo',
] as const
export type CookingWeekday = (typeof COOKING_WEEKDAYS)[number]

export const TIME_BUDGET_MODES = ['total', 'activo'] as const
export type TimeBudgetMode = (typeof TIME_BUDGET_MODES)[number]

/**
 * One day's limits, in minutes: `activo` = the cook's own time at most
 * (it may then cook by itself), `total` = from starting to the table. At
 * least one of them, > 0 (no limit at all is `null`).
 */
export interface DayTimeBudget {
  activo?: number
  total?: number
}

const minutesSchema = z.number().int().min(0).max(480)

/** One weekday's value in `time_available`: the two limits, or an older shape. */
export const dayTimeBudgetSchema = z.union([
  minutesSchema,
  // Before 2026-12-15: one limit. First, so the object below doesn't swallow it.
  z.object({ mode: z.enum(TIME_BUDGET_MODES), minutes: minutesSchema }),
  z.object({ activo: minutesSchema.optional(), total: minutesSchema.optional() }).strict(),
])

const positiveMinutes = (n: unknown): number | undefined => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : undefined)

/** Normalise one stored day value. Null = no limit (missing, 0 or malformed). */
export function toDayTimeBudget(raw: unknown): DayTimeBudget | null {
  if (typeof raw === 'number') {
    const total = positiveMinutes(raw)
    return total ? { total } : null
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const r = raw as { mode?: unknown; minutes?: unknown; activo?: unknown; total?: unknown }
    if ('mode' in r || 'minutes' in r) {
      const minutes = positiveMinutes(r.minutes)
      if (!minutes) return null
      return r.mode === 'activo' ? { activo: minutes } : { total: minutes }
    }
    const out: DayTimeBudget = {}
    const activo = positiveMinutes(r.activo)
    const total = positiveMinutes(r.total)
    if (activo) out.activo = activo
    if (total) out.total = total
    return activo || total ? out : null
  }
  return null
}

/** The limits for one day (0 = Monday … 6 = Sunday) from a `time_available` value. */
export function dayTimeBudget(timeAvailable: unknown, dayIndex: number): DayTimeBudget | null {
  if (!timeAvailable || typeof timeAvailable !== 'object' || Array.isArray(timeAvailable)) return null
  const key = COOKING_WEEKDAYS[dayIndex]
  if (!key) return null
  return toDayTimeBudget((timeAvailable as Record<string, unknown>)[key])
}

/** Every limited day, indexed 0 (Monday) … 6 (Sunday). */
export function timeBudgetsByDay(timeAvailable: unknown): Record<number, DayTimeBudget> {
  const out: Record<number, DayTimeBudget> = {}
  for (let i = 0; i < COOKING_WEEKDAYS.length; i++) {
    const b = dayTimeBudget(timeAvailable, i)
    if (b) out[i] = b
  }
  return out
}

/** Same limits? (Both absent counts as the same.) */
export function sameDayTimeBudget(a: DayTimeBudget | null | undefined, b: DayTimeBudget | null | undefined): boolean {
  return (a?.activo ?? 0) === (b?.activo ?? 0) && (a?.total ?? 0) === (b?.total ?? 0)
}

/** «15 min de trabajo» / «30 min en total» / «20 min de trabajo · 45 min en total». */
export function formatDayTimeBudget(b: DayTimeBudget): string {
  return [b.activo ? `${b.activo} min de trabajo` : '', b.total ? `${b.total} min en total` : ''].filter(Boolean).join(' · ')
}

// ─── The onboarding question ─────────────────────────────────────

/**
 * «Entre semana, ¿cómo te gusta cocinar?» — one tap in the onboarding, in
 * this order. The weekend is «sin prisa», except with «Lo mínimo» (every day).
 */
export const WEEKDAY_COOKING_CHOICES = ['lo_minimo', 'rapido', 'poco_trabajo', 'sin_prisa'] as const
export type WeekdayCookingChoice = (typeof WEEKDAY_COOKING_CHOICES)[number]

/** The answers as the sign-up shows them (title and the line below). */
export const WEEKDAY_COOKING_LABELS: Record<WeekdayCookingChoice, { label: string; desc: string }> = {
  lo_minimo: { label: 'Lo mínimo', desc: 'Cosas sencillas: veinte minutos y a la mesa' },
  rapido: { label: 'Rápido', desc: 'En media hora, a la mesa' },
  poco_trabajo: { label: 'Poco rato de trabajo', desc: 'Aunque luego se haga solo' },
  sin_prisa: { label: 'Sin prisa', desc: 'Me da igual lo que tarde' },
}

/**
 * «Lo mínimo» (reenfoque, 2026-12-10): hands-on ≤ 20 min, the seven days
 * (15 until 2026-12-11; with 20, 330 of the 513 published recipes fit).
 */
export const MINIMAL_ACTIVE_MINUTES = 20
/** «Rápido»: total ≤ 30 min. */
export const QUICK_TOTAL_MINUTES = 30
/** «Poco rato de trabajo»: hands-on ≤ 20 min, total free. */
export const LITTLE_WORK_ACTIVE_MINUTES = 20

/**
 * The `time_available` value an onboarding answer stores. «Sin prisa» is an
 * empty object: an explicit «no limit» (so the «Rapidez» fallback doesn't
 * cap the week either). «Lo mínimo» caps the seven days; the others, Monday
 * to Friday.
 */
export function timeAvailableForChoice(choice: WeekdayCookingChoice): Partial<Record<CookingWeekday, DayTimeBudget>> {
  if (choice === 'sin_prisa') return {}
  const budget: DayTimeBudget =
    choice === 'lo_minimo'
      ? { activo: MINIMAL_ACTIVE_MINUTES }
      : choice === 'rapido'
        ? { total: QUICK_TOTAL_MINUTES }
        : { activo: LITTLE_WORK_ACTIVE_MINUTES }
  const days = choice === 'lo_minimo' ? COOKING_WEEKDAYS : COOKING_WEEKDAYS.slice(0, 5)
  const out: Partial<Record<CookingWeekday, DayTimeBudget>> = {}
  for (const d of days) out[d] = { ...budget }
  return out
}

// ─── The sign-up's two time questions (prueba de cero, 2026-12-11) ───

/**
 * «¿Cuánto rato quieres estar cocinando?» — the minutes of the cook's own
 * time, in this order; «Menos de 20 minutos» comes marked. Replaced the four
 * answers of `WEEKDAY_COOKING_CHOICES` (they mixed the work and the time to
 * the table, and let pick only one).
 */
export const COOK_MINUTES_CHOICES = [20, 30, 60] as const
export type CookMinutesChoice = (typeof COOK_MINUTES_CHOICES)[number]

export const COOK_MINUTES_LABELS: Record<CookMinutesChoice, string> = {
  20: 'Menos de 20 minutos',
  30: 'Una media hora',
  60: 'Hasta una hora',
}

/** «¿Puede quedarse algo haciéndose solo?» — «Sí» comes marked. */
export const LEAVE_COOKING_LABELS = { yes: 'Sí', no: 'No, lo quiero pronto en la mesa' } as const

/**
 * The `time_available` the two answers store: Monday to Friday, the minutes
 * they want to be cooking — of their own work when something can be left
 * cooking by itself («Sí»: an oven dish of 1 h with 15 min of work fits), of
 * the whole recipe when they want it soon on the table («No»). The weekend,
 * no limit («sin prisa»). Each day is the default of that day in «Tu semana
 * tipo», which changes it day by day.
 */
export function timeAvailableForAnswers(minutes: CookMinutesChoice, leaveCooking: boolean): Partial<Record<CookingWeekday, DayTimeBudget>> {
  const out: Partial<Record<CookingWeekday, DayTimeBudget>> = {}
  for (const d of COOKING_WEEKDAYS.slice(0, 5)) out[d] = leaveCooking ? { activo: minutes } : { total: minutes }
  return out
}

/**
 * Per-day time limits the menu uses (0 = Monday), PRO-138. A stored
 * `time_available` wins — even an empty one, which is the onboarding's
 * «Sin prisa» (no limit); both sign-ups store the answer (the web asks it,
 * «Lo mínimo» preselected; WhatsApp saves «Lo mínimo» when nothing was said).
 * Without one (households from before), a user who chose priority "quick"
 * or cooks "rarely" gets ≤ 30 min in total Mon–Fri; anyone else, no limit.
 * The generator and «Tu semana tipo» read it from here, so they never disagree.
 */
export function weekTimeBudgets(
  timeAvailable: unknown,
  user: { priority?: string | null; cookingFreq?: string | null },
): Record<number, DayTimeBudget> {
  if (timeAvailable && typeof timeAvailable === 'object' && !Array.isArray(timeAvailable)) {
    return timeBudgetsByDay(timeAvailable)
  }
  const out: Record<number, DayTimeBudget> = {}
  if (user.priority !== 'quick' && user.cookingFreq !== 'rarely') return out
  for (let d = 0; d < 5; d++) out[d] = { total: QUICK_TOTAL_MINUTES }
  return out
}

/**
 * «Tu semana tipo»: the `time_available` to save when one day changes, in
 * the two-limit shape. The other six keep what the menu uses today
 * (`weekTimeBudgets`, so a household without a saved time doesn't lose the
 * default of its other days); `null` = no limit that day (the day is left
 * out).
 */
export function timeAvailableWithDay(
  timeAvailable: unknown,
  user: { priority?: string | null; cookingFreq?: string | null },
  day: number,
  budget: DayTimeBudget | null,
): Partial<Record<CookingWeekday, DayTimeBudget>> {
  const now = weekTimeBudgets(timeAvailable, user)
  const out: Partial<Record<CookingWeekday, DayTimeBudget>> = {}
  COOKING_WEEKDAYS.forEach((key, d) => {
    const b = toDayTimeBudget(d === day ? budget : now[d])
    if (b) out[key] = b
  })
  return out
}

/**
 * What Mimo (or the sign-up's free text) says about the time, on top of what
 * is saved (2026-12-15): only the days it names change, and in a day only
 * the limit it names — «los jueves, una hora en total» keeps Thursday's
 * «preparar». 0 takes a limit away (`{ activo: 0, total: 0 }` = no limit
 * that day). The older shapes say one limit (a plain number, the total;
 * `{ mode, minutes }`, that one), and with 0 they meant no limit that day.
 */
export function mergeTimeAvailable(stored: unknown, said: unknown): Partial<Record<CookingWeekday, DayTimeBudget>> {
  const incoming = said && typeof said === 'object' && !Array.isArray(said) ? (said as Record<string, unknown>) : {}
  const out: Partial<Record<CookingWeekday, DayTimeBudget>> = {}
  COOKING_WEEKDAYS.forEach((key, d) => {
    const now: { activo?: number; total?: number } = { ...(dayTimeBudget(stored, d) ?? {}) }
    const raw = incoming[key]
    const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as { mode?: unknown; minutes?: unknown; activo?: unknown; total?: unknown }) : null
    if (typeof raw === 'number' || (r && ('mode' in r || 'minutes' in r))) {
      // An older shape: one limit; 0 meant «no limit that day».
      const minutes = typeof raw === 'number' ? raw : typeof r?.minutes === 'number' ? r.minutes : 0
      if (minutes > 0) now[r?.mode === 'activo' ? 'activo' : 'total'] = minutes
      else {
        delete now.activo
        delete now.total
      }
    } else if (r) {
      if (typeof r.activo === 'number') now.activo = r.activo
      if (typeof r.total === 'number') now.total = r.total
    }
    const b = toDayTimeBudget(now)
    if (b) out[key] = b
  })
  return out
}

// ─── Recipe side ──────────────────────────────────────────────────

export interface RecipeTimes {
  prepTime?: number | null
  cookTime?: number | null
  activeTime?: number | null
  totalTime?: number | null
}

const positive = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0

/** Total time: `totalTime`, else `prepTime + cookTime` (null when neither is known). */
export function recipeTotalMinutes(r: RecipeTimes): number | null {
  if (positive(r.totalTime)) return r.totalTime
  if (positive(r.prepTime) || positive(r.cookTime)) return (r.prepTime ?? 0) + (r.cookTime ?? 0)
  return null
}

/** Hands-on time: `activeTime`, else `prepTime` (null when neither is known). */
export function recipeActiveMinutes(r: RecipeTimes): number | null {
  if (positive(r.activeTime)) return r.activeTime
  if (positive(r.prepTime)) return r.prepTime
  return null
}

/**
 * Does a recipe fit a day's limits? No limit → always. With both, it keeps
 * to both (2026-12-15). Each limit needs the time it is about (hands-on or
 * total): a recipe without it does not pass.
 */
export function fitsTimeBudget(r: RecipeTimes, budget: DayTimeBudget | null | undefined): boolean {
  if (!budget) return true
  if (budget.activo && budget.activo > 0) {
    const active = recipeActiveMinutes(r)
    if (active == null || active > budget.activo) return false
  }
  if (budget.total && budget.total > 0) {
    const total = recipeTotalMinutes(r)
    if (total == null || total > budget.total) return false
  }
  return true
}

/** Both limits times `factor` (the matcher's «double the day's limit» before none). */
export function scaleDayTimeBudget(b: DayTimeBudget, factor: number): DayTimeBudget {
  const out: DayTimeBudget = {}
  if (b.activo) out.activo = b.activo * factor
  if (b.total) out.total = b.total * factor
  return out
}

// ─── D-1028: 30 minutes of your time, at most ─────────────────────

/**
 * «Comida rica de verdad… con 30 minutos de tu tiempo como mucho» (the
 * kitchen manifesto, D-1028). The menu's draw keeps every dish within this
 * much hands-on time, whatever the total (a cocido of 2 h with 20 min of
 * work is an everyday dish), except on a special occasion: a holiday, a meal
 * with guests, or a recipe the household chose itself.
 */
export const EVERYDAY_WORK_MINUTES = 30

/**
 * Does a recipe stay within an everyday cap of hands-on time? `activeTime`,
 * else `prepTime`; a recipe with neither passes (nothing to go by).
 */
export function fitsEverydayWork(r: RecipeTimes, cap: number = EVERYDAY_WORK_MINUTES): boolean {
  const minutes = recipeActiveMinutes(r)
  return minutes == null || minutes <= cap
}

/**
 * «Preparación 25 min · Cocción 40 min» (Miguel, 2026-12-03; «25 min de
 * trabajo · 2 h en total» since D-1028): the preparation is the cook's own
 * time only (`activeTime`, else `prepTime`), never the time on the heat; the
 * cooking is `cookTime`. The total follows only when waits (resting, rising,
 * marinating) make it longer than both together («· 1 h 30 min en total»).
 * Without a preparation time: the cooking, or just the total («40 min»);
 * without any, ''.
 */
export function workTimeLabel(r: RecipeTimes): string {
  const active = recipeActiveMinutes(r)
  const total = recipeTotalMinutes(r)
  const cook = positive(r.cookTime) ? r.cookTime : null
  const parts: string[] = []
  if (active != null) parts.push(`Preparación ${minutesText(active)}`)
  if (cook != null) parts.push(`Cocción ${minutesText(cook)}`)
  if (parts.length === 0) return total != null ? minutesText(total) : ''
  if (total != null && total > (active ?? 0) + (cook ?? 0)) parts.push(`${minutesText(total)} en total`)
  return parts.join(' · ')
}

/** «Prep. 25 min · Cocción 40 min»: the same, short, for a narrow line (the swipe cards). '' without either. */
export function prepCookShort(r: RecipeTimes): string {
  const active = recipeActiveMinutes(r)
  const cook = positive(r.cookTime) ? r.cookTime : null
  return [active != null ? `Prep. ${minutesText(active)}` : '', cook != null ? `Cocción ${minutesText(cook)}` : ''].filter(Boolean).join(' · ')
}

/** Up to this much waiting on top of the work, a dish's card says only one time. */
export const WAIT_SLACK_MINUTES = 5

/**
 * A menu dish's time on its card (reenfoque, 2026-12-11), for every
 * household: the cook's own time first. Total equal to the work, or at most
 * 5 minutes more → «12 min»; more than that → «5 min tuyos · 45 en total»
 * (over an hour: «· 1 h 30 min en total»). Without the work: the total, as
 * before; without either, ''. `active` / `total` as `recipeActiveMinutes` /
 * `recipeTotalMinutes` give them.
 */
export function workTotalLabel(active: number | null, total: number | null): string {
  if (active == null || !(active > 0)) return total != null && total > 0 ? minutesText(total) : ''
  if (total == null || total - active <= WAIT_SLACK_MINUTES) return minutesText(active)
  const totalText = Math.round(total) < 60 ? String(Math.round(total)) : minutesText(total)
  return `${minutesText(active)} tuyos · ${totalText} en total`
}

/** The same, from a recipe's times. */
export function dishTimeLabel(r: RecipeTimes): string {
  return workTotalLabel(recipeActiveMinutes(r), recipeTotalMinutes(r))
}

/** 41 → «41 min»; 90 → «1 h 30 min»; 120 → «2 h». */
export function minutesText(min: number): string {
  const rounded = Math.round(min)
  const h = Math.floor(rounded / 60)
  const m = rounded % 60
  if (h === 0) return `${m} min`
  return m === 0 ? `${h} h` : `${h} h ${m} min`
}

/**
 * «Esta semana: 2 h 40 min de cocina» (D-1028): the hands-on minutes of the
 * week's dishes with a recipe, read from the dish's hydrated times (each
 * recipe as many times as it appears; a táper — leftovers, freezer, fridge,
 * already cooked — is not cooked again; a day marked «sin cocinar» adds
 * nothing). Null when no dish has a time.
 */

export function weekWorkMinutes(
  days: ReadonlyArray<Record<string, { dishes?: ReadonlyArray<{ kind: string; leftoverOf?: unknown; variant?: string | null } & RecipeTimes> } | null | undefined> | null | undefined>,
  skippedDays: Iterable<number> = [],
): number | null {
  const skipped = new Set(skippedDays)
  let sum = 0
  let any = false
  days.forEach((day, dayIndex) => {
    if (skipped.has(dayIndex)) return
    for (const slot of Object.values(day ?? {})) {
      for (const dish of slot?.dishes ?? []) {
        // A táper (leftovers, from the freezer or the fridge, already cooked) is not cooked again.
        if (dish.kind !== 'recipe' || dish.leftoverOf || dish.variant === 'leftover' || isTaperVariant(dish.variant)) continue
        const minutes = recipeActiveMinutes(dish)
        if (minutes == null) continue
        sum += minutes
        any = true
      }
    }
  })
  return any ? sum : null
}

/**
 * PRO-402: a «preparativo con antelación» on the ficha, next to the time it
 * is not part of. 8 h or more before → «La víspera: pon los garbanzos en
 * remojo»; less → «2 h antes: saca la carne de la nevera».
 */
export function advancePrepLabel(p: { text: string; hoursBefore: number }): string {
  const text = p.text.trim()
  const lower = text.charAt(0).toLowerCase() + text.slice(1)
  if (p.hoursBefore >= 8) return `La víspera: ${lower}`
  const hours = Math.round(p.hoursBefore * 10) / 10
  return `${String(hours).replace('.', ',')} h antes: ${lower}`
}
