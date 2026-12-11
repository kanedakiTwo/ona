/**
 * La mesa de la Yaya (D-1045, specs/mesa-yaya.md): what each label button of
 * her card does. Pure, so the rules are tested (apps/api/src/tests/mesaWeb.test.ts).
 */
import type { MesaRecipe } from "@ona/shared"

type Meal = "breakfast" | "lunch" | "dinner" | "snack"
type Season = "spring" | "summer" | "autumn" | "winter"
type Fit = "mid" | "perfect"

export const MEAL_ORDER: Meal[] = ["breakfast", "lunch", "dinner", "snack"]
export const MEAL_LABEL: Record<Meal, string> = { breakfast: "Desayuno", lunch: "Comida", dinner: "Cena", snack: "Merienda" }
export const SEASON_ORDER: Season[] = ["spring", "summer", "autumn", "winter"]
export const SEASON_LABEL: Record<Season, string> = { spring: "Primavera", summer: "Verano", autumn: "Otoño", winter: "Invierno" }
export const FREQUENCY_OPTIONS = [
  { value: "frequent", label: "Mucho" },
  { value: "normal", label: "Normal" },
  { value: "occasional", label: "A veces" },
  { value: "weekends_only", label: "Solo el finde" },
] as const
export const DIFFICULTY_OPTIONS = [
  { value: "easy", label: "Fácil" },
  { value: "medium", label: "Media" },
  { value: "hard", label: "Difícil" },
] as const

/** A meal button's text: «Cena», or «Cena, si acaso» when it only half fits. */
export function mealChipLabel(meal: Meal, fit: Fit | undefined): string {
  return fit === "mid" ? `${MEAL_LABEL[meal]}, si acaso` : MEAL_LABEL[meal]
}

/**
 * One tap on a meal: no → sí → si acaso → no. Null when the tap would leave
 * the recipe without any meal (it has to fit somewhere).
 */
export function cycleMeal(fit: MesaRecipe["mealFit"], meal: Meal): MesaRecipe["mealFit"] | null {
  const next: Partial<Record<Meal, Fit>> = { ...fit }
  const now = fit[meal]
  if (!now) next[meal] = "perfect"
  else if (now === "perfect") next[meal] = "mid"
  else delete next[meal]
  return Object.keys(next).length > 0 ? next : null
}

/** One tap on a season: in or out. Null when it would leave none. */
export function toggleSeason(fit: MesaRecipe["seasonFit"], season: Season): MesaRecipe["seasonFit"] | null {
  const next: Partial<Record<Season, Fit>> = { ...fit }
  if (next[season]) delete next[season]
  else next[season] = "perfect"
  return Object.keys(next).length > 0 ? next : null
}

/** «18 min de trabajo · 50 en total», or what there is of it. */
export function timeLine(r: Pick<MesaRecipe, "activeTime" | "totalTime">): string | null {
  const parts = [r.activeTime != null ? `${r.activeTime} min de trabajo` : null, r.totalTime != null ? `${r.totalTime} en total` : null].filter(Boolean)
  return parts.length ? parts.join(" · ") : null
}
