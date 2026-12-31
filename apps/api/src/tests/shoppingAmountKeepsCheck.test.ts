/**
 * PRO-1418: changing how much of a line is bought (from Mimo or from the
 * list) never ticks it nor unticks it. Familia Ruiz, 2026-12-09: the garlic
 * said «Te faltan 3 u · ya tienes 7»; Mimo set it to 7 and it came back
 * ticked, «12 comprados».
 */
import { describe, expect, it } from 'vitest'
import type { ShoppingItem } from '@ona/shared'
import { carryItemState, editMenuLine } from '../services/shoppingItemState.js'

const WEEK = '2026-12-07'
const TODAY = '2026-12-09'
const UNTIL = '2026-12-20'
const ajo = (extra: Partial<ShoppingItem> = {}): ShoppingItem =>
  ({ id: 'menu:ajo:u', ingredientId: 'ajo', name: 'Ajo', quantity: 10, unit: 'u', aisle: 'produce', checked: false, inStock: false, kind: 'menu', weeks: { [WEEK]: 10 }, ...extra }) as ShoppingItem

/** A GET of the list after the edit: the rows just saved are the previous ones. */
const rebuild = (prev: ShoppingItem[], state: ReturnType<typeof editMenuLine>) =>
  carryItemState([ajo()], prev, state, undefined, { today: TODAY, rangeTo: UNTIL })

describe('changing the amount keeps the line as it was (PRO-1418)', () => {
  it('a line with «ya tienes 7» (bought before) set to 7 stays to buy', () => {
    // 7 bought earlier this week: the line asks 10 → «Te faltan 3 · ya tienes 7».
    const first = carryItemState([ajo()], [], { 'ajo|u': { checked: true, inStock: false, pricePerUnit: null, quantity: 7, weeks: { [WEEK]: 7 } } }, undefined, { today: TODAY, rangeTo: UNTIL })
    const line = first.items[0]
    expect(line).toMatchObject({ checked: false, haveQuantity: 7, haveSource: 'checked' })

    const state = editMenuLine(line, first.state, { quantity: 7 }, UNTIL)
    expect(line.checked).toBe(false)
    const after = rebuild([line], state)
    expect(after.items[0]).toMatchObject({ quantity: 7, checked: false, inStock: false })
    // And once more: it doesn't tick itself on a later GET.
    expect(rebuild(after.items, after.state).items[0].checked).toBe(false)
  })

  it('a line to buy with nothing marked stays to buy', () => {
    const line = ajo()
    const state = editMenuLine(line, null, { quantity: 7 }, UNTIL)
    expect(rebuild([line], state).items[0]).toMatchObject({ quantity: 7, checked: false })
  })

  it('a bought line stays bought, also with more than was bought', () => {
    for (const quantity of [7, 14]) {
      const first = carryItemState([ajo()], [ajo({ checked: true })], null, undefined, { today: TODAY, rangeTo: UNTIL })
      const line = first.items[0]
      expect(line.checked).toBe(true)
      const state = editMenuLine(line, first.state, { quantity }, UNTIL)
      const after = rebuild([line], state)
      expect(after.items[0]).toMatchObject({ quantity, checked: true })
      expect(after.items[0].haveQuantity).toBeUndefined()
      expect(rebuild(after.items, after.state).items[0]).toMatchObject({ quantity, checked: true })
    }
  })
})
