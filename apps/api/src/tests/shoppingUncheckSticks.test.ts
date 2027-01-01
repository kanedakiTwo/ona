/**
 * PRO-1428 (Familia Ruiz, 2026-12-10): the extra virgin olive oil joins the
 * two olive oils of the catalogue (PRO-177). Unticked on the list (200), it
 * came back ticked on the next read: the joined line gathered the old
 * «comprado» of the other oil, remembered in `item_state` from before.
 */
import { describe, expect, it } from 'vitest'
import type { ShoppingItem } from '@ona/shared'
import { carryItemState, editMenuLine, toggleChecked } from '../services/shoppingItemState.js'

const aove = (extra: Partial<ShoppingItem> = {}): ShoppingItem =>
  ({
    id: 'menu:aove:ml',
    ingredientId: 'aove',
    name: 'aceite de oliva virgen extra',
    quantity: 300,
    unit: 'ml',
    aisle: 'despensa',
    checked: false,
    inStock: false,
    kind: 'menu',
    mergedIngredientIds: ['aceite-oliva'],
    ...extra,
  }) as ShoppingItem

/** Ticked twice before: as its own line and on the other oil's, still in memory. */
const remembered = {
  'aceite-oliva|ml': { checked: true, inStock: false, pricePerUnit: null, quantity: 100 },
  'aove|ml': { checked: true, inStock: false, pricePerUnit: null, quantity: 300 },
}

describe('unticking a joined line sticks (PRO-1428)', () => {
  it('stays «por comprar» on the next rebuilds', () => {
    const shown = carryItemState([aove()], [], remembered)
    expect(shown.items[0].checked).toBe(true)
    const unticked = toggleChecked({ ...shown.items[0] })
    const again = carryItemState([aove()], [unticked], shown.state)
    expect(again.items[0].checked).toBe(false)
    const third = carryItemState([aove()], again.items, again.state)
    expect(third.items[0].checked).toBe(false)
  })

  it('also when Mimo changed its amount before', () => {
    const shown = carryItemState([aove()], [], remembered)
    const row = { ...shown.items[0] }
    const state = editMenuLine(row, shown.state, { quantity: 500 }, '2026-12-13')
    toggleChecked(row)
    const again = carryItemState([aove()], [row], state, undefined, { today: '2026-12-10', rangeTo: '2026-12-13' })
    expect(again.items[0]).toMatchObject({ checked: false, quantity: 500 })
    const third = carryItemState([aove()], again.items, again.state, undefined, { today: '2026-12-10', rangeTo: '2026-12-13' })
    expect(third.items[0]).toMatchObject({ checked: false, quantity: 500 })
  })

  it('ticked again, it reads ticked', () => {
    const unticked = carryItemState([aove()], [aove()], remembered)
    const ticked = toggleChecked({ ...unticked.items[0] })
    expect(carryItemState([aove()], [ticked], unticked.state).items[0].checked).toBe(true)
  })
})
