/**
 * Smoke (2026-12-09 · «la semana tipo, aplicada»): a week nobody filled is
 * made when it is opened, and the answers to «¿Alguna comida fuera de casa?» /
 * «¿Viene alguien?» change it in place.
 *   - the empty row a visit left says `neverFilled` on GET; `auto` fills it;
 *   - `auto` again (another phone) gives the same week back, not a new one;
 *   - POST /menu/:id/week-plan takes one meal out and sets the diners of a
 *     day; every other dish stays;
 *   - a week emptied on purpose («Vaciar semana») is never filled again.
 * Requires SMOKE_USER_ID + SMOKE_USER_TOKEN (smoke orchestrator provides them).
 */
import { describe, it, expect } from 'vitest'
import { API_URL, TOKEN, USER_ID, authHeaders as auth, reachable } from './smokeEnv.js'

const ready = reachable && !!TOKEN && !!USER_ID

const recipeIds = (days: any[]): string[] =>
  days.flatMap((day: any) => Object.values(day ?? {}).flatMap((slot: any) => (slot?.dishes ?? []).map((d: any) => d.recipeId ?? d.text)))

describe('the semana tipo applied on opening a week (smoke)', () => {
  it.skipIf(!ready)('fills a week never filled, adjusts it in place, and leaves an emptied week alone', async () => {
    // Twenty-three weeks back: a week no other smoke file uses.
    const monday = new Date()
    monday.setDate(monday.getDate() - 161 - ((monday.getDay() + 6) % 7))
    const weekStart = monday.toISOString().slice(0, 10)
    const generate = (body: Record<string, unknown>) =>
      fetch(`${API_URL}/menu/generate`, { method: 'POST', headers: auth(), body: JSON.stringify({ userId: USER_ID, weekStart, ...body }) })
    const read = async () => (await fetch(`${API_URL}/menu/${USER_ID}/${weekStart}`, { headers: auth() })).json()

    // The empty row a visit used to leave.
    expect((await generate({ empty: true })).status).toBe(201)
    expect((await read()).neverFilled).toBe(true)

    // Opening it now fills it.
    const filled = await generate({ auto: true })
    expect(filled.status).toBe(201)
    const menu = await filled.json()
    expect(recipeIds(menu.days).length).toBeGreaterThan(0)
    expect((await read()).neverFilled).toBeUndefined()

    // A second `auto` (another phone, a reload) is the same week.
    const again = await generate({ auto: true })
    expect(again.status).toBe(200)
    expect((await again.json()).id).toBe(menu.id)

    // «El lunes comemos fuera y el martes somos 6», over the week as it is.
    const before = recipeIds(menu.days)
    const lunchOut = recipeIds([{ lunch: menu.days[0].lunch }])
    const adjusted = await fetch(`${API_URL}/menu/${menu.id}/week-plan`, {
      method: 'POST',
      headers: auth(),
      body: JSON.stringify({ weekPlan: { mealsOut: [{ day: 0, meal: 'lunch' }], guests: [{ day: 1, diners: 6 }] } }),
    })
    expect(adjusted.status).toBe(200)
    const after = await adjusted.json()
    expect(after.id).toBe(menu.id)
    expect(after.days[0].lunch).toBeUndefined()
    for (const meal of Object.keys(after.days[1])) expect(after.days[1][meal].servings).toBe(6)
    expect(recipeIds(after.days)).toEqual(before.filter((id, i) => !(i < lunchOut.length && lunchOut.includes(id))))

    // A bad answer is refused.
    const bad = await fetch(`${API_URL}/menu/${menu.id}/week-plan`, { method: 'POST', headers: auth(), body: JSON.stringify({ weekPlan: { guests: [{ day: 9, diners: 6 }] } }) })
    expect(bad.status).toBe(400)

    // «Vaciar semana»: emptied on purpose, so opening it never fills it again.
    expect((await generate({ empty: true, force: true })).status).toBe(201)
    const emptied = await read()
    expect(emptied.neverFilled).toBeUndefined()
    const noFill = await generate({ auto: true })
    expect(noFill.status).toBe(200)
    expect(recipeIds((await noFill.json()).days)).toEqual([])
  }, 90_000)
})
