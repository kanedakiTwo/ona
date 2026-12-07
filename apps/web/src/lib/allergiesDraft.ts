/**
 * PRO-1363 · «Tus alergias y tu dieta» keeps what was marked and not saved.
 *
 * The person who joins ticks the health box and «sin lactosa», goes back with
 * the phone's back button and, on returning, everything was unticked with no
 * warning: someone with a real allergy could leave thinking they had said it.
 * Now every change on that screen is a draft in this tab's sessionStorage
 * (per account; like the marks of Mimo's link, lib/markedRestrictions.ts) and
 * the screen opens with it, saying it isn't saved yet. Saving or «No tengo
 * ninguna» clears it.
 */

const PREFIX = "ona.alergias.borrador:"

export interface AllergiesDraft {
  /** The health-data box, ticked by the person on this screen. */
  consent: boolean
  restrictions: string[]
  /** Typed in the free-text box and not added yet. */
  typed: string
}

/** Pure: what was stored → a draft, or null when it's empty or not one. */
export function parseAllergiesDraft(raw: string | null | undefined): AllergiesDraft | null {
  if (!raw) return null
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return null
  }
  if (!value || typeof value !== "object") return null
  const v = value as Record<string, unknown>
  const restrictions: string[] = []
  for (const r of Array.isArray(v.restrictions) ? v.restrictions : []) {
    const t = typeof r === "string" ? r.trim() : ""
    if (t && t.length <= 80 && !restrictions.includes(t)) restrictions.push(t)
  }
  const typed = typeof v.typed === "string" ? v.typed.slice(0, 80) : ""
  const draft = { consent: v.consent === true, restrictions: restrictions.slice(0, 30), typed }
  return isEmptyDraft(draft) ? null : draft
}

/** Nothing ticked, chosen or typed: there's nothing to keep. */
export function isEmptyDraft(d: AllergiesDraft): boolean {
  return !d.consent && d.restrictions.length === 0 && !d.typed.trim()
}

export function readAllergiesDraft(userId: string): AllergiesDraft | null {
  if (typeof window === "undefined") return null
  try {
    return parseAllergiesDraft(window.sessionStorage.getItem(PREFIX + userId))
  } catch {
    return null
  }
}

/** Kept on every change; an empty one clears it. */
export function writeAllergiesDraft(userId: string, draft: AllergiesDraft): void {
  if (typeof window === "undefined") return
  try {
    if (isEmptyDraft(draft)) window.sessionStorage.removeItem(PREFIX + userId)
    else window.sessionStorage.setItem(PREFIX + userId, JSON.stringify(draft))
  } catch {
    // Private mode: the screen opens as before.
  }
}

/** Once answered (saved, «No tengo ninguna»), nothing waits any more. */
export function clearAllergiesDraft(userId: string): void {
  if (typeof window === "undefined") return
  try {
    window.sessionStorage.removeItem(PREFIX + userId)
  } catch {
    // Nothing stored.
  }
}
