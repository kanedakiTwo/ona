/**
 * Smoke (real API + Postgres) for PRO-1031 · Mover platos entre días:
 * `GET /menu/:id/move-slot/check` answers the week's warnings without moving,
 * a skipped day doesn't take a dish (409 `MOVE_SLOT_CLOSED`, the day stays
 * skipped) and «Deshacer» (the same move the other way round) leaves the
 * week as it was.
 *
 *   API_URL=… pnpm --filter @ona/api exec vitest run src/tests/menuMoveCheck.smoke.ts
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { API_URL, reachable } from './smokeEnv.js'

const tag = `mv${Date.now()}${Math.random().toString(36).slice(2, 6)}`
let token = ''
let menuId = ''
let was: Days = []

async function call(method: string, path: string, payload?: unknown) {
  const r = await fetch(`${API_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  })
  const text = await r.text()
  return { status: r.status, body: text ? JSON.parse(text) : null }
}

type Days = Array<Record<string, { dishes: Array<{ kind: string; recipeId?: string }> } | undefined>>
const ids = (days: Days, d: number, meal: string) => (days[d]?.[meal]?.dishes ?? []).map((x) => x.recipeId ?? x.kind)

describe.skipIf(!reachable)('moving a meal (PRO-1031)', () => {
  beforeAll(async () => {
    const reg = await call('POST', '/register', { username: tag, email: `${tag}@test.local`, password: 'smokepass123', ageConfirmed: true })
    expect(reg.status, JSON.stringify(reg.body)).toBe(201)
    token = reg.body.token
    const userId = reg.body.user.id
    await call('POST', `/user/${userId}/onboarding`, {
      householdSize: 'solo', cookingFreq: '3_4_times', restrictions: [], favoriteDishes: ['pasta'], priority: 'healthy',
    })
    const monday = new Date()
    monday.setDate(monday.getDate() + 14 - ((monday.getDay() + 6) % 7))
    const gen = await call('POST', '/menu/generate', { userId, weekStart: monday.toISOString().slice(0, 10) })
    expect(gen.status, JSON.stringify(gen.body)).toBeLessThan(300)
    menuId = gen.body.id ?? gen.body.menu?.id
    was = gen.body.days ?? gen.body.menu?.days
  }, 90_000)

  it('check answers the warnings and does not move anything', async () => {
    const before = (await call('GET', `/menu/${menuId}/edits`)).body
    const c = await call('GET', `/menu/${menuId}/move-slot/check?fromDay=0&fromMeal=lunch&toDay=3&toMeal=dinner`)
    expect(c.status, JSON.stringify(c.body)).toBe(200)
    expect(Array.isArray(c.body.warnings)).toBe(true)
    expect(c.body).toHaveProperty('confirm')
    expect(c.body.closed).toBeNull()
    expect((await call('GET', `/menu/${menuId}/edits`)).body).toEqual(before)
    expect((await call('GET', `/menu/${menuId}/move-slot/check?fromDay=9&fromMeal=lunch&toDay=3&toMeal=dinner`)).status).toBe(400)
  })

  it('move and «Deshacer» leave the week as it was', async () => {
    expect(ids(was, 1, 'lunch').length).toBeGreaterThan(0)
    const moved = await call('POST', `/menu/${menuId}/move-slot`, { fromDay: 1, fromMeal: 'lunch', toDay: 3, toMeal: 'dinner' })
    expect(moved.status).toBe(200)
    expect(ids(moved.body.days, 3, 'dinner')).toEqual(ids(was, 1, 'lunch'))
    const undone = await call('POST', `/menu/${menuId}/move-slot`, { fromDay: 3, fromMeal: 'dinner', toDay: 1, toMeal: 'lunch' })
    expect(undone.status).toBe(200)
    expect(ids(undone.body.days, 1, 'lunch')).toEqual(ids(was, 1, 'lunch'))
    expect(ids(undone.body.days, 3, 'dinner')).toEqual(ids(was, 3, 'dinner'))
  })

  it('a skipped day does not take the dish', async () => {
    expect((await call('POST', `/menu/${menuId}/day/6/skip`)).status).toBe(200)
    const c = await call('GET', `/menu/${menuId}/move-slot/check?fromDay=1&fromMeal=lunch&toDay=6&toMeal=lunch`)
    expect(c.body.closed?.reason).toBe('saltado')
    const r = await call('POST', `/menu/${menuId}/move-slot`, { fromDay: 1, fromMeal: 'lunch', toDay: 6, toMeal: 'lunch' })
    expect(r.status).toBe(409)
    expect(r.body.code).toBe('MOVE_SLOT_CLOSED')
  })
})
