/**
 * The line's sheet on /shopping says which of the menu's dishes the product is
 * for (Miguel, 2027-01-02: «en el detalle de un ingrediente quiero ver de qué
 * receta o recetas vienen»). `aggregateScaledRows` carries the dish names of
 * the rows it joins into `recipes`; a base or a side keeps saying so in
 * `bases` / `sides`.
 */
import { describe, expect, it } from 'vitest'
import { aggregateScaledRows, type CatalogRow, type ScaledRow } from '../services/shoppingList.js'

const cebolla: CatalogRow = { id: 'id-cebolla', name: 'Cebolla', aisle: 'verduras', density: null, unitWeight: 150 }
const lentejas: CatalogRow = { id: 'id-lentejas', name: 'Lentejas', aisle: 'despensa', density: null, unitWeight: null }
const catalog = new Map([cebolla, lentejas].map((c) => [c.id, c]))

describe('each line knows which dishes it is for', () => {
  it('one product in two dishes → one line with both names, in order and without repeats', () => {
    const scaled: ScaledRow[] = [
      { ingredientId: cebolla.id, quantity: 150, unit: 'g', recipe: 'Lentejas estofadas' },
      { ingredientId: cebolla.id, quantity: 100, unit: 'g', recipe: 'Crema de calabaza' },
      { ingredientId: cebolla.id, quantity: 100, unit: 'g', recipe: 'Lentejas estofadas' },
      { ingredientId: lentejas.id, quantity: 300, unit: 'g', recipe: 'Lentejas estofadas' },
    ]
    const items = aggregateScaledRows(scaled, catalog)
    expect(items.find((i) => i.ingredientId === cebolla.id)?.recipes).toEqual(['Crema de calabaza', 'Lentejas estofadas'])
    expect(items.find((i) => i.ingredientId === lentejas.id)?.recipes).toEqual(['Lentejas estofadas'])
  })

  it('what comes only from a base says the base, not a dish', () => {
    const items = aggregateScaledRows([{ ingredientId: cebolla.id, quantity: 200, unit: 'g', base: 'Sofrito' }], catalog)
    expect(items[0]?.bases).toEqual(['Sofrito'])
    expect(items[0]?.recipes).toBeUndefined()
  })
})
