/**
 * PRO-1419 · What the household doesn't want, as an affinity of −2: an
 * ingredient («garbanzos») or a dish («Pasta boloñesa vegetal», kind `dish`).
 * Both join the dislikes, so the menu reads them against the ingredients and
 * against the recipe's name (`dishTerms`). A style («sin fritos») is read as
 * text elsewhere (`rulesFromNotes`). Any other kind Mimo writes counts as a
 * dish: before, a dish saved as «recipe» or «plato» was dropped silently and
 * came back the next week.
 */
export type AffinityKind = 'ingredient' | 'dish' | 'style'

/** Pure: the target an affinity fact rejects (score ≤ −2, not a style), or null. */
export function rejectedTarget(value: unknown): string | null {
  const v = (value ?? {}) as { kind?: unknown; target?: unknown; score?: unknown }
  if (v.kind === 'style' || typeof v.target !== 'string' || !v.target.trim()) return null
  return Number(v.score) <= -2 ? v.target : null
}
