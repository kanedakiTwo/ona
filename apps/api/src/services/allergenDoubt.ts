/**
 * PRO-376 / D-1037 audit (2026-11-30): the catalogue import tags a recipe
 * `alergenos:duda` when it wasn't sure of its allergens. A household with
 * any allergy or diet never gets one: `violatesRestrictions` refuses it as
 * soon as the rules come from a restriction (not from taste vetoes alone), so
 * every path that picks recipes for a household — the weekly menu, «Cambiar»,
 * Mimo's swaps, the autopilot, the repertoire deck — leaves it out.
 */
export const ALLERGEN_DOUBT_TAG = 'alergenos:duda'

/** Pure: the import wasn't sure of this recipe's allergens. */
export function hasAllergenDoubt(r: { internalTags?: readonly string[] | null }): boolean {
  return (r.internalTags ?? []).some((t) => t.toLowerCase() === ALLERGEN_DOUBT_TAG)
}
