/**
 * PRO-1402 — the recipe as the household cooks it (apps/web/src/lib/
 * ingredientOverrides.ts): what «Editar ingredientes» removed is not in the
 * cook mode nor in the steps, a modified row carries its new amount and the
 * added ones go at the end. Same rules as the shopping list.
 */
import { describe, expect, it } from 'vitest'
import type { IngredientOverride, RecipeIngredient } from '@ona/shared'
import { applyIngredientOverrides } from '../../../web/src/lib/ingredientOverrides'

const PIMIENTO = '11111111-1111-4111-8111-111111111111'
const ALUBIA = '22222222-2222-4222-8222-222222222222'
const QUESO = '33333333-3333-4333-8333-333333333333'

function row(id: string, name: string, quantity: number, unit: RecipeIngredient['unit'], displayOrder: number): RecipeIngredient {
  return { id, ingredientId: id, ingredientName: name, quantity, unit, optional: false, displayOrder }
}

const alubias = [
  row(ALUBIA, 'alubia blanca', 400, 'g', 0),
  row(PIMIENTO, 'pimiento rojo', 0.5, 'u', 1),
  { ...row(QUESO, 'queso parmesano', 30, 'g', 2), displayQuantity: 3, displayUnit: 'cda' },
]

describe('applyIngredientOverrides', () => {
  it('without overrides, returns the recipe as it is', () => {
    expect(applyIngredientOverrides(alubias, [])).toBe(alubias)
    expect(applyIngredientOverrides(alubias, null)).toBe(alubias)
  })

  it('a removed ingredient is gone (Laura: pimiento rojo out, puerro in)', () => {
    const overrides: IngredientOverride[] = [
      { kind: 'remove', recipeIngredientId: PIMIENTO },
      { kind: 'add', label: 'puerro', quantity: 80, unit: 'g' },
    ]
    const out = applyIngredientOverrides(alubias, overrides)
    expect(out.map((i) => i.ingredientName)).toEqual(['alubia blanca', 'queso parmesano', 'puerro'])
    expect(out[2]).toMatchObject({ quantity: 80, unit: 'g', displayOrder: 3 })
  })

  it('a remove wins over a modify of the same row, in any order', () => {
    const a = applyIngredientOverrides(alubias, [
      { kind: 'modify', recipeIngredientId: QUESO, quantity: 10 },
      { kind: 'remove', recipeIngredientId: QUESO },
    ])
    const b = applyIngredientOverrides(alubias, [
      { kind: 'remove', recipeIngredientId: QUESO },
      { kind: 'modify', recipeIngredientId: QUESO, quantity: 10 },
    ])
    expect(a.map((i) => i.id)).toEqual([ALUBIA, PIMIENTO])
    expect(b.map((i) => i.id)).toEqual([ALUBIA, PIMIENTO])
  })

  it('a modified row carries the new amount and drops the old «3 cda» label', () => {
    const [, , queso] = applyIngredientOverrides(alubias, [
      { kind: 'modify', recipeIngredientId: QUESO, quantity: 10, unit: null },
    ])
    expect(queso).toMatchObject({ id: QUESO, quantity: 10, unit: 'g', displayQuantity: null, displayUnit: null })
  })

  it('an add without a quantity reads «al gusto»', () => {
    const out = applyIngredientOverrides(alubias, [{ kind: 'add', label: 'comino' }])
    expect(out.at(-1)).toMatchObject({ ingredientName: 'comino', unit: 'al_gusto', quantity: 0 })
  })
})
