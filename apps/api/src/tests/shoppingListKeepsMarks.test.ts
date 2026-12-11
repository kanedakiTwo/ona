/**
 * PRO-1409 (Dani y Sara 2026-12-07: «22/50 · 19 comprados · 3 en casa» →
 * «0/48 · 0 comprados · 0 en casa» after «Hoy», «Mañana», «Esta semana»):
 * a list with marks that is rebuilt — another range, or a menu's
 * «Regenerar» (rows with no `weeks`) and then the rolling read again —
 * keeps what was bought and what is at home. The route itself (same id,
 * reads one after the other) is in `shoppingListKeepsMarks.smoke.ts`.
 */
import { describe, expect, it } from 'vitest'
import type { ShoppingItem } from '@ona/shared'
import { carryItemState, toggleChecked, type ItemStateMap } from '../services/shoppingItemState.js'

const W7 = '2026-12-07'
const W14 = '2026-12-14'
const TODAY = '2026-12-07'

const line = (ingredientId: string, quantity: number, weeks?: Record<string, number>): ShoppingItem =>
  ({
    id: `menu:${ingredientId}:g`,
    ingredientId,
    name: ingredientId,
    quantity,
    unit: 'g',
    aisle: 'despensa',
    checked: false,
    inStock: false,
    kind: 'menu',
    ...(weeks ? { weeks } : {}),
  }) as ShoppingItem

type List = { items: ShoppingItem[]; state: ItemStateMap }
const read = (fresh: ShoppingItem[], prev: List, rangeTo = '2026-12-20'): List =>
  carryItemState(fresh, prev.items, prev.state, undefined, { today: TODAY, rangeTo })

/** The two weeks: chili (this week), quinoa (both), arroz (next week). */
const twoWeeks = () => [
  line('carne', 500, { [W7]: 500 }),
  line('quinoa', 300, { [W7]: 150, [W14]: 150 }),
  line('arroz', 200, { [W14]: 200 }),
]

describe('a list with marks that is rebuilt keeps them (PRO-1409)', () => {
  function marked(): List {
    let list = read(twoWeeks(), { items: [], state: {} })
    for (const it of list.items) if (it.ingredientId !== 'arroz') toggleChecked(it)
    list.items.find((i) => i.ingredientId === 'arroz')!.inStock = true
    return list
  }
  const flags = (list: List) =>
    Object.fromEntries(list.items.map((i) => [i.ingredientId, { checked: !!i.checked, inStock: !!i.inStock }]))

  it('«Hoy», «Mañana», «Esta semana» and back to the two weeks: nothing lost', () => {
    let list = marked()
    list = read([line('carne', 500, { [W7]: 500 })], list, TODAY) // Hoy
    expect(list.items[0].checked).toBe(true)
    list = read([line('quinoa', 150, { [W7]: 150 })], list, '2026-12-08') // Mañana
    expect(list.items[0].checked).toBe(true)
    list = read([line('carne', 500, { [W7]: 500 }), line('quinoa', 150, { [W7]: 150 })], list, '2026-12-13') // Esta semana
    list = read(twoWeeks(), list)
    expect(flags(list)).toEqual({
      carne: { checked: true, inStock: false },
      quinoa: { checked: true, inStock: false },
      arroz: { checked: false, inStock: true },
    })
  })

  it('a menu change that rebuilds the rows without weeks («Regenerar») keeps them, for both weeks', () => {
    let list = marked()
    // POST …/regenerate: the menu's rows, no `weeks`, carried over the list.
    list = read([line('carne', 500), line('quinoa', 300), line('arroz', 200)], list)
    expect(flags(list)).toEqual({
      carne: { checked: true, inStock: false },
      quinoa: { checked: true, inStock: false },
      arroz: { checked: false, inStock: true },
    })
    // The next rolling read: the quinoa bought for both weeks is still bought for both.
    list = read(twoWeeks(), list)
    expect(list.items.find((i) => i.ingredientId === 'quinoa')).toMatchObject({ checked: true })
    expect(list.items.find((i) => i.ingredientId === 'quinoa')!.haveQuantity).toBeUndefined()
  })

  it('when the menu changes, what stays keeps its mark and what is new is pending', () => {
    let list = marked()
    // The dinner becomes a curry: no more carne, garbanzos new.
    list = read([line('quinoa', 300, { [W7]: 150, [W14]: 150 }), line('arroz', 200, { [W14]: 200 }), line('garbanzos', 400, { [W7]: 400 })], list)
    expect(flags(list)).toEqual({
      quinoa: { checked: true, inStock: false },
      arroz: { checked: false, inStock: true },
      garbanzos: { checked: false, inStock: false },
    })
    // And the carne comes back marked if the chili returns.
    list = read(twoWeeks(), list)
    expect(list.items.find((i) => i.ingredientId === 'carne')!.checked).toBe(true)
  })
})
