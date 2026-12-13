/**
 * «Lo que ya cocináis» (D-1037, specs/taste.md): the calls of the
 * repertoire intake, as the contract in `@ona/shared` (types/repertoire.ts)
 * defines them.
 */
import { useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api"
import type {
  CookingFormat,
  RepertoireAnswer,
  RepertoireDeckResponse,
  RepertoireFrequency,
  RepertoireMarkResponse,
  RepertoireSource,
  RepertoireStatus,
} from "@ona/shared"

export const REPERTOIRE_STATUS_KEY = ["taste", "repertoire", "status"] as const

export function useRepertoireStatus(enabled = true) {
  return useQuery<RepertoireStatus>({
    queryKey: REPERTOIRE_STATUS_KEY,
    queryFn: () => api.get<RepertoireStatus>("/taste/repertoire/status"),
    staleTime: 5 * 60_000,
    retry: false,
    enabled,
  })
}

export function postRepertoireDeck(text: string, source: RepertoireSource) {
  return api.post<RepertoireDeckResponse>("/taste/repertoire/deck", { text: text.trim().slice(0, 2000), source })
}

export function postRepertoireAnswer(recipeId: string, answer: RepertoireAnswer, source: RepertoireSource) {
  return api.post<RepertoireMarkResponse>("/taste/repertoire/answer", { recipeId, answer, source })
}

/** «Lo cocinamos en casa» on a recipe: the household's mark («A menudo» / «A veces»). */
export function postRepertoireMark(recipeId: string, value: RepertoireFrequency) {
  return postRepertoireAnswer(recipeId, value, "receta")
}

/** «Quitar»: out of the household's repertoire. */
export function removeRepertoireMark(recipeId: string) {
  return api.delete<RepertoireMarkResponse>(`/taste/repertoire/${recipeId}`)
}

export function postRepertoireFormats(formats: CookingFormat[], source: RepertoireSource) {
  return api.post("/taste/repertoire/formats", { formats, source })
}

/** `more`: «Ahora no» on «¿Añadimos más platos…?» (21 days); without it, the one-time card, for good. */
export function postRepertoireDismiss(more = false) {
  return api.post("/taste/repertoire/dismiss", more ? { more: true } : {})
}
