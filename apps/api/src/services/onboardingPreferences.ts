import { QUICK_TOTAL_MINUTES, WEEKDAY_COOKING_CHOICES, timeBudgetsByDay, type DayTimeBudget, type WeekdayCookingChoice } from '@ona/shared'
import { nameHasTerm, normalizeText } from './dietaryRestrictions.js'

/**
 * Onboarding answers the generator used to ignore (users.favorite_dishes,
 * priority, cooking_freq). Pure, so the rules are unit-tested.
 */

const DISH_STOPWORDS = new Set([
  'con', 'de', 'del', 'la', 'las', 'el', 'los', 'al', 'a', 'y', 'en', 'mi', 'tu', 'su', 'para', 'sin', 'estilo',
  'casera', 'casero', 'receta', 'plato',
  // 3-letter words that say nothing about the dish (since 2026-12-01 «pan» counts).
  'una', 'uno', 'por', 'que', 'mis', 'sus', 'tus', 'muy', 'mas', 'hay', 'son', 'nos', 'les', 'tan', 'ese', 'esa', 'eso',
])

/**
 * Significant words of "Lentejas con chorizo" → ['lentejas', 'chorizo'].
 * Words of 3 letters count (simulación del alta 2026-12-01: «pan con tomate»
 * was read as «tomate» and matched «Bacalao con tomate»).
 */
export function dishWords(dish: string): string[] {
  return normalizeText(dish)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !DISH_STOPWORDS.has(w))
}

/**
 * Recipes whose name shares a significant word with a dish the user said they
 * love ("pasta", "pollo al curry"). They join the favourites pool weighting
 * (2×), never as a filter: liking pasta doesn't mean pasta every day.
 */
export function recipesMatchingDishes(
  recipes: ReadonlyArray<{ id: string; name: string }>,
  dishes: readonly string[] | null | undefined,
): Set<string> {
  const words = [...new Set((dishes ?? []).flatMap(dishWords))]
  const out = new Set<string>()
  if (words.length === 0) return out
  for (const r of recipes) {
    const name = normalizeText(r.name)
    if (words.some((w) => nameHasTerm(name, w))) out.add(r.id)
  }
  return out
}

/**
 * Reenfoque (2026-12-11): the time to cook the WhatsApp sign-up saves
 * (`complete_onboarding`; it doesn't ask it). What the household said wins;
 * a time already saved (Mimo's update_memory during the chat) stays; nothing
 * said and nothing saved → «Lo mínimo» (`byDefault`). `saved: 'unknown'`
 * (the memory couldn't be read) saves nothing rather than overwrite.
 */
export function signupTimeChoice(said: unknown, saved: unknown): { choice: WeekdayCookingChoice | undefined; byDefault: boolean } {
  if ((WEEKDAY_COOKING_CHOICES as readonly unknown[]).includes(said)) return { choice: said as WeekdayCookingChoice, byDefault: false }
  if (saved !== undefined && saved !== null) return { choice: undefined, byDefault: false }
  return { choice: 'lo_minimo', byDefault: true }
}

/** Weekday cap (minutes, total time) for "Rapidez" / "Cocino poco" users with no time answer. */
export const QUICK_WEEKDAY_PREP_MINUTES = QUICK_TOTAL_MINUTES

/**
 * Per-day time limits for the week (0 = Monday), PRO-138. A stored
 * `time_available` wins — even an empty one, which is the onboarding's
 * «Sin prisa» (no limit). Without one, a user who chose priority "quick" or
 * cooks "rarely" gets ≤ 30 min in total Mon–Fri.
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
  for (let d = 0; d < 5; d++) out[d] = { mode: 'total', minutes: QUICK_WEEKDAY_PREP_MINUTES }
  return out
}
