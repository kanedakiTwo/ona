/**
 * PRO-1480 · Cuatro cambios de plato a la vez, against a running API +
 * Postgres. The engine runs the swaps of one model round at once
 * (`runsInParallel`); each `swap_meal` writes only its slot in the row as it
 * is (`menuSlotSet`), so none undoes another: before, each saved the whole
 * week it had read and only the last swap stayed.
 *
 *   API_URL=http://localhost:8765 DATABASE_URL=… pnpm --filter @ona/api exec vitest run src/tests/swapsAtOnce.smoke.ts
 */
import { describe, expect, it } from 'vitest'
import type { DayMenu } from '@ona/shared'
import { API_URL, reachable } from './smokeEnv.js'
import { db } from '../db/connection.js'
import { skills } from '../services/assistant/skills.js'

async function call(method: string, path: string, payload?: unknown, headers: Record<string, string> = {}) {
  const r = await fetch(`${API_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  })
  const text = await r.text()
  return { status: r.status, body: text ? JSON.parse(text) : null }
}

function monday(offsetWeeks: number): string {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + 7 * offsetWeeks)
  return d.toISOString().slice(0, 10)
}

function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

describe.skipIf(!reachable)('cuatro cambios de plato a la vez (PRO-1480)', () => {
  it('four swap_meal at once keep all four dishes', { timeout: 120_000 }, async () => {
    const u = `cuatro_${Date.now()}${Math.random().toString(36).slice(2, 6)}`
    const reg = await call('POST', '/register', { username: u, email: `${u}@test.local`, password: 'e2epass123', ageConfirmed: true })
    expect(reg.status).toBe(201)
    const auth = { Authorization: `Bearer ${reg.body.token}` }
    const userId = reg.body.user.id as string
    expect((await call('POST', `/user/${userId}/onboarding`, { adults: 2, kidsCount: 0, cookingFreq: 'daily', restrictions: [], priority: 'varied' }, auth)).status).toBe(200)

    const weekStart = monday(1)
    const gen = await call('POST', '/menu/generate', { userId, weekStart }, auth)
    expect(gen.status).toBe(201)
    const before = gen.body.days as DayMenu[]
    const dinners = before.map((_, d) => d).filter((d) => before[d]?.dinner?.dishes?.length).slice(0, 4)
    expect(dinners).toHaveLength(4)

    // Each dinner gets a dish of its own, written as a note (no recipe called so).
    const swapMeal = skills.find((s) => s.name === 'swap_meal')!
    const named = (d: number) => `Plato a la vez ${d} ${u}`
    const outs = await Promise.all(dinners.map((d) => swapMeal.handler({ day: addDays(weekStart, d), meal: 'dinner', recipeName: named(d) }, { userId, db, channel: 'whatsapp' })))
    for (const out of outs) expect(out.summary).toMatch(/^Hecho\./)

    const after = (await call('GET', `/menu/${userId}/${weekStart}`, undefined, auth)).body.days as DayMenu[]
    for (const d of dinners) {
      const dish = after[d]?.dinner?.dishes?.[0] as { text?: string; recipeName?: string } | undefined
      expect((dish?.text ?? dish?.recipeName ?? '').toLowerCase(), `cena del día ${d}`).toBe(named(d).toLowerCase())
    }
    // The rest of the week stays as it was.
    const lunchIds = (days: DayMenu[], d: number) => (days[d]?.lunch?.dishes ?? []).map((x) => (x.kind === 'recipe' ? x.recipeId : x.text))
    for (let d = 0; d < before.length; d++) expect(lunchIds(after, d), `comida del día ${d}`).toEqual(lunchIds(before, d))
  })
})
