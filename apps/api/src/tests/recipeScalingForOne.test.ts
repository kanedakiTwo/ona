/**
 * PRO-1430 — Laura (hogares de prueba, 2026-12-10), the week of the 14th at
 * 1 serving: «Patata · 6 grandes · 300 g», «Nata líquida · 1 brick · 50 ml»,
 * «Salsa de tomate · 6 cucharadas · 23 g», «aceite 1.5 ml». The piece in the
 * note follows the grams (or goes), and what is under a measurable amount
 * becomes a kitchen one.
 */
import { describe, expect, it } from 'vitest'
import { scaleIngredientNote } from '@ona/shared'
import { scaleRecipe } from '../services/recipeScaler.js'

const row = (id: string, name: string, quantity: number, unit: string, note?: string) => ({
  id, ingredientId: `i-${id}`, ingredientName: name, quantity, unit, optional: false, displayOrder: 0,
  ...(note ? { note } : {}),
})

const recipe = (name: string, servings: number, ingredients: unknown[]) =>
  ({ id: name, name, servings, ingredients, steps: [] }) as any

describe('the three recipes of the week of the 14th, at 1 serving', () => {
  it('patatas viudas: the potatoes, the onion and the spoons go down with the grams', () => {
    const out = scaleRecipe(recipe('Patatas viudas con huevo escalfado', 4, [
      row('p', 'Patata', 1200, 'g', '6 grandes'),
      row('c', 'Cebolla', 300, 'g', '2 grandes'),
      row('t', 'Salsa de tomate', 90, 'g', '6 cucharadas'),
    ]), 1)
    const [patata, cebolla, tomate] = out.ingredients
    expect([patata.note, patata.quantity, patata.unit]).toEqual(['1½ grandes', 300, 'g'])
    expect([cebolla.note, cebolla.quantity]).toEqual(['½ grande', 75])
    expect([tomate.note, tomate.quantity]).toEqual(['1½ cucharadas', 23])
  })

  it('crema de champiñones: a quarter of a brick is not «1 brick», the count goes', () => {
    const out = scaleRecipe(recipe('Crema de champiñones', 4, [
      row('n', 'Nata líquida', 200, 'ml', '1 brick'),
    ]), 1)
    expect(out.ingredients[0].quantity).toBe(50)
    expect(out.ingredients[0].unit).toBe('ml')
    expect(out.ingredients[0].note).toBeUndefined()
  })

  it('curry de berenjena: 1.5 ml of oil is half a teaspoon', () => {
    const out = scaleRecipe(recipe('Curry de berenjena', 4, [
      row('a', 'Aceite de oliva virgen extra', 6, 'ml'),
      row('v', 'Vinagre', 40, 'ml'),
    ]), 1)
    expect([out.ingredients[0].quantity, out.ingredients[0].unit]).toEqual([0.5, 'cdita'])
    expect([out.ingredients[1].quantity, out.ingredients[1].unit]).toEqual([2, 'cdita'])
  })

  it('15 ml and up stay in ml', () => {
    const out = scaleRecipe(recipe('Aliño', 2, [row('a', 'Aceite', 40, 'ml')]), 1)
    expect([out.ingredients[0].quantity, out.ingredients[0].unit]).toEqual([20, 'ml'])
  })
})

describe('scaleIngredientNote: sizes, measures and packages', () => {
  it('a size word counts pieces, with singular and plural', () => {
    expect(scaleIngredientNote('2 medianas, picadas', 1 / 4)).toBe('½ mediana, picadas')
    expect(scaleIngredientNote('1 grande', 2)).toBe('2 grandes')
    expect(scaleIngredientNote('Patata: 6 grandes', 1 / 4)).toBe('Patata: 6 grandes')
  })

  it('a spoon under a half turns to teaspoons, and under half a teaspoon goes', () => {
    expect(scaleIngredientNote('1 cucharada', 1 / 4)).toBe('1 cucharadita')
    expect(scaleIngredientNote('1 cucharadita, molida', 1 / 4)).toBe('molida')
    expect(scaleIngredientNote('2 vasos', 1 / 4)).toBe('½ vaso')
  })

  it('a package stays only while it is whole packages', () => {
    expect(scaleIngredientNote('2 latas', 1 / 2)).toBe('1 lata')
    expect(scaleIngredientNote('1 lata', 3)).toBe('3 latas')
    expect(scaleIngredientNote('1 brick de 200 ml', 1 / 4)).toBe('')
    expect(scaleIngredientNote('2 latas, escurridas', 1 / 4)).toBe('escurridas')
  })
})
