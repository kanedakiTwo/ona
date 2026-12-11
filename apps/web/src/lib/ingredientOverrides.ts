import type { IngredientOverride, RecipeIngredient } from "@ona/shared"

/**
 * The recipe as the household cooks it (PRO-1402): its ingredients with the
 * «Editar ingredientes» changes applied — a removed row is gone, a modified
 * one carries the new quantity / unit, and the added ones go at the end.
 * Used by the cook mode and the steps' ingredient chips; the detail's list
 * keeps the original rows because the editor needs them to undo.
 *
 * Same semantics as the shopping list (`applyOverridesToRecipeRows` in the
 * API): a remove wins over a modify of the same row.
 */
export function applyIngredientOverrides<T extends RecipeIngredient>(
  ingredients: T[],
  overrides: IngredientOverride[] | null | undefined,
): RecipeIngredient[] {
  if (!overrides || overrides.length === 0) return ingredients
  const removed = new Set<string>()
  const modifies = new Map<string, Extract<IngredientOverride, { kind: "modify" }>>()
  const adds: Extract<IngredientOverride, { kind: "add" }>[] = []
  for (const ov of overrides) {
    if (ov.kind === "remove") {
      removed.add(ov.recipeIngredientId)
      modifies.delete(ov.recipeIngredientId)
    } else if (ov.kind === "modify") {
      if (!removed.has(ov.recipeIngredientId)) modifies.set(ov.recipeIngredientId, ov)
    } else {
      adds.push(ov)
    }
  }
  const out: RecipeIngredient[] = []
  for (const ing of ingredients) {
    if (removed.has(ing.id)) continue
    const mod = modifies.get(ing.id)
    if (!mod || (mod.quantity == null && mod.unit == null)) {
      out.push(ing)
      continue
    }
    // The «2 cda» display pair described the old amount: drop it.
    out.push({
      ...ing,
      ...(mod.quantity != null ? { quantity: mod.quantity } : {}),
      ...(mod.unit != null ? { unit: mod.unit } : {}),
      displayQuantity: null,
      displayUnit: null,
    })
  }
  const lastOrder = out.reduce((max, ing) => Math.max(max, ing.displayOrder ?? 0), 0)
  adds.forEach((add, i) => {
    out.push({
      id: `added-${i}`,
      ingredientId: add.ingredientId ?? "",
      ingredientName: add.label,
      quantity: add.quantity ?? 0,
      unit: add.quantity != null && add.unit ? add.unit : "al_gusto",
      optional: false,
      displayOrder: lastOrder + 1 + i,
    })
  })
  return out
}
