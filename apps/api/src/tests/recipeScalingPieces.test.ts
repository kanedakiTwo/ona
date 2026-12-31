/**
 * PRO-1558 — Laura (hogares de prueba, 2026-12-27), «Crema de champiñones»
 * «Para 1 ración»: «Cebolla (0.25 → redondea a 1) 1 ud · Patata (0.25 →
 * redondea a 1) 1 ud · Ajo (0.5 → redondea a 1)», and above, «Rinde unos
 * 1,3 l». The pieces are quarters and halves, said as such («¼ de cebolla»,
 * «½ diente de ajo»), and the yield follows the servings.
 */
import { describe, expect, it } from 'vitest'
import { formatPieces, pieceFractionLabel, roundPieces, scaleYieldText } from '@ona/shared'
import { scaleRecipe } from '../services/recipeScaler.js'

const row = (id: string, name: string, quantity: number, unit: string, optional = false) => ({
  id, ingredientId: `i-${id}`, ingredientName: name, quantity, unit, optional, displayOrder: 0,
})

const recipe = (name: string, servings: number, ingredients: unknown[], yieldText?: string) =>
  ({ id: name, name, servings, ingredients, steps: [], ...(yieldText ? { yieldText } : {}) }) as any

describe('crema de champiñones for 4, at 1 serving', () => {
  const out = scaleRecipe(recipe('Crema de champiñones', 4, [
    row('h', 'Champiñones', 600, 'g'),
    row('c', 'Cebolla', 1, 'u'),
    row('p', 'Patata', 1, 'u'),
    row('a', 'Ajo', 2, 'u'),
  ], 'unos 1,3 l'), 1)

  it('the pieces are a quarter and a half, with no «redondea a»', () => {
    const [champis, cebolla, patata, ajo] = out.ingredients
    expect(champis.quantity).toBe(150)
    expect([cebolla.quantity, patata.quantity, ajo.quantity]).toEqual([0.25, 0.25, 0.5])
    for (const ing of out.ingredients) expect(ing.roundingNote).toBeUndefined()
  })

  it('they read «¼ de cebolla», «½ diente de ajo»', () => {
    const [, cebolla, , ajo] = out.ingredients
    expect(pieceFractionLabel(cebolla.quantity, 'Cebolla')).toBe('¼ de cebolla')
    expect(pieceFractionLabel(ajo.quantity, 'Ajo')).toBe('½ diente de ajo')
  })

  it('the yield follows the servings', () => {
    expect(out.yieldText).toBe('unos 325 ml')
  })
})

describe('the other recipes Laura, Dani and Sara saw', () => {
  it('guiso for 2 at 1: half a carrot and half an onion', () => {
    const out = scaleRecipe(recipe('Guiso', 2, [row('z', 'Zanahoria', 1, 'u'), row('c', 'Cebolla', 1, 'u')]), 1)
    expect(out.ingredients.map((i) => pieceFractionLabel(i.quantity, i.ingredientName))).toEqual([
      '½ de zanahoria',
      '½ de cebolla',
    ])
  })

  it('picadillo for 4 at 2: half an optional chilli', () => {
    const out = scaleRecipe(recipe('Picadillo', 4, [row('g', 'Guindilla', 1, 'u', true)]), 2)
    expect(out.ingredients[0].quantity).toBe(0.5)
    expect(out.ingredients[0].roundingNote).toBeUndefined()
  })

  it('a whole piece or more is not a fraction label', () => {
    expect(pieceFractionLabel(1, 'Cebolla')).toBeNull()
    expect(pieceFractionLabel(1.5, 'Cebolla')).toBeNull()
  })
})

describe('roundPieces / formatPieces', () => {
  it('quarters under one, halves under four, whole from four', () => {
    expect([0.1, 0.33, 0.5, 0.7].map(roundPieces)).toEqual([0.25, 0.25, 0.5, 0.75])
    expect([1.2, 1.4, 2.75].map(roundPieces)).toEqual([1, 1.5, 3])
    expect([4.4, 6.6].map(roundPieces)).toEqual([4, 7])
  })

  it('reads in kitchen fractions', () => {
    expect([0.25, 0.5, 0.75, 1, 1.5, 2].map(formatPieces)).toEqual(['¼', '½', '¾', '1', '1½', '2'])
  })
})

describe('scaleYieldText', () => {
  it('litres under one go to ml; over one keep a comma', () => {
    expect(scaleYieldText('unos 1,3 l', 1 / 4)).toBe('unos 325 ml')
    expect(scaleYieldText('1 L de salsa', 2)).toBe('2 L de salsa')
    expect(scaleYieldText('1,5 litros', 1 / 2)).toBe('750 ml')
  })

  it('grams and counts scale too', () => {
    expect(scaleYieldText('≈ 400 g de salsa', 1 / 2)).toBe('≈ 200 g de salsa')
    expect(scaleYieldText('≈ 16 alitas', 1 / 4)).toBe('≈ 4 alitas')
    expect(scaleYieldText('4-6 tortitas', 1 / 2)).toBe('2-3 tortitas')
    expect(scaleYieldText('800 g', 2)).toBe('1,6 kg')
  })

  it('a yield with no amount, or the same servings, is as written', () => {
    expect(scaleYieldText('una fuente grande', 1 / 4)).toBe('una fuente grande')
    expect(scaleYieldText('unos 1,3 l', 1)).toBe('unos 1,3 l')
  })
})
