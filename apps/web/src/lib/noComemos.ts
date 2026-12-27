/**
 * «¿Hay algo que no coméis?» of the sign-up: what the screen saves (pure, so
 * the API tests check it; the screen is components/onboarding/NoComemosPicker).
 */
import { HOUSEHOLD_DIETS, dislikeKind, isNoConsentDiet, saysNone } from "@ona/shared"

export interface NoComemosValue {
  diets: string[]
  /** Marked on screen; saved only with the health permission given. */
  allergies: string[]
  dislikes: string[]
}

export interface NoComemosConsent {
  health: boolean
  religion: boolean
}

export const MAX_TAG = 80

/** A diet written in «Otra…» («sin cerdo», «pescetarianos»): not one of the chips nor a no-permission diet. */
export function isOtherDiet(d: string): boolean {
  return !HOUSEHOLD_DIETS.some((h) => h.value === d) && !isNoConsentDiet(d)
}

/**
 * Pure: what the screen saves as restrictions — the three diets always, halal
 * only with its permission, and the diets written in «Otra…» and the
 * allergies only with the health one (as the API's `restrictionAllowed`).
 */
export function restrictionsToSave(v: NoComemosValue, consent: NoComemosConsent): string[] {
  const diets = v.diets.filter((d) => (d === "halal" ? consent.religion : isOtherDiet(d) ? consent.health : true))
  return [...diets, ...(consent.health ? v.allergies : [])]
}

/**
 * «En casa somos… Otra…»: what is typed. A diet of the chips marks it, a
 * religious one goes to halal, an allergen asks «¿Es alergia o
 * intolerancia?» first; anything else is a diet of its own («sin cerdo»).
 */
export function otherDiet(typed: string):
  | { kind: "chip"; diet: string }
  | { kind: "asks"; text: string; preset: string | null }
  | { kind: "own"; text: string }
  | null {
  const t = typed.trim().toLowerCase().replace(/[,.;]+$/, "").slice(0, MAX_TAG)
  if (!t) return null
  const k = dislikeKind(t)
  if (k.kind === "diet") return { kind: "chip", diet: k.diet }
  if (k.kind === "religion") return { kind: "chip", diet: "halal" }
  if (k.kind === "allergy") return { kind: "asks", text: t, preset: k.preset }
  return { kind: "own", text: t }
}

/** The screen's «Siguiente»: what is typed in the dislikes box goes in, unless it asks first. */
export function pendingDislike(typed: string): { add: string | null; asks: boolean } {
  const t = typed.trim().toLowerCase().replace(/[,.;]+$/, "").slice(0, MAX_TAG)
  if (!t) return { add: null, asks: false }
  const kind = dislikeKind(t)
  return kind.kind === "dislike" ? { add: t, asks: false } : { add: null, asks: true }
}

/** «nada de», «no nos gusta», «odiamos»…: how a dictated dislike starts. */
const SAID_LEAD =
  /^(y |pues |a ver,? |bueno,? )?(nada de(l)?|no (nos|me|les|le) gusta(n)?( nada)?( mucho)?( de)?|odiamos|odio|no (comemos|como|soportamos|soporto|tragamos|trago)|sin)\s+/
const SAID_ARTICLE = /^(el|la|los|las|lo|de|del)\s+/

/**
 * Pure (PRO-1506): what was said into the microphone of «¿Y algo que no os
 * guste nada?», as its tags. «Nada de coliflor ni de hígado» is «coliflor»
 * and «hígado»; «nada» is none. A diet said whole («nada de carne ni
 * pescado») stays one, so the screen marks its chip.
 */
export function saidDislikes(said: string): string[] {
  const clean = (t: string) => t.trim().toLowerCase().replace(/^[¡¿]+/, "").replace(/[.!?,;:]+$/, "").trim()
  const whole = clean(said)
  if (!whole || saysNone(whole)) return []
  const wholeKind = dislikeKind(whole)
  if (wholeKind.kind === "diet" || wholeKind.kind === "religion") return [whole.slice(0, MAX_TAG)]
  const out: string[] = []
  for (const part of whole.split(/\s*[,;.]\s*|\s+(?:y|e|ni|o)\s+/)) {
    let t = clean(part)
    for (let i = 0; i < 3; i++) t = t.replace(SAID_LEAD, "").replace(SAID_ARTICLE, "")
    t = t.slice(0, MAX_TAG).trim()
    if (t && t !== "nada" && !out.includes(t)) out.push(t)
  }
  return out
}
