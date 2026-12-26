/**
 * PRO-1265 (Dani y Sara, 2026-11-17): «Ya en casa» showed «Tortillas de maíz
 * sin gluten 4 u» and «Calabacín 1 u» with neither in the pantry — an «en
 * casa» remembered from an older week. On every rebuild a line keeps «en
 * casa» only for what the pantry has now.
 */
import { describe, expect, it } from 'vitest'
import { missingQuantity, type ShoppingItem } from '@ona/shared'
import { sameName, withPantryAtHome, type PantryAmount } from '../services/shoppingPantry.js'
import { carryItemState } from '../services/shoppingItemState.js'

const line = (ingredientId: string, quantity: number, unit = 'u', extra: Partial<ShoppingItem> = {}): ShoppingItem =>
  ({ id: `menu:${ingredientId}:${unit}`, ingredientId, name: ingredientId, quantity, unit, aisle: 'produce', checked: false, inStock: false, kind: 'menu', ...extra }) as ShoppingItem
const manual = (name: string, extra: Partial<ShoppingItem> = {}): ShoppingItem =>
  ({ id: `m-${name}`, ingredientId: null, name, quantity: 1, unit: 'u', aisle: 'otros', checked: false, inStock: false, kind: 'manual', ...extra }) as ShoppingItem
const row = (name: string, quantity: number, unit = 'u', ingredientId: string | null = null): PantryAmount => ({ ingredientId, name, quantity, unit })
const atHome = (items: ShoppingItem[]) => items.filter((i) => i.inStock).map((i) => i.name)

/**
 * PRO-1417 (Familia Ruiz 2026-12-09/10, Laura 2026-12-09): the «ya tienes» of
 * the list is what the pantry holds. Ruiz had 800 g of tomate triturado and the
 * line said «ya tienes 1600» (part bought for two weeks); the ajo «ya tienes 7»
 * with 18; the aceite suave «ya tienes 300» with 100. Laura's «medio calabacín»
 * in the fridge, with no amount, left «Calabacín 75 g» with nothing.
 */
