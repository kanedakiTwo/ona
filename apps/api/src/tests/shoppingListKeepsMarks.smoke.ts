/**
 * PRO-1409 (Dani y Sara 2026-12-07): after «Hoy», «Mañana» and «Esta
 * semana» the list said «0 comprados · 0 en casa» and its id had changed.
 * Every read deleted the list and inserted it again, so two reads at once
 * could rebuild it from nothing; and a menu's «Regenerar» rebuilt the rows
 * with no marks, which the next read took as the latest.
 *
 * Covers:
 *   - reads of several ranges at once keep the same list (id) and its marks
 *   - POST …/regenerate keeps the marks, and the next read too
 */

import { describe, it, expect, beforeAll } from 'vitest'
import { API_URL, TOKEN, USER_ID, authHeaders as auth, reachable } from './smokeEnv.js'

const iso = (d: Date) => d.toISOString().slice(0, 10)
const shift = (s: string, days: number) => {
  const d = new Date(`${s}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return iso(d)
}
const get = async (range = '') => (await fetch(`${API_URL}/shopping-list${range}`, { headers: auth() })).json()

describe('the shopping list keeps its id and its marks (PRO-1409)', () => {
  const today = iso(new Date())
  const monday = shift(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7))
  let ticked: string[] = []

  beforeAll(async () => {
    if (!reachable || !TOKEN || !USER_ID) return
    for (const weekStart of [monday, shift(monday, 7)]) {
      await fetch(`${API_URL}/menu/generate`, {
        method: 'POST',
        headers: auth(),
        body: JSON.stringify({ userId: USER_ID, weekStart }),
      })
    }
    const list = await get()
    const lines = (list?.items ?? []).filter((i: any) => i.ingredientId && i.kind !== 'manual' && i.kind !== 'staple' && !i.skipped)
    for (const it of lines.slice(0, 3)) {
      if (it.checked) {
        ticked.push(it.id)
        continue
      }
      const r = await fetch(`${API_URL}/shopping-list/${list.id}/item/${encodeURIComponent(it.id)}/check`, { method: 'PUT', headers: auth() })
      if (r.ok) ticked.push(it.id)
    }
  }, 90_000)

  it.skipIf(!reachable || !TOKEN || !USER_ID)(
    '«Hoy», «Mañana», «Esta semana» at once and back: same id, nothing unticked',
    async () => {
      if (ticked.length === 0) return
      const first = await get()
      const sunday = shift(monday, 6)
      const ranges = [
        `?from=${today}&to=${today}`,
        `?from=${shift(today, 1)}&to=${shift(today, 1)}`,
        `?from=${today}&to=${sunday}`,
        '',
        `?from=${today}&to=${today}`,
        '',
      ]
      const lists = await Promise.all(ranges.map((r) => get(r)))
      for (const l of lists) expect(l.id).toBe(first.id)

      const back = await get()
      expect(back.id).toBe(first.id)
      for (const id of ticked) expect(back.items.find((i: any) => i.id === id)?.checked).toBe(true)
    },
    60_000,
  )

  it.skipIf(!reachable || !TOKEN || !USER_ID)(
    'POST …/regenerate keeps what was bought, and so does the next read',
    async () => {
      if (ticked.length === 0) return
      const list = await get()
      const r = await fetch(`${API_URL}/shopping-list/${list.id}/regenerate`, { method: 'POST', headers: auth() })
      if (r.status === 400) return // no menu behind the list
      expect(r.status).toBe(200)
      const regenerated = await r.json()
      for (const id of ticked) {
        const row = regenerated.items.find((i: any) => i.id === id)
        if (row) expect(row.checked).toBe(true)
      }
      const back = await get()
      expect(back.id).toBe(list.id)
      for (const id of ticked) expect(back.items.find((i: any) => i.id === id)?.checked).toBe(true)
    },
    60_000,
  )
})
