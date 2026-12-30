/**
 * Smoke (real API + Postgres), PRO-1347 · el domingo de lote, con la semana
 * tipo de Dani y Sara: «Batch cooking», comida y cena de lunes a viernes, el
 * sábado y el domingo «comida fuera y cena fuera». The generated week (the
 * autoplan's goes through the same generator) cooks Monday and Wednesday in
 * Sunday's lote, Tuesday and Thursday are their leftovers, and Sunday has a
 * batch to cook (the web shows «Día de lote» there, never «Según tu semana:
 * comida fuera y cena fuera»). Another recipe in place of a dish of the lote
 * stays in the lote (Mimo putting their pollo a la cerveza on Monday left it
 * «Empezar a cocinar · 8 raciones»), and «con mis favoritas» batches too.
 *
 *   API_URL=… pnpm --filter @ona/api exec vitest run src/tests/batchWeekDaniSara.smoke.ts
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { addDaysIso, batchCookingOn, weekTypeDayLine, type DayMenu, type RecipeDish, type WeekTypeDays } from '@ona/shared'
import { API_URL, reachable } from './smokeEnv.js'

const tag = `ds${Date.now()}${Math.random().toString(36).slice(2, 6)}`
let token = ''
let userId = ''
let weekStart = ''
let sunday = ''

async function call(method: string, path: string, payload?: unknown) {
  const r = await fetch(`${API_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  })
  const text = await r.text()
  return { status: r.status, body: text ? JSON.parse(text) : null }
}

const week = async (ws = weekStart) => (await call('GET', `/menu/${userId}/${ws}`)).body as { id: string; days: DayMenu[] }
const recipeOf = (days: DayMenu[], day: number, meal: string) => (days[day]?.[meal]?.dishes ?? []).find((d) => d.kind === 'recipe') as RecipeDish | undefined
const generate = async (ws = weekStart, extra: Record<string, unknown> = {}) => {
  const gen = await call('POST', '/menu/generate', { userId, weekStart: ws, ...extra })
  expect(gen.status, JSON.stringify(gen.body)).toBeLessThan(300)
  return week(ws)
}

/** Monday and Wednesday in Sunday's lote, Tuesday and Thursday their leftovers. */
function expectSundayBatch(days: DayMenu[], batchDay = sunday) {
  for (const [first, second] of [[0, 1], [2, 3]]) {
    for (const meal of ['lunch', 'dinner']) {
      const cooked = recipeOf(days, first, meal)
      expect(cooked?.batchDate, `día ${first} ${meal}`).toBe(batchDay)
      const leftover = recipeOf(days, second, meal)
      expect(leftover, `día ${second} ${meal}`).toMatchObject({ variant: 'leftover', recipeId: cooked!.recipeId, leftoverOf: { day: first, meal } })
    }
  }
}

describe.skipIf(!reachable)('PRO-1347 · Dani y Sara: the generated week has Sunday as día de lote', () => {
  beforeAll(async () => {
    const reg = await call('POST', '/register', { username: tag, email: `${tag}@test.local`, password: 'smokepass123', ageConfirmed: true })
    expect(reg.status, JSON.stringify(reg.body)).toBe(201)
    token = reg.body.token
    userId = reg.body.user.id
    expect((await call('POST', `/user/${userId}/onboarding`, { adults: 2, kidsCount: 0, cookingFreq: 'rarely', favoriteDishes: ['pollo al curry'], priority: 'quick', restrictions: [] })).status).toBe(200)
    expect((await call('PUT', '/household/cooking-style', { style: 'batch' })).status).toBe(200)
    // «El fin de semana improvisan»: Saturday and Sunday, lunch and dinner out.
    for (const day of [5, 6]) for (const meal of ['lunch', 'dinner']) {
      const r = await call('PUT', `/households/me/week-type/${day}/${meal}`, { off: true })
      expect(r.status, JSON.stringify(r.body)).toBe(200)
    }
    // Two weeks ahead: its Sunday is never before today.
    const monday = new Date()
    monday.setDate(monday.getDate() + 14 - ((monday.getDay() + 6) % 7))
    weekStart = monday.toISOString().slice(0, 10)
    sunday = addDaysIso(weekStart, -1)
  }, 90_000)

  it('Monday to Thursday from Sunday’s lote; Sunday cooks it ×4 for two days each; the weekend out', async () => {
    const { days } = await generate()
    expectSundayBatch(days)
    for (const day of [5, 6]) expect(Object.keys(days[day] ?? {}).filter((m) => (days[day]?.[m]?.dishes ?? []).length > 0), `día ${day}`).toEqual([])
    const items = batchCookingOn(sunday, [{ weekStart, days }], 2)
    expect(items).toHaveLength(4)
    for (const item of items) expect(item.servings).toBe(4)
    expect(new Set(items.flatMap((i) => i.forDates))).toEqual(new Set([0, 1, 2, 3].map((d) => addDaysIso(weekStart, d))))
    // That Sunday the week type says «comida fuera y cena fuera»: the web hides it on a batch day.
    const wt = (await call('GET', '/households/me/week-type')).body.days as WeekTypeDays
    expect(weekTypeDayLine(wt, weekStart, 6, [])).toBe('comida fuera y cena fuera')
  }, 90_000)

  it('another recipe on Monday (chosen or drawn) stays in the lote', async () => {
    const menu = await week()
    const before = recipeOf(menu.days, 0, 'lunch')!
    const used = new Set(menu.days.flatMap((d) => Object.values(d ?? {}).flatMap((s) => (s?.dishes ?? []).map((x) => (x as RecipeDish).recipeId))))
    const recipes = (await call('GET', '/recipes?perPage=50')).body as Array<{ id: string; meals?: string[] }>
    const other = recipes.find((r) => !used.has(r.id) && r.id !== before.recipeId) ?? recipes.find((r) => r.id !== before.recipeId)!
    // Mimo's swap_meal with a recipe, the web's «Cambiar plato».
    const put = await call('PUT', `/menu/${menu.id}/day/0/meal/lunch`, { recipeId: other.id })
    expect(put.status, JSON.stringify(put.body)).toBe(200)
    expect(recipeOf((await week()).days, 0, 'lunch')).toMatchObject({ recipeId: other.id, batchDate: sunday })
    // «Cambiar este plato» drawn by Mimoia.
    const position = menu.days[2].dinner.dishes.findIndex((d) => d.kind === 'recipe')
    const regen = await call('POST', `/menu/${menu.id}/day/2/meal/dinner/dish/${position}/regenerate`)
    if (regen.status === 409) return // no other recipe fits in the seed's catalogue
    expect(regen.status, JSON.stringify(regen.body)).toBe(200)
    expect(regen.body.dish).toMatchObject({ batchDate: sunday })
    expect(recipeOf((await week()).days, 2, 'dinner')?.batchDate).toBe(sunday)
  }, 90_000)

  it('«con mis favoritas» comes in Sunday’s lote too', async () => {
    const recipes = (await call('GET', '/recipes?perPage=50')).body as Array<{ id: string }>
    for (const r of recipes.slice(0, 12)) await call('POST', `/user/${userId}/recipes/${r.id}/favorite`)
    // The week after (the one before has a meal chosen by hand, now locked).
    const next = addDaysIso(weekStart, 7)
    const { days } = await generate(next, { onlyFavorites: true })
    expectSundayBatch(days, addDaysIso(next, -1))
  }, 90_000)
})
