/**
 * PRO-1287 — fish, seafood and meat go in «Carnes y pescados», not «Otros».
 * Carmen and Antonio's list (2026-11-18 → 30) had «Pescado blanco»,
 * «Cangrejos», «Galeras», «Pato», «Pescadilla», «Codorniz» and «Cabecero de
 * lomo de cerdo» under «Otros»; Marta and Jorge's, «Merluza o dorada en
 * lomos» and «Pechuga de pollo». Those catalogue rows had no aisle.
 */
import { describe, expect, it } from 'vitest'
import type { ShoppingItem } from '@ona/shared'
import { listAisleFor, proteinAisleByName } from '@ona/shared'
import { aggregateScaledRows, fixedLinesToItems, type CatalogRow, type ScaledRow } from '../services/shoppingList.js'
import { planCatalogAisleFixes } from '../services/catalogIngredientAisles.js'

const cat = (id: string, name: string, aisle: CatalogRow['aisle'] = null): CatalogRow => ({ id, name, aisle, density: null, unitWeight: null })

function aggregate(rows: Array<[CatalogRow, number, ScaledRow['unit']]>): ShoppingItem[] {
  const catalog = new Map<string, CatalogRow>()
  const scaled: ScaledRow[] = []
  for (const [c, quantity, unit] of rows) {
    catalog.set(c.id, c)
    scaled.push({ ingredientId: c.id, quantity, unit })
  }
  return aggregateScaledRows(scaled, catalog)
}

const aisleOf = (items: ShoppingItem[], name: string) => items.find((i) => i.name === name)?.aisle

describe('the list groups fish, seafood and meat in «Carnes y pescados» (PRO-1287)', () => {
  it('«Pescado blanco» and «Cangrejos» without an aisle go to proteinas', () => {
    const items = aggregate([
      [cat('a', 'Pescado blanco'), 400, 'g'],
      [cat('b', 'Cangrejos'), 500, 'g'],
      [cat('c', 'Muslo de pollo', 'proteinas'), 600, 'g'],
    ])
    expect(aisleOf(items, 'pescado blanco')).toBe('proteinas')
    expect(aisleOf(items, 'cangrejos')).toBe('proteinas')
    expect(aisleOf(items, 'muslo de pollo')).toBe('proteinas')
  })

  it('the names the households saw under «Otros», even when the catalogue says otros', () => {
    const names = [
      'Galeras', 'Pato', 'Pescadilla', 'Codorniz', 'Cabecero de lomo de cerdo', 'Pescado blanco para la plancha',
      'Merluza o dorada en lomos', 'Pechuga de pollo', 'Boquerones', 'Bacalao', 'Calamares', 'Mejillones',
    ]
    const items = aggregate(names.map((n, i) => [cat(`id-${i}`, n, i % 2 ? 'otros' : null), 300, 'g']))
    for (const n of names) expect(aisleOf(items, n.toLowerCase()), n).toBe('proteinas')
  })

  it('stocks, sauces, tins and sweets are not «Carnes y pescados»', () => {
    for (const n of [
      'Caldo de pescado', 'Caldo de pollo', 'Salsa de ostras', 'Atún en conserva', 'Anchoas en aceite', 'Pollo en lata',
      'Tinta de calamar', 'Pan de hamburguesa', 'Huevo', 'Patata', 'Galletas tipo maría', 'Chocolate negro', 'Crema de marisco',
    ]) {
      expect(proteinAisleByName(n), n).toBeNull()
    }
  })

  it('a catalogue aisle a curator chose (not otros) and the buy rule aisle still win', () => {
    expect(listAisleFor('Salmón ahumado', null, 'congelados')).toBe('congelados')
    expect(listAisleFor('Huevo', 'lacteos', 'proteinas')).toBe('lacteos')
    expect(listAisleFor('Lechuga', null, null)).toBe('otros')
    expect(listAisleFor('Pato', null, 'otros')).toBe('proteinas')
  })

  it('a fixed meal item that is fish goes to proteinas too', () => {
    const [line] = fixedLinesToItems([{ name: 'Sardinas', quantity: 300, unit: 'g' }])
    expect(line.aisle).toBe('proteinas')
    expect(fixedLinesToItems([{ name: 'Cereales', quantity: 300, unit: 'g' }])[0].aisle).toBe('otros')
  })
})

describe('catalogue backfill (PRO-1287)', () => {
  it('moves fish / meat without an aisle or in otros to proteinas, leaves the rest', () => {
    const plan = planCatalogAisleFixes([
      { id: '1', name: 'Pescado blanco', aisle: null },
      { id: '2', name: 'Cangrejos', aisle: 'otros' },
      { id: '3', name: 'Merluza', aisle: 'proteinas' },
      { id: '4', name: 'Salmón ahumado', aisle: 'congelados' },
      { id: '5', name: 'Caldo de pescado', aisle: null },
      { id: '6', name: 'huevo', aisle: 'proteinas' },
      { id: '7', name: 'huevo', aisle: 'otros' },
    ])
    expect(plan.map((p) => [p.id, p.to])).toEqual([
      ['1', 'proteinas'],
      ['2', 'proteinas'],
      ['6', 'lacteos'],
    ])
  })
})
