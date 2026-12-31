/**
 * La mesa de la Yaya (D-1045, specs/mesa-yaya.md): what each label button of
 * her card does. Pure, so the rules are tested (apps/api/src/tests/mesaWeb.test.ts).
 */
import { MESA_NO_REASONS, type MesaNoReason, type MesaRecipe } from "@ona/shared"
import { minutesLabel, publicTagsOf } from "./recipeView"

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

/** «18 min de trabajo · 3 h 8 min en total», or what there is of it. */
export function timeLine(r: Pick<MesaRecipe, "activeTime" | "totalTime">): string | null {
  const active = minutesLabel(r.activeTime)
  const total = minutesLabel(r.totalTime)
  const parts = [active ? `${active} de trabajo` : null, total ? `${total} en total` : null].filter(Boolean)
  return parts.length ? parts.join(" · ") : null
}

/** Her «Etiquetas» line: the free tags only, as the recipe page shows them (never «lunch» or «winter»). */
export function mesaTags(r: Pick<MesaRecipe, "tags">): string[] {
  return publicTagsOf({ tags: r.tags })
}

/** «Revisión» in the tab bar and the sidebar (17-dic): only the revisora (Miguel reaches /mesa from /admin). */
export function showsRevisionTab(role: string | null | undefined): boolean {
  return role === "reviewer"
}

/**
 * Where a revisora lands when nothing else is asked (logging in, signing up,
 * the home-screen icon that opens /menu): her mesa. Null for everyone else.
 */
export function reviewerHome(role: string | null | undefined): "/mesa" | null {
  return role === "reviewer" ? "/mesa" : null
}

/**
 * Where the login sends her (17-dic): the home-screen icon opens /menu, which
 * asks her to log in with `next=/menu`; for the revisora that is her review,
 * not a menu. Any other `next` (a recipe, the shopping list) is kept.
 */
export function landingAfterLogin(next: string | null, role: string | null | undefined): string {
  const home = reviewerHome(role)
  if (home && (!next || next === "/menu" || next.startsWith("/menu?"))) return home
  return next ?? home ?? "/menu"
}

/** The first /menu of each launch of the app goes to her review (then «Menú» stays on the menu). */
export const REVISION_LAUNCH_KEY = "ona.revision.lanzada"
export function revisionOnLaunch(role: string | null | undefined, launchedThisSession: boolean): boolean {
  return !!reviewerHome(role) && !launchedThisSession
}

/**
 * D-1065: what her card and its buttons say. A new recipe (a draft) is
 * published by her «Sí, vale»; one already published (she goes over the whole
 * catalogue) stays as it is with «Está bien», or goes back to the kitchen —
 * or out, if she says so — with «Hay que mirarla».
 */
export function mesaCopy(kind: MesaRecipe["kind"]) {
  return kind === "publicada"
    ? {
        badge: "Ya publicada · la ven las casas",
        no: "Hay que mirarla",
        yes: "Está bien",
        yesPending: "Guardando…",
        footer: "«Está bien» la deja como está. «Arreglar» la cambia al momento. «Hay que mirarla» la manda a la cocina, o la quita si tú lo decides.",
        yesDone: (name: string) => `«${name}» se queda como está. Gracias.`,
        dialogTitle: "¿Qué le pasa?",
      }
    : {
        badge: "Nueva · todavía no la ve nadie",
        no: "No",
        yes: "Sí, vale",
        yesPending: "Publicando…",
        footer: "«Arreglar» la cambia antes de decidir. «Sí, vale» la publica: desde ese momento la ven todas las casas.",
        yesDone: (name: string, waitingPhoto = false) => (waitingPhoto ? `«${name}» saldrá en cuanto tenga su foto.` : `«${name}» ya está a la vista de todos.`),
        dialogTitle: "¿Por qué no?",
      }
}

/** D-1065: «Receta 3 de 10 · llevas 120 de 516» (the catalogue part only while she has some left to go over). */
export function mesaPosition(position: number, batch: number, repaso: { hechas: number; total: number } | undefined): string {
  const head = `Receta ${position} de ${batch}`
  return repaso && repaso.total > 0 && repaso.hechas < repaso.total ? `${head} · llevas ${repaso.hechas} de ${repaso.total} del catálogo` : head
}

/** «¿Por qué no?» with several reasons (17-dic): one more, or one less, in the order of the list. */
export function toggleReason(reasons: readonly MesaNoReason[], r: MesaNoReason): MesaNoReason[] {
  return reasons.includes(r) ? reasons.filter((x) => x !== r) : MESA_NO_REASONS.filter((x) => x === r || reasons.includes(x))
}

/** What she dictated (MesaDictar), after what was already written. */
export function joinDictado(before: string, said: string): string {
  const t = said.trim()
  if (!t) return before
  const b = before.trimEnd()
  return b ? `${b} ${t}` : t
}
