/**
 * PRO-1418: PUT …/edit with a new amount (the list's own control and Mimo's
 * change_shopping_item_amount) leaves the line as it was: a line to buy stays
 * to buy, a bought one stays bought, also after the rebuild of the next GET.
 * The «ya tienes» case (Familia Ruiz, ajo) is in shoppingAmountKeepsCheck.test.ts.
 */

import { describe, it, expect } from 'vitest'
import { API_URL, TOKEN, USER_ID, authHeaders as auth, reachable } from './smokeEnv.js'

describe('changing the amount keeps the tick (PRO-1418)', () => {
  it.skipIf(!reachable || !TOKEN || !USER_ID)(
    'a line to buy stays to buy and a bought line stays bought',
    async () => {
      const d = new Date()
      d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
      await fetch(`${API_URL}/menu/generate`, {
        method: 'POST',
        headers: auth(),
        body: JSON.stringify({ userId: USER_ID, weekStart: d.toISOString().slice(0, 10) }),
      })
      const get = async () => (await fetch(`${API_URL}/shopping-list`, { headers: auth() })).json()
      const list = await get()
      const lines = (list?.items ?? []).filter((i: any) => i.ingredientId && i.kind !== 'manual' && i.kind !== 'staple' && !i.skipped)
      expect(lines.length).toBeGreaterThanOrEqual(2)
      const [toBuy, bought] = lines
      const line = (l: any, id: string) => l.items.find((i: any) => i.id === id)
      const put = (id: string, path: string, body?: unknown) =>
        fetch(`${API_URL}/shopping-list/${list.id}/item/${encodeURIComponent(id)}/${path}`, {
          method: 'PUT',
          headers: auth(),
          ...(body ? { body: JSON.stringify(body) } : {}),
        })

      if (toBuy.checked) expect((await put(toBuy.id, 'check')).status).toBe(200)
      if (!bought.checked) expect((await put(bought.id, 'check')).status).toBe(200)

      const r1 = await put(toBuy.id, 'edit', { quantity: toBuy.quantity + 2 })
      expect(r1.status).toBe(200)
      expect(line(await r1.json(), toBuy.id)?.checked).toBeFalsy()
      const r2 = await put(bought.id, 'edit', { quantity: bought.quantity + 2 })
      expect(r2.status).toBe(200)
      expect(line(await r2.json(), bought.id)?.checked).toBe(true)

      // The rebuild of the next GETs keeps both as they were.
      for (let i = 0; i < 2; i++) {
        const again = await get()
        expect(line(again, toBuy.id)).toMatchObject({ quantity: toBuy.quantity + 2, checked: false })
        expect(line(again, bought.id)).toMatchObject({ quantity: bought.quantity + 2, checked: true })
      }

      // Leave the smoke user's list as the menu asks.
      await put(toBuy.id, 'edit', { quantity: null })
      await put(bought.id, 'edit', { quantity: null })
      await put(bought.id, 'check')
    },
    60_000,
  )
})
