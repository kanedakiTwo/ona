/**
 * «¿Hay algo que no coméis?» of the sign-up: what the screen saves (pure, so
 * the API tests check it; the screen is components/onboarding/NoComemosPicker).
 */
import { dislikeKind } from "@ona/shared"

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

/** Pure: what the screen saves as restrictions — the diets (halal only with its permission) and the allergies only with the health one. */
export function restrictionsToSave(v: NoComemosValue, consent: NoComemosConsent): string[] {
  const diets = v.diets.filter((d) => d !== "halal" || consent.religion)
  return [...diets, ...(consent.health ? v.allergies : [])]
}

/** The screen's «Siguiente»: what is typed in the dislikes box goes in, unless it asks first. */
export function pendingDislike(typed: string): { add: string | null; asks: boolean } {
  const t = typed.trim().toLowerCase().replace(/[,.;]+$/, "").slice(0, MAX_TAG)
  if (!t) return { add: null, asks: false }
  const kind = dislikeKind(t)
  return kind.kind === "dislike" ? { add: t, asks: false } : { add: null, asks: true }
}
