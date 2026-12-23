/**
 * `/recipes` keeps its search and filters in the address (PRO-1504, Miguel
 * 2026-12-17, with his mother on an iPad): `?q=pollo&comida=lunch&…`, written
 * with replaceState like /menu's `?week=`, so the history entry a recipe goes
 * back to (browser «atrás» or the recipe's «Volver», hooks/useBack.ts) and a
 * reload bring them back. Scope stays in localStorage; «Con lo que tengo» is
 * not kept (its picks are objects, not words).
 */
import { CATALOG_INTENTS, MEALS, SEASONS, type CatalogIntent, type Meal, type Season } from "@ona/shared"

export type CatalogUrlState = {
  search: string
  meal: Meal | ""
  season: Season | ""
  maxTime: number | ""
  intents: CatalogIntent[]
  tags: string[]
  produce: string
}

export const EMPTY_CATALOG_STATE: CatalogUrlState = {
  search: "",
  meal: "",
  season: "",
  maxTime: "",
  intents: [],
  tags: [],
  produce: "",
}

const P = {
  search: "q",
  meal: "comida",
  season: "temporada",
  maxTime: "tiempo",
  intents: "para",
  tags: "etiqueta",
  produce: "producto",
} as const

const MAX_TIME_LIMIT = 24 * 60

function oneOf<T extends string>(list: readonly T[], raw: string | null): T | "" {
  return raw != null && (list as readonly string[]).includes(raw) ? (raw as T) : ""
}

/** The catalogue's filters from `location.search`; anything malformed is left out. */
export function catalogStateFromSearch(search: string): CatalogUrlState {
  const q = new URLSearchParams(search)
  const time = q.get(P.maxTime)
  const minutes = time != null && /^\d{1,4}$/.test(time) ? Number(time) : NaN
  const intents = q.getAll(P.intents).filter((i): i is CatalogIntent => (CATALOG_INTENTS as readonly string[]).includes(i))
  return {
    search: (q.get(P.search) ?? "").slice(0, 200),
    meal: oneOf(MEALS, q.get(P.meal)),
    season: oneOf(SEASONS, q.get(P.season)),
    maxTime: minutes > 0 && minutes <= MAX_TIME_LIMIT ? minutes : "",
    intents: [...new Set(intents)],
    tags: [...new Set(q.getAll(P.tags).map((t) => t.trim()).filter(Boolean))],
    produce: (q.get(P.produce) ?? "").trim(),
  }
}

/**
 * `search` (the current `location.search`) with the catalogue's filters set
 * to `state`; other parameters (`utm_…`) are kept. "" when nothing is left.
 */
export function catalogSearchWith(search: string, state: CatalogUrlState): string {
  const q = new URLSearchParams(search)
  for (const key of Object.values(P)) q.delete(key)
  if (state.search) q.set(P.search, state.search)
  if (state.meal) q.set(P.meal, state.meal)
  if (state.season) q.set(P.season, state.season)
  if (state.maxTime) q.set(P.maxTime, String(state.maxTime))
  for (const intent of state.intents) q.append(P.intents, intent)
  for (const tag of state.tags) q.append(P.tags, tag)
  if (state.produce) q.set(P.produce, state.produce)
  const out = q.toString()
  return out ? `?${out}` : ""
}
