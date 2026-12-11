/**
 * Acompañamientos enlazados al plato (PRO-1342, D-1033, specs/recipes.md).
 *
 * A side (arroz blanco, patatas panaderas, ensalada verde) is a catalogue
 * recipe tagged `acompañamiento`. A dish links it like a base, in
 * `recipe_bases` (servings of the side per batch of the dish: one per
 * person). The ficha shows it at the end of the ingredients, «Acompáñalo
 * con…»; it joins the shopping list with the dish, and the household takes
 * it off with «Sin acompañamiento» (`household_buy_prefs`, `side:<dish id>`).
 * The menu never picks a side as a dish of its own, and the side's minutes
 * add to the dish's time.
 */
import { recipeActiveMinutes, recipeTotalMinutes, type RecipeTimes } from './types/cookingTime.js'

export const SIDE_RECIPE_TAG = 'acompañamiento'

/** Pure: whether a recipe is a side (PRO-1342), by its public or internal tags. */
export function isSideRecipe(r: { tags?: readonly string[] | null; internalTags?: readonly string[] | null }): boolean {
  return (r.tags ?? []).includes(SIDE_RECIPE_TAG) || (r.internalTags ?? []).includes(SIDE_RECIPE_TAG)
}

/** `household_buy_prefs.rule_key` of «Sin acompañamiento» for a dish. */
export function sideSkipPrefKey(dishId: string): string {
  return `side:${dishId}`
}

/** `household_buy_prefs.choice` of «Sin acompañamiento». */
export const SIDE_SKIP_CHOICE = 'none'

/** A side a dish links, as its ficha shows it. */
export interface RecipeSideUse extends RecipeTimes {
  id: string
  name: string
  /** Servings of the side for one batch of the dish (one per person). */
  servings: number
  /** The reader's household chose «Sin acompañamiento» for this dish. */
  skipped: boolean
}

/**
 * Pure: the dish's times with its sides' minutes added (hands-on and total;
 * prep and cook too, for the «Prep · Cocción» line). A skipped side adds
 * nothing; without sides, the dish's own times.
 */
export function withSideTimes<T extends RecipeTimes>(dish: T, sides: readonly (RecipeTimes & { skipped?: boolean })[] | null | undefined): T {
  const on = (sides ?? []).filter((s) => !s.skipped)
  if (on.length === 0) return dish
  const sum = (pick: (r: RecipeTimes) => number | null | undefined): number | null => {
    const values = [dish, ...on].map(pick).filter((n): n is number => typeof n === 'number' && n > 0)
    return values.length > 0 ? values.reduce((a, b) => a + b, 0) : null
  }
  return {
    ...dish,
    activeTime: sum(recipeActiveMinutes),
    totalTime: sum(recipeTotalMinutes),
    prepTime: sum((r) => r.prepTime),
    cookTime: sum((r) => r.cookTime),
  }
}
