/**
 * PRO-1400 (Familia Ruiz 2026-12-05): Mimo said «en la lista solo queda lo de
 * la semana que viene, con 31 huevos» and the line on /shopping kept 41 with
 * «Te faltan 31 u · ya tienes 10» on top, a «ya tienes» the household never
 * said. Mimo changes the amount of a line whose product is in the pantry; the
 * list, read as the web reads it, shows that amount alone, and Mimo's reply
 * says that same amount.
 *
 *   API_URL=… SMOKE_USER_TOKEN=… SMOKE_USER_ID=… pnpm --filter @ona/api exec vitest run src/tests/shoppingMimoAmount.smoke.ts
 */
import { describe, it, expect } from 'vitest'
import { API_URL, TOKEN, USER_ID, authHeaders as auth, reachable } from './smokeEnv.js'
import { appSkills } from '../services/assistant/appSkills.js'
import { AppApiError, type AppApi } from '../services/assistant/appApi.js'

const changeAmount = appSkills.find((s) => s.name === 'change_shopping_item_amount')!

/** Mimo's AppApi, over HTTP as the smoke user. */
const api: AppApi = async (method, path, body) => {
  const r = await fetch(`${API_URL}${path}`, { method, headers: auth(), ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  const json = await r.json().catch(() => null)
  if (!r.ok) throw new AppApiError(r.status, String(json?.error ?? r.status))
  return json
}

describe('the list shows the amount Mimo says it leaves (PRO-1400)', () => {
  it.skipIf(!reachable || !TOKEN || !USER_ID)(
    'a line with the product in the pantry, changed by Mimo, reads that amount with no «ya tienes»',
    async () => {
      const d = new Date()
      d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
      await api('POST', '/menu/generate', { userId: USER_ID, weekStart: d.toISOString().slice(0, 10) })
      const list = await api('GET', '/shopping-list')
      // The last one, away from the lines other smokes touch. The smoke user's
      // list is small and other smokes have been at it: any line to buy with
      // an amount that halves will do.
      const line = [...(list?.items ?? [])]
        .reverse()
        .find((i: any) => i.ingredientId && i.kind !== 'manual' && i.kind !== 'staple' && !i.skipped && !i.checked && !i.inStock && i.quantity >= 2)
      expect(line, 'a menu line to change').toBeTruthy()
      // Back to the menu's amount if another smoke left its own.
      if (line.menuQuantity != null) {
        await api('PUT', `/shopping-list/${list.id}/item/${encodeURIComponent(line.id)}/edit`, { quantity: null })
        line.quantity = line.menuQuantity
      }
      const target = Math.floor(line.quantity / 2)
      const step = line.quantity - target
      const unitWord = line.unit === 'u' ? 'unidades' : line.unit
      const lineNow = async () => (await api('GET', '/shopping-list')).items.find((i: any) => i.id === line.id)

      // Some of it at home, as Ruiz's eggs and garlic: the line says «ya tienes».
      const row = await api('POST', '/pantry', { name: line.name, quantity: step, unit: line.unit, ingredientId: line.ingredientId })
      try {
        expect(await lineNow()).toMatchObject({ quantity: line.quantity, haveSource: 'pantry' })

        const r = await changeAmount.handler({ name: line.name, quantity: target, unit: unitWord }, { userId: USER_ID, db: null, api })
        expect(r.summary).toMatch(/^Hecho: /)

        // Read twice: the rebuild of every GET keeps it.
        for (let i = 0; i < 2; i++) {
          const after = await lineNow()
          expect(after).toMatchObject({ quantity: target, checked: false, inStock: false })
          expect(after.haveQuantity ?? null).toBeNull()
          expect(after.pantryHave).toBeUndefined()
        }
      } finally {
        // Leave the smoke user's list and pantry as they were.
        await api('PUT', `/shopping-list/${list.id}/item/${encodeURIComponent(line.id)}/edit`, { quantity: null }).catch(() => {})
        await api('DELETE', `/pantry/${row.id}`).catch(() => {})
      }
    },
    60_000,
  )
})
