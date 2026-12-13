/**
 * PRO-1307 — the shopping list counts in what is bought. A new household of
 * 4 (2026-11-23, voice cooking mode) heard «ajo (35 unidades)», «champiñones
 * (34 unidades)», «brócoli» and «puerro» with no amount, and a line
 * «cebolla · varias presentaciones (1 cucharada)» next to «cebolla (9
 * unidades)». The buy rules knew how each is bought; the list didn't use them.
 */
import { describe, expect, it } from 'vitest'
import type { ShoppingItem } from '@ona/shared'
import { listBuyAs, shoppingListShareText } from '@ona/shared'
import { aggregateScaledRows, type CatalogRow, type ScaledRow } from '../services/shoppingList.js'
import { itemLabel } from '../services/assistant/appSkills.js'

const cat = (id: string, name: string, extra: Partial<CatalogRow> = {}): CatalogRow => ({
  id,
  name,
  aisle: 'produce',
  density: null,
  unitWeight: null,
  ...extra,
})

function aggregate(rows: Array<[CatalogRow, number, ScaledRow['unit']]>): ShoppingItem[] {
  const catalog = new Map<string, CatalogRow>()
  const scaled: ScaledRow[] = []
  for (const [c, quantity, unit] of rows) {
    catalog.set(c.id, c)
    scaled.push({ ingredientId: c.id, quantity, unit })
  }
  return aggregateScaledRows(scaled, catalog)
}

const ajo = cat('id-ajo', 'ajo')
const dienteDeAjo = cat('id-diente', 'diente de ajo')
const champinones = cat('id-champi', 'champiñones')
const brocoli = cat('id-brocoli', 'brócoli')
const puerro = cat('id-puerro', 'puerro')
const cebolla = cat('id-cebolla', 'cebolla')
const cebollaEnPolvo = cat('id-cebolla-polvo', 'cebolla en polvo', { aisle: 'despensa' })

const byName = (items: ShoppingItem[], name: string) => items.filter((i) => i.name.split(' · ')[0] === name)

describe('the week of that household (PRO-1307)', () => {
  // Four recipes for 4: garlic in cloves (and once in grams), mushrooms by
  // the piece, broccoli and leek with their amount, onions in units and a
  // spoon of chopped onion.
  const items = aggregate([
    [ajo, 12, 'u'],
    [dienteDeAjo, 8, 'u'],
    [ajo, 10, 'u'],
    [ajo, 25, 'g'],
    [champinones, 20, 'u'],
    [champinones, 14, 'u'],
    [brocoli, 1, 'u'],
    [puerro, 2, 'u'],
    [cebolla, 6, 'u'],
    [cebolla, 3, 'u'],
    [cebolla, 1, 'cda'],
  ])

  it('garlic is one line of cloves, bought in heads', () => {
    const lines = items.filter((i) => i.name.startsWith('ajo') || i.name.startsWith('diente'))
    expect(lines).toHaveLength(1)
    // 30 cloves + 25 g (5 cloves) = 35 cloves.
    expect(lines[0]).toMatchObject({ quantity: 35, unit: 'u' })
    expect(listBuyAs(lines[0].name, lines[0].quantity, lines[0].unit)).toEqual({ pieces: '4 cabezas', counted: '35 dientes' })
    expect(itemLabel(lines[0])).toBe('ajos (4 cabezas, 35 dientes)')
  })

  it('mushrooms by the piece go to grams, and trays', () => {
    const [line, ...rest] = byName(items, 'champiñones')
    expect(rest).toHaveLength(0)
    // 34 mushrooms × 20 g = 680 g → 700 g, three 250 g trays.
    expect(line).toMatchObject({ quantity: 700, unit: 'g' })
    expect(listBuyAs(line.name, line.quantity, line.unit)).toEqual({ pieces: '3 bandejas', counted: null })
    expect(itemLabel(line)).toBe('champiñones (3 bandejas, 700 g)')
  })

  it('broccoli and leek keep their amount, also when Mimo reads them', () => {
    const [b] = byName(items, 'brócoli')
    const [p] = byName(items, 'puerro')
    expect(b).toMatchObject({ quantity: 1, unit: 'u' })
    expect(p).toMatchObject({ quantity: 2, unit: 'u' })
    expect(itemLabel(b)).toBe('brócoli (1 unidad)')
    expect(itemLabel(p)).toBe('puerro (2 unidades)')
  })

  it('one onion line: the spoon joins the onions', () => {
    const lines = items.filter((i) => i.name.startsWith('cebolla'))
    expect(lines).toHaveLength(1)
    expect(lines[0].name).toBe('cebolla')
    // 9 onions + 15 g of chopped onion → 10.
    expect(lines[0]).toMatchObject({ quantity: 10, unit: 'u' })
  })

  it('no line says «varias presentaciones»', () => {
    expect(items.filter((i) => i.name.includes('varias presentaciones'))).toEqual([])
  })

  it('«Mandar la lista» reads garlic in heads', () => {
    const [line] = items.filter((i) => i.name.startsWith('ajo'))
    const buyAs = listBuyAs(line.name, line.quantity, line.unit)!
    const text = shoppingListShareText([{ name: 'Ajo', aisle: 'produce', amountText: `${buyAs.pieces} (${buyAs.counted})` }], { origin: 'https://mimoia.com' })
    expect(text).toContain('- Ajo: 4 cabezas (35 dientes)')
  })
})

describe('what stays as it was (PRO-1307)', () => {
  it('onion powder is its own product, with its own name', () => {
    const items = aggregate([
      [cebolla, 2, 'u'],
      [cebollaEnPolvo, 1, 'cdita'],
    ])
    expect(items.map((i) => [i.name, i.quantity, i.unit])).toEqual([
      ['cebolla', 2, 'u'],
      ['cebolla en polvo', 1, 'cdita'],
    ])
  })

  it('garlic only in grams stays in grams, bought as one head', () => {
    const [line] = aggregate([[ajo, 15, 'g']])
    expect(line).toMatchObject({ quantity: 25, unit: 'g' })
    expect(listBuyAs(line.name, line.quantity, line.unit)).toEqual({ pieces: '1 cabeza', counted: null })
  })

  it('mushrooms already in grams stay in grams', () => {
    const [line] = aggregate([[champinones, 300, 'g']])
    expect(line).toMatchObject({ quantity: 300, unit: 'g' })
    expect(listBuyAs(line.name, line.quantity, line.unit)?.pieces).toBe('2 bandejas')
  })

  it('a product without a buy rule keeps separate units as before', () => {
    const quinotto = cat('id-x', 'pasta de miso', { aisle: 'despensa' })
    const items = aggregate([
      [quinotto, 100, 'g'],
      [quinotto, 2, 'cda'],
    ])
    expect(items.map((i) => i.name).sort()).toEqual(['pasta de miso', 'pasta de miso · varias presentaciones'])
  })

  it('an onion line has no «bought as» (it is already pieces), nor does a line typed with no amount read «1 unidad»', () => {
    expect(listBuyAs('cebolla', 9, 'u')).toBeNull()
    expect(itemLabel({ id: 'x', ingredientId: null, name: 'pan', quantity: 1, unit: 'u', kind: 'manual' })).toBe('pan')
  })
})
