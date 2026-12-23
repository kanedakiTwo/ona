/**
 * Recipe addresses with the dish's name (Miguel, 2026-12-16, from Search
 * Console): `/recipes/lentejas-estofadas-454474e2` — the name, then the first
 * 8 characters of the id. The id part is what finds the recipe, so renaming a
 * dish never breaks a link (the old address still opens it, and the web sends
 * it on to the new one). `/recipes/<full id>` keeps working everywhere.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** `lentejas-estofadas-454474e2` (or just `454474e2`). */
const REF_RE = /^(?:([a-z0-9]+(?:-[a-z0-9]+)*)-)?([0-9a-f]{8})$/

const MAX_SLUG = 60

/** «Lentejas estofadas con chorizo» → `lentejas-estofadas-con-chorizo`. */
export function recipeSlug(name: string | null | undefined): string {
  const slug = (name ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (!slug) return 'receta'
  if (slug.length <= MAX_SLUG) return slug
  const cut = slug.slice(0, MAX_SLUG)
  const lastDash = cut.lastIndexOf('-')
  return lastDash > 20 ? cut.slice(0, lastDash) : cut
}

/** The page of a recipe: `/recipes/<name>-<first 8 of the id>`. */
export function recipePath(recipe: { id: string; name?: string | null }): string {
  return `/recipes/${recipeSlug(recipe.name)}-${recipe.id.slice(0, 8).toLowerCase()}`
}

export type RecipeRef = { id: string } | { prefix: string; slug: string | null }

/** What the last segment of `/recipes/<…>` points to, or null if it can't be a recipe. */
export function parseRecipeRef(ref: string | null | undefined): RecipeRef | null {
  const value = (ref ?? '').trim()
  if (UUID_RE.test(value)) return { id: value.toLowerCase() }
  const m = REF_RE.exec(value)
  if (!m) return null
  return { prefix: m[2], slug: m[1] ?? null }
}

/**
 * Of the recipes whose id starts with the reference's 8 characters, the one it
 * means: the only one, or, if two share them (about 1 in 4 million with a few
 * thousand recipes), the one whose name gives the same slug. Null otherwise.
 */
export function pickRecipeByRef<T extends { id: string; name?: string | null }>(
  candidates: readonly T[],
  ref: { prefix: string; slug: string | null },
): T | null {
  const matching = candidates.filter((c) => c.id.toLowerCase().startsWith(ref.prefix))
  if (matching.length === 1) return matching[0]
  if (!ref.slug) return null
  const named = matching.filter((c) => recipeSlug(c.name) === ref.slug)
  return named.length === 1 ? named[0] : null
}

/** The lowest and highest ids that start with `prefix`, to look them up by range. */
export function recipeIdRange(prefix: string): [string, string] {
  return [`${prefix}-0000-0000-0000-000000000000`, `${prefix}-ffff-ffff-ffff-ffffffffffff`]
}