describe('the «ya tienes» comes from the pantry (PRO-1417)', () => {
  // Ruiz's pantry on 2026-12-10 (`04-despensa.jpg`).
  const ruiz = [
    row('Tomate triturado', 800, 'g', 'tomate-triturado'),
    row('Cebolla', 4, 'u', 'cebolla'),
    row('Pimiento verde', 300, 'g', 'pimiento-verde'),
    row('Laurel', 5, 'u', 'laurel'),
    row('Aceite de oliva suave', 100, 'ml', 'aceite-suave'),
    row('Ajo', 18, 'u', 'ajo'),
    row('Aceite de oliva virgen extra', 50, 'ml', 'aove'),
  ]
  const says = (it: ShoppingItem) => (it.haveQuantity ? `Te faltan ${missingQuantity(it)} ${it.unit} · ya tienes ${it.haveQuantity} ${it.unit}` : `${it.quantity} ${it.unit}`)

  it('800 g of tomate in the pantry and a line of 1000 g: «Te faltan 200 g · ya tienes 800 g», marked or not', () => {
    const tomate = (extra: Partial<ShoppingItem> = {}) => line('tomate-triturado', 1000, 'g', { name: 'Tomate triturado', ...extra })
    expect(says(withPantryAtHome([tomate()], ruiz)[0])).toBe('Te faltan 200 g · ya tienes 800 g')
    expect(says(withPantryAtHome([tomate({ inStock: true })], ruiz)[0])).toBe('Te faltan 200 g · ya tienes 800 g')
    expect(says(withPantryAtHome([tomate({ haveQuantity: 600, haveSource: 'inStock' })], ruiz)[0])).toBe('Te faltan 200 g · ya tienes 800 g')
    // Bought for two weeks (1600), with 800 in the pantry: the pantry.
    const bought = tomate({ haveQuantity: 1600, haveSource: 'checked', quantity: 1800, mark: { source: 'checked', quantity: 1600, weeks: { '2026-12-07': 800, '2026-12-14': 800 } } })
    expect(says(withPantryAtHome([bought], ruiz)[0])).toBe('Te faltan 1000 g · ya tienes 800 g')
  })

  it('the rest of Ruiz\'s list says what the pantry holds', () => {
    const out = withPantryAtHome(
      [
        line('ajo', 21, 'u', { name: 'Ajo', haveQuantity: 7, haveSource: 'inStock' }),
        line('cebolla', 7, 'u', { name: 'Cebolla', haveQuantity: 3, haveSource: 'inStock' }),
        line('aceite-suave', 400, 'ml', { name: 'Aceite de oliva suave', haveQuantity: 300, haveSource: 'inStock' }),
        line('aove', 850, 'ml', { name: 'Aceite de oliva virgen extra', haveQuantity: 762, haveSource: 'checked', mark: { source: 'checked', quantity: 762 } }),
        line('pimiento-verde', 300, 'g', { name: 'Pimiento verde', haveQuantity: 125, haveSource: 'inStock' }),
      ],
      ruiz,
    )
    expect(out.map(says)).toEqual([
      'Te faltan 3 u · ya tienes 18 u',
      'Te faltan 3 u · ya tienes 4 u',
      'Te faltan 300 ml · ya tienes 100 ml',
      'Te faltan 800 ml · ya tienes 50 ml',
      '300 g',
    ])
    // Marked «en casa» in part, and the pantry has the whole line: «en casa».
    expect(out[4].inStock).toBe(true)
  })

  it('what the pantry holds without an amount that compares is «ya tienes algo», never nothing (Laura)', () => {
    const convert = () => null
    const calabacin = line('calabacin', 75, 'g', { name: 'Calabacín' })
    const calabaza = line('calabaza', 150, 'g', { name: 'Calabaza' })
    const laura = [row('Calabacín', 0.5, 'u', 'calabacin'), row('calabaza', 1, 'u')]
    const out = withPantryAtHome([calabacin, calabaza], laura, convert)
    expect(out.map((i) => i.pantryHave)).toEqual([null, null])
    // Still to buy: the pantry never marks a line «en casa» by itself.
    expect(out.every((i) => !i.inStock && !i.haveQuantity && i.quantity > 0)).toBe(true)
    // As much as the line or more: the amount, and the line stays to buy.
    const lots = withPantryAtHome([line('ajo', 7, 'u', { name: 'Ajo' })], ruiz)[0]
    expect(lots).toMatchObject({ pantryHave: 18, inStock: false, quantity: 7 })
    expect(missingQuantity(lots)).toBe(7)
  })

  it('what the pantry said is never remembered as a mark, and part bought survives it', () => {
    const tomate = line('tomate-triturado', 1000, 'g', { name: 'Tomate triturado' })
    const first = withPantryAtHome([tomate], ruiz)
    expect(first[0]).toMatchObject({ haveQuantity: 800, haveSource: 'pantry' })
    // Next rebuild with the pantry emptied: nothing «ya tienes».
    const { items, state } = carryItemState([line('tomate-triturado', 1000, 'g', { name: 'Tomate triturado' })], first, {})
    expect(state['tomate-triturado|g']).toBeUndefined()
    expect(says(withPantryAtHome(items, [])[0])).toBe('1000 g')
    expect(withPantryAtHome(first, [])[0].haveQuantity).toBeUndefined()
    // Part bought for this week, hidden by the pantry, comes back without it.
    const bought = line('tomate-triturado', 1000, 'g', { name: 'Tomate triturado', haveQuantity: 300, haveSource: 'checked', mark: { source: 'checked', quantity: 300 } })
    const shown = withPantryAtHome([bought], ruiz)
    expect(says(shown[0])).toBe('Te faltan 200 g · ya tienes 800 g')
    const again = carryItemState([line('tomate-triturado', 1000, 'g', { name: 'Tomate triturado' })], shown, {})
    expect(says(withPantryAtHome(again.items, [])[0])).toBe('Te faltan 700 g · ya tienes 300 g')
  })

  it('ticked, left out and manual lines are not the pantry\'s business', () => {
    const ticked = line('ajo', 7, 'u', { checked: true })
    const skipped = line('ajo', 7, 'u', { skipped: true })
    const hand = manual('Ajo')
    expect(withPantryAtHome([ticked, skipped, hand], ruiz)).toEqual([ticked, skipped, hand])
  })
})

