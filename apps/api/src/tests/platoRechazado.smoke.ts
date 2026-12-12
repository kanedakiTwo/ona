/**
 * PRO-1419 · Un plato que la casa quitó no vuelve al menú, against a running
 * API + Postgres (Familia Ruiz, 2026-12-09: the «Pasta boloñesa vegetal»
 * changed on the 3rd came back the next week). Mimo's `swap_meal` with
 * `notWanted` saves the dish in the ficha (affinity −2, kind `dish`), says
 * where the saved week still has it, and then
 * 12 generations (the app's route and the autopilot's `generateAndSaveMenu`)
 * and 12 «Cambiar» never bring it back.
 *
 *   API_URL=http://localhost:8765 DATABASE_URL=… pnpm --filter @ona/api exec vitest run src/tests/platoRechazado.smoke.ts
 */
import { describe, expect, it } from 'vitest'
import { and, eq } from 'drizzle-orm'
import type { DayMenu } from '@ona/shared'
import { API_URL, reachable } from './smokeEnv.js'
import { db } from '../db/connection.js'
import { profileFacts, users } from '../db/schema.js'
import { skills } from '../services/assistant/skills.js'
import { generateAndSaveMenu } from '../services/menuGenerate.js'

async function call(method: string, path: string, payload?: unknown, headers: Record<string, string> = {}) {
  const r = await fetch(`${API_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  })
  const text = await r.text()
  let body: any = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = text
  }
  return { status: r.status, body }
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

/** Every «día comida» where the recipe is. */
function placesOf(days: DayMenu[], recipeId: string, name: string): string[] {
  const out: string[] = []
  days.forEach((day, d) => {
    for (const [meal, slot] of Object.entries(day ?? {})) {
      if (slot?.dishes?.some((x) => x.kind === 'recipe' && (x.recipeId === recipeId || x.recipeName === name))) out.push(`d${d} ${meal}`)
    }
  })
  return out
}

describe.skipIf(!reachable)('un plato que la casa quitó no vuelve (PRO-1419)', () => {
  it('swap_meal with notWanted saves it in the ficha and no week, autopilot or «Cambiar» brings it back', { timeout: 600_000 }, async () => {
    const u = `rechazo_${Date.now()}${Math.random().toString(36).slice(2, 6)}`
    const reg = await call('POST', '/register', { username: u, email: `${u}@test.local`, password: 'e2epass123', ageConfirmed: true })
    expect(reg.status).toBe(201)
    const auth = { Authorization: `Bearer ${reg.body.token}` }
    const userId = reg.body.user.id as string
    expect((await call('POST', `/user/${userId}/onboarding`, { adults: 2, kidsCount: 0, cookingFreq: 'daily', restrictions: [], priority: 'varied' }, auth)).status).toBe(200)

    // Next week's menu; the first dinner with a recipe is the dish they don't want.
    const weekStart = monday(1)
    const gen = await call('POST', '/menu/generate', { userId, weekStart }, auth)
    expect(gen.status).toBe(201)
    const days = gen.body.days as DayMenu[]
    const day = days.findIndex((x) => x?.dinner?.dishes?.some((d) => d.kind === 'recipe'))
    expect(day).toBeGreaterThanOrEqual(0)
    const gone = days[day].dinner!.dishes!.find((d) => d.kind === 'recipe') as { recipeId: string; recipeName: string }

    const swapMeal = skills.find((s) => s.name === 'swap_meal')!
    // In its place another dish of the week (the test catalogue is small).
    const other = days.flatMap((x) => Object.values(x ?? {}).flatMap((slot) => slot?.dishes ?? [])).find((d) => d.kind === 'recipe' && d.recipeId !== gone.recipeId) as { recipeName: string }
    expect(other).toBeTruthy()
    const out = await swapMeal.handler({ day: addDays(weekStart, day), meal: 'dinner', recipeName: other.recipeName, notWanted: true }, { userId, db, channel: 'text' })
    expect(out.summary).toMatch(/Apuntado en la ficha del hogar como plato que no quieren/)

    // In the ficha: affinity −2 of kind dish, about the household.
    const [u1] = await db.select({ householdId: users.primaryHouseholdId }).from(users).where(eq(users.id, userId))
    const facts = await db
      .select({ value: profileFacts.value, subjectUserId: profileFacts.subjectUserId })
      .from(profileFacts)
      .where(and(eq(profileFacts.householdId, u1.householdId!), eq(profileFacts.type, 'affinity'), eq(profileFacts.status, 'active')))
    expect(facts).toContainEqual({ value: { kind: 'dish', target: gone.recipeName, score: -2 }, subjectUserId: null })

    const now = await call('GET', `/menu/${userId}/${weekStart}`, undefined, auth)
    // That dinner changed; if the saved week still has it elsewhere, Mimo is told where.
    const left = placesOf(now.body.days, gone.recipeId, gone.recipeName)
    expect(left).not.toContain(`d${day} dinner`)
    if (left.length) expect(out.summary).toMatch(/todavía sale en .*solo he cambiado esta comida/)
    else expect(out.summary).not.toMatch(/todavía sale/)

    // 12 generations over four weeks: the app's route and the autopilot's path.
    for (let i = 0; i < 12; i++) {
      const week = monday(1 + (i % 4))
      const got = i % 2 === 1
        ? (await generateAndSaveMenu({ userId, weekStart: week })).days
        : ((await call('POST', '/menu/generate', { userId, weekStart: week }, auth)).body.days as DayMenu[])
      expect(placesOf(got, gone.recipeId, gone.recipeName), `generación ${i + 1} (${week})`).toEqual([])
    }

    // 12 «Cambiar» on next week's dinners.
    const menu = (await call('GET', `/menu/${userId}/${weekStart}`, undefined, auth)).body
    for (let i = 0; i < 12; i++) {
      const d = i % 7
      const r = await call('PUT', `/menu/${menu.id}/day/${d}/meal/dinner`, {}, auth)
      expect([200, 404], `Cambiar d${d}`).toContain(r.status)
      const after = await call('GET', `/menu/${userId}/${weekStart}`, undefined, auth)
      expect(placesOf(after.body.days, gone.recipeId, gone.recipeName), `Cambiar ${i + 1}: d${d}`).toEqual([])
    }
  })
})
