/**
 * PRO-1030 · Reglas del hogar para cada plato, against a running API +
 * Postgres: a household rule in `household_dish_rules` (a catalogue recipe
 * only at dinner, 14 to 21 days between two) and 8 weeks in a row generated
 * as the Thursday autoplan does (`generateAndSaveMenu`, each week with the
 * ones before read from `menus`): the rule always kept. The 5 rules of
 * Miguel, week by week, in `householdDishRules.test.ts`.
 *
 *   API_URL=http://localhost:8765 DATABASE_URL=… pnpm --filter @ona/api exec vitest run src/tests/householdDishRules.smoke.ts
 */
import { describe, expect, it } from 'vitest'
import { detectSeason, isInSeason, type DayMenu, type Season } from '@ona/shared'
import { API_URL, reachable } from './smokeEnv.js'
import { db } from '../db/connection.js'
import { householdDishRules } from '../db/schema.js'
import { generateAndSaveMenu } from '../services/menuGenerate.js'
import { getPrimaryHouseholdId } from '../services/scopeResolver.js'
import { loadMatchableRecipes } from '../services/matchableRecipes.js'
import { loadDishRulesWeek } from '../services/householdDishRulesStore.js'
import { dateOfDay, placementsOf } from '../services/householdDishRules.js'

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

describe.skipIf(!reachable)('reglas del hogar para cada plato (PRO-1030)', () => {
  it('8 weeks in a row keep a household rule: only at dinner, 14 to 21 days between two', { timeout: 600_000 }, async () => {
    const u = `reglas_${Date.now()}${Math.random().toString(36).slice(2, 6)}`
    const reg = await call('POST', '/register', { username: u, email: `${u}@test.local`, password: 'e2epass123', ageConfirmed: true })
    expect(reg.status).toBe(201)
    const auth = { Authorization: `Bearer ${reg.body.token}` }
    const userId = reg.body.user.id as string
    expect((await call('POST', `/user/${userId}/onboarding`, { adults: 2, kidsCount: 0, cookingFreq: 'daily', restrictions: [], priority: 'varied' }, auth)).status).toBe(200)
    const householdId = await getPrimaryHouseholdId(userId, db)
    expect(householdId).toBeTruthy()

    // A main dish of the catalogue the generator serves (no audit mark), for lunch or dinner, in season.
    const recipes: any[] = await loadMatchableRecipes(userId, db)
    const season: Season = detectSeason()
    const dish = recipes.find((r) => !r.catalogAuditIssues?.length && (r.course == null || r.course === 'main') && (r.meals ?? []).includes('lunch') && (r.meals ?? []).includes('dinner') && isInSeason(r.seasons ?? [], season))
    expect(dish?.id).toBeTruthy()

    await db.insert(householdDishRules).values({ householdId: householdId!, recipeId: dish.id, dish: dish.name, meals: ['dinner'], minDays: 14, maxDays: 21, createdBy: userId })
    const loaded = await loadDishRulesWeek(householdId, userId, monday(1), db)
    expect(loaded?.rules.map((r) => r.recipeId)).toEqual([dish.id])

    const dates: string[] = []
    for (let w = 1; w <= 8; w++) {
      const weekStart = monday(w)
      const out = await generateAndSaveMenu({ userId, weekStart })
      for (const p of placementsOf(out.days as DayMenu[]).filter((x) => x.recipeId === dish.id)) {
        expect(p.meal, `${weekStart}: «${dish.name}» solo de cena`).toBe('dinner')
        dates.push(dateOfDay(weekStart, p.dayIndex))
      }
    }
    expect(dates.length, `«${dish.name}» en 8 semanas`).toBeGreaterThanOrEqual(3)
    expect(Math.round((Date.parse(dates[0]) - Date.parse(monday(1))) / 86_400_000)).toBeLessThanOrEqual(6)
    for (let i = 1; i < dates.length; i++) {
      const gap = Math.round((Date.parse(dates[i]) - Date.parse(dates[i - 1])) / 86_400_000)
      expect(gap, `${dates[i - 1]} → ${dates[i]}`).toBeGreaterThanOrEqual(14)
      expect(gap, `${dates[i - 1]} → ${dates[i]}`).toBeLessThanOrEqual(21)
    }
  })
})