describe('withPantryAtHome (PRO-1265)', () => {
  it('with an empty pantry nothing is «Ya en casa», even what the memory marked', () => {
    // The memory of an older week marks tortillas and calabacín «en casa».
    const { items } = carryItemState(
      [line('tortillas', 4), line('calabacin', 1)],
      [],
      { 'tortillas|u': { checked: false, inStock: true, pricePerUnit: null, quantity: 4 }, 'calabacin|u': { checked: false, inStock: true, pricePerUnit: null } },
    )
    expect(atHome(items)).toEqual(['tortillas', 'calabacin'])
    const out = withPantryAtHome([...items, manual('Tamari (salsa de soja sin gluten)', { inStock: true })], [])
    expect(atHome(out)).toEqual([])
    expect(out.every((i) => !i.mark && !i.haveQuantity)).toBe(true)
  })

  it('as much as the line in the pantry → stays «en casa»; less → pending for the rest', () => {
    const out = withPantryAtHome(
      [line('tortillas', 4, 'u', { inStock: true }), line('arroz', 500, 'g', { inStock: true })],
      [row('Tortillas', 6, 'u', 'tortillas'), row('Arroz', 200, 'g', 'arroz')],
    )
    expect(out[0].inStock).toBe(true)
    expect(out[1]).toMatchObject({ inStock: false, haveQuantity: 200, haveSource: 'inStock' })
    expect(missingQuantity(out[1])).toBe(300)
  })

  it('a partial «ya tienes» never says more than the pantry holds', () => {
    const cebolla = line('cebolla', 7, 'u', { haveQuantity: 3, haveSource: 'inStock' })
    expect(withPantryAtHome([cebolla], [row('Cebolla', 1, 'u', 'cebolla')])[0]).toMatchObject({ haveQuantity: 1, inStock: false })
    expect(withPantryAtHome([cebolla], [])[0].haveQuantity).toBeUndefined()
    // What was bought (not «en casa») is not the pantry's business.
    const bought = line('ajo', 8, 'u', { haveQuantity: 3, haveSource: 'checked' })
    expect(withPantryAtHome([bought], [])[0]).toBe(bought)
  })

  it('a row backs the line by catalogue ingredient (also a joined one) or by name', () => {
    const huevos = line('huevo', 10, 'u', { name: 'Huevos', inStock: true, mergedIngredientIds: ['yema'] })
    expect(withPantryAtHome([huevos], [row('Yemas', 12, 'u', 'yema')])[0].inStock).toBe(true)
    expect(withPantryAtHome([huevos], [row('huevos', 12, 'u')])[0].inStock).toBe(true)
    expect(withPantryAtHome([huevos], [row('Huevos de codorniz', 12, 'u')])[0].inStock).toBe(false)
    const muslo = manual('Muslo de pollo', { inStock: true, quantity: 250, unit: 'g' })
    expect(withPantryAtHome([muslo], [row('muslo de pollo', 300, 'g')])[0].inStock).toBe(true)
    expect(withPantryAtHome([muslo], [row('Muslo de pollo', 0, 'g')])[0].inStock).toBe(false)
  })

  it('converts with the catalogue; an amount that does not compare leaves the mark', () => {
    const convert = (_id: string, q: number, from: string, to: string) => (from === 'u' && to === 'g' ? q * 150 : null)
    const cebolla = line('cebolla', 300, 'g', { inStock: true })
    expect(withPantryAtHome([cebolla], [row('Cebolla', 2, 'u', 'cebolla')], convert)[0].inStock).toBe(true)
    expect(withPantryAtHome([cebolla], [row('Cebolla', 1, 'u', 'cebolla')], convert)[0]).toMatchObject({ inStock: false, haveQuantity: 150 })
    expect(withPantryAtHome([cebolla], [row('Cebolla', 1, 'kg', 'cebolla')])[0].inStock).toBe(true)
    expect(withPantryAtHome([cebolla], [row('Cebolla', 2, 'cda', 'cebolla')])[0].inStock).toBe(true)
  })

  it('never marks a line «en casa» by itself', () => {
    const tortillas = line('tortillas', 4)
    // It says how much there is (PRO-1417), and the line stays to buy.
    expect(withPantryAtHome([tortillas], [row('Tortillas', 10, 'u', 'tortillas')])[0]).toEqual({ ...tortillas, pantryHave: 10 })
  })

  it('names compare without accents, case or a plural', () => {
    expect(sameName('Calabacines', 'calabacín')).toBe(true)
    expect(sameName('Tortillas de maíz sin gluten', 'tortilla de maiz sin gluten')).toBe(true)
    expect(sameName('Tamari', 'Tamari sin gluten')).toBe(false)
  })
})

/**
 * PRO-1400 (Familia Ruiz 2026-12-05): Mimo left the garlic and the eggs at the
 * week's amount and the line still read «Te faltan 6 u · ya tienes 18» with 18
 * cloves in the pantry. A line with the household's own amount shows that
 * amount alone.
 */
describe('the household amount is one number (PRO-1400)', () => {
  const pantry = [row('Ajo', 18, 'u', 'ajo'), row('Huevos', 10, 'u', 'huevo')]

  it('no «ya tienes» from the pantry on a line with its own amount', () => {
    const ajo = line('ajo', 7, 'u', { name: 'Ajo', menuQuantity: 24 })
    const huevo = line('huevo', 31, 'u', { name: 'Huevo', menuQuantity: 41 })
    expect(withPantryAtHome([ajo, huevo], pantry)).toEqual([ajo, huevo])
  })

  it('what the pantry said before the change goes away', () => {
    const huevo = line('huevo', 31, 'u', { name: 'Huevo', menuQuantity: 41, haveQuantity: 10, haveSource: 'pantry' })
    const [out] = withPantryAtHome([huevo], pantry)
    expect(out).toMatchObject({ quantity: 31 })
    expect(out.haveQuantity).toBeUndefined()
    expect('pantryHave' in out).toBe(false)
  })

  it('the menu amount keeps the pantry «ya tienes»; a partial «en casa» the household marked stays', () => {
    expect(withPantryAtHome([line('huevo', 41, 'u', { name: 'Huevo' })], pantry)[0]).toMatchObject({ haveQuantity: 10, haveSource: 'pantry' })
    const marked = line('huevo', 31, 'u', { name: 'Huevo', menuQuantity: 41, haveQuantity: 10, haveSource: 'inStock' })
    expect(withPantryAtHome([marked], pantry)[0]).toMatchObject({ haveQuantity: 10, haveSource: 'inStock' })
  })
})
