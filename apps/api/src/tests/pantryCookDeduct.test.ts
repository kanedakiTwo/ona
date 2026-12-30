/**
 * PRO-1550 (Familia Ruiz, 2026-12-26 → 30): cooking takes out of the house
 * what the recipe uses, × the rations, and nothing else. 2,2 kg of tomate
 * triturado and the arroz con tomate (500 g for 5) leave 1,7 kg; huevos, ajo
 * or aceite written down by Mimo (no catalogue link) or in another unit come
 * out too; what isn't in the recipe stays.
 */
import { describe, expect, it } from 'vitest'
import { amountInPantryUnit, planPantryDeduct, pantryRowForIngredient, type CookedIngredient, type PantryStock } from '../services/pantryStore.js'

const ing = (over: Partial<CookedIngredient>): CookedIngredient => ({ ingredientId: 'i-tom', ingredientName: 'Tomate triturado', quantity: 500, unit: 'g', ...over })

describe('planPantryDeduct', () => {
  it('2200 g and a recipe of 500 g for 5 cooked for 5 leave 1700 g; what is not in the recipe is not touched', () => {
    const rows: PantryStock[] = [
      { id: 'p-tom', ingredientId: 'i-tom', name: 'Tomate triturado', quantity: 2200, unit: 'g' },
      { id: 'p-tomate', ingredientId: 'i-fresh', name: 'Tomate', quantity: 4, unit: 'u' },
      { id: 'p-zan', ingredientId: null, name: 'Zanahoria', quantity: 5.75, unit: 'u' },
    ]
    const { next, skipped } = planPantryDeduct([ing({})], rows, 5 / 5)
    expect([...next]).toEqual([['p-tom', 1700]])
    expect(skipped).toEqual([])
  })

  it('scales by the rations cooked', () => {
    const rows: PantryStock[] = [{ id: 'p', ingredientId: 'i-tom', name: 'Tomate triturado', quantity: 2200, unit: 'g' }]
    expect(planPantryDeduct([ing({})], rows, 4 / 5).next.get('p')).toBe(1800)
  })

  it('takes from rows Mimo wrote by hand, by name (huevos, ajo)', () => {
    const rows: PantryStock[] = [
      { id: 'p-hue', ingredientId: null, name: 'Huevos', quantity: 36, unit: 'u' },
      { id: 'p-ajo', ingredientId: null, name: 'Ajo (cabeza)', quantity: 14, unit: 'u' },
    ]
    const { next } = planPantryDeduct(
      [ing({ ingredientId: 'i-hue', ingredientName: 'Huevo', quantity: 7, unit: 'u' }), ing({ ingredientId: 'i-ajo', ingredientName: 'Ajo', quantity: 2, unit: 'u' })],
      rows,
      1,
    )
    expect(next).toEqual(new Map([['p-hue', 29], ['p-ajo', 12]]))
  })

  it('converts units: kg rows, g ↔ u through the unit weight, spoons to ml', () => {
    const rows: PantryStock[] = [
      { id: 'p-tom', ingredientId: 'i-tom', name: 'Tomate triturado', quantity: 2.2, unit: 'kg' },
      { id: 'p-zan', ingredientId: 'i-zan', name: 'Zanahoria', quantity: 5.75, unit: 'u' },
      { id: 'p-ace', ingredientId: 'i-ace', name: 'Aceite de oliva', quantity: 1000, unit: 'ml' },
    ]
    const { next, skipped } = planPantryDeduct(
      [
        ing({}),
        ing({ ingredientId: 'i-zan', ingredientName: 'Zanahoria', quantity: 125, unit: 'g', unitWeight: 100 }),
        ing({ ingredientId: 'i-ace', ingredientName: 'Aceite de oliva', quantity: 2, unit: 'cda' }),
      ],
      rows,
      1,
    )
    expect(next).toEqual(new Map([['p-tom', 1.7], ['p-zan', 4.5], ['p-ace', 970]]))
    expect(skipped).toEqual([])
  })

  it('an ingredient in two sections takes both amounts; one that does not convert is skipped, never emptied', () => {
    const rows: PantryStock[] = [
      { id: 'p-man', ingredientId: 'i-man', name: 'Mantequilla', quantity: 100, unit: 'g' },
      { id: 'p-jam', ingredientId: 'i-jam', name: 'Jamón', quantity: 150, unit: 'g' },
    ]
    const { next, skipped } = planPantryDeduct(
      [
        ing({ ingredientId: 'i-man', ingredientName: 'Mantequilla', quantity: 20 }),
        ing({ ingredientId: 'i-man', ingredientName: 'Mantequilla', quantity: 10 }),
        ing({ ingredientId: 'i-jam', ingredientName: 'Jamón', quantity: 2, unit: 'u' }),
        ing({ ingredientId: 'i-sal', ingredientName: 'Sal', quantity: 1, unit: 'pizca' }),
      ],
      rows,
      1,
    )
    expect(next).toEqual(new Map([['p-man', 70]]))
    expect(skipped.map((s) => s.ingredientName)).toEqual(['Jamón', 'Sal'])
  })
})

describe('helpers', () => {
  it('a catalogue row wins over a row with the same name', () => {
    const rows: PantryStock[] = [
      { id: 'hand', ingredientId: null, name: 'Huevo', quantity: 3, unit: 'u' },
      { id: 'cat', ingredientId: 'i-hue', name: 'Huevos camperos', quantity: 12, unit: 'u' },
    ]
    expect(pantryRowForIngredient({ ingredientId: 'i-hue', ingredientName: 'Huevo' }, rows)?.id).toBe('cat')
  })

  it('amountInPantryUnit says null when it does not compare', () => {
    expect(amountInPantryUnit(100, 'g', 'u')).toBeNull()
    expect(amountInPantryUnit(1, 'al_gusto', 'g')).toBeNull()
    expect(amountInPantryUnit(250, 'ml', 'l')).toBe(0.25)
  })
})
