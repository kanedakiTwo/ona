/**
 * «Receta rápida» (PRO-1114): the one-line summary of «Más opciones» in
 * /recipes/new and the editor, and the «Lista. He puesto…» strip of the
 * ficha right after creating a recipe. Pure, so
 * `apps/api/src/tests/recipeQuickSummary.test.ts` renders it.
 */
import type { Meal, Season } from "@ona/shared"
import { MEAL_LABELS, SEASON_LABELS } from "./labels"

const SEASONS: Season[] = ["spring", "summer", "autumn", "winter"]
const MEALS: Meal[] = ["breakfast", "lunch", "dinner", "snack"]

/** «a», «a y b», «a, b y c». */
export function joinEs(items: string[]): string {
  if (items.length <= 1) return items.join("")
  return `${items.slice(0, -1).join(", ")} y ${items[items.length - 1]}`
}

export function servingsText(servings: number | "" | null | undefined): string {
  const n = typeof servings === "number" && servings > 0 ? servings : 2
  return `${n} ${n === 1 ? "ración" : "raciones"}`
}

/** «comida y cena»; in the order of the day, whatever order they come in. */
export function mealsText(meals: readonly string[]): string {
  const picked = MEALS.filter((m) => meals.includes(m))
  return picked.length ? joinEs(picked.map((m) => MEAL_LABELS[m].toLocaleLowerCase("es"))) : "sin comida"
}

/** No season, or all four, is «todo el año» (the menu reads no season as every one). */
export function seasonsText(seasons: readonly string[]): string {
  const picked = SEASONS.filter((s) => seasons.includes(s))
  if (picked.length === 0 || picked.length === SEASONS.length) return "todo el año"
  return joinEs(picked.map((s) => SEASON_LABELS[s].toLocaleLowerCase("es")))
}

/** Total minutes the author gave, or null (then the API estimates them from the steps). */
function givenMinutes(prepTime: number | "" | null | undefined, cookTime: number | "" | null | undefined): number | null {
  const total = (typeof prepTime === "number" ? prepTime : 0) + (typeof cookTime === "number" ? cookTime : 0)
  return total > 0 ? total : null
}

/** «2 raciones · tiempo de los pasos · comida y cena · todo el año · foto con IA». */
export function moreOptionsSummary(form: {
  servings: number | ""
  prepTime: number | ""
  cookTime?: number | ""
  meals: readonly string[]
  seasons: readonly string[]
  /** Null in the editor, where the photo is already there. */
  photo?: "ai" | "own" | null
}): string {
  const minutes = givenMinutes(form.prepTime, form.cookTime)
  return [
    servingsText(form.servings),
    minutes ? `~${minutes} min` : "tiempo de los pasos",
    mealsText(form.meals),
    seasonsText(form.seasons),
    ...(form.photo === "ai" ? ["foto con IA"] : form.photo === "own" ? ["tu foto"] : []),
  ].join(" · ")
}

/** «Lista. He puesto 2 raciones, unos 35 min, comida y cena y todo el año.» */
export function createdStripText(recipe: {
  servings: number
  totalTime?: number | null
  prepTime?: number | null
  cookTime?: number | null
  meals: readonly string[]
  seasons: readonly string[]
}): string {
  const minutes = recipe.totalTime && recipe.totalTime > 0 ? recipe.totalTime : givenMinutes(recipe.prepTime, recipe.cookTime)
  const parts = [
    servingsText(recipe.servings),
    ...(minutes ? [`unos ${minutes} min`] : []),
    mealsText(recipe.meals),
    seasonsText(recipe.seasons),
  ]
  return `Lista. He puesto ${joinEs(parts)}.`
}
