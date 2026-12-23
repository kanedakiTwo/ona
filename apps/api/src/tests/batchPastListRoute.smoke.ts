/**
 * Smoke (real API + Postgres), PRO-1371 · lo cocinado en el lote no vuelve a
 * la lista: `GET /shopping-list` doesn't buy a dish whose batch day is before
 * today (it was bought and cooked then); a batch of today still buys it.
 * (The rule: batchPastList.test.ts.)
 *
 *   API_URL=… pnpm --filter @ona/api exec vitest run src/tests/batchPastListRoute.smoke.ts
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { addDaysIso, weekdayOfIso } from '@ona/shared'
import { API_URL, reachable } from './smokeEnv.js'

const tag = `bpl${Date.now()}${Math.random().toString(36).slice(2, 6)}`
let token = ''
let menuId = ''
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date())
// The meal, two days from today: nothing of it is past; its batch can be yesterday (3 days before) or today.
const mealDate = addDaysIso(today, 2)
const weekStart = addDaysIso(mealDate, -weekdayOfIso(mealDate))
const day = weekdayOfIso(mealDate)

async function call(method: string, path: string, payload?: unknown) {
  const r = await fetch(`${API_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  })
  const text = await r.text()
  return { status: r.status, body: text ? JSON.parse(text) : null }
}

const listOfThatDay = async () => {
  const r = await call('GET', `/shopping-list?from=${mealDate}&to=${mealDate}`)
  expect(r.status, JSON.stringify(r.body)).toBe(200)
  return (r.body.items ?? []) as Array<{ name: string }>
}
const setBatch = async (batchDate: string | null) => {
  const r = await call('PATCH', `/menu/${menuId}/day/${day}/meal/lunch/dish/0`, { batchDate })
  expect(r.status, JSON.stringify(r.body)).toBe(200)
}

describe.skipIf(!reachable)('PRO-1371 · a batch already cooked is not bought again', () => {
  beforeAll(async () => {
    const reg = await call('POST', '/register', { username: tag, email: `${tag}@test.local`, password: 'smokepass123', ageConfirmed: true })
    expect(reg.status, JSON.stringify(reg.body)).toBe(201)
    token = reg.body.token
    const userId = reg.body.user.id
    await call('POST', `/user/${userId}/onboarding`, {
      householdSize: 'solo', cookingFreq: '3_4_times', restrictions: [], favoriteDishes: ['pasta'], priority: 'healthy',
    })
    const customTemplate = Array.from({ length: 7 }, () => ({ lunch: true, dinner: true }))
    const gen = await call('POST', '/menu/generate', { userId, weekStart, customTemplate })
    expect(gen.status, JSON.stringify(gen.body)).toBeLessThan(300)
    menuId = gen.body.id ?? gen.body.menu?.id
    // Only that day's lunch, one recipe.
    await call('DELETE', `/menu/${menuId}/day/${day}/meal/dinner`)
    const recipes = (await call('GET', '/recipes?perPage=5')).body as Array<{ id: string }>
    await call('DELETE', `/menu/${menuId}/day/${day}/meal/lunch`)
    expect((await call('POST', `/menu/${menuId}/day/${day}/meal/lunch`, { recipeId: recipes[0].id })).status).toBeLessThan(300)
  }, 90_000)

  it('cooked its own day, or in a batch of today: bought; in a batch of yesterday: not', async () => {
    const own = await listOfThatDay()
    expect(own.length).toBeGreaterThan(0)
    await setBatch(today)
    expect((await listOfThatDay()).map((i) => i.name)).toEqual(own.map((i) => i.name))
    await setBatch(addDaysIso(today, -1))
    expect(await listOfThatDay()).toEqual([])
    await setBatch(null)
    expect((await listOfThatDay()).length).toBe(own.length)
  })
})
