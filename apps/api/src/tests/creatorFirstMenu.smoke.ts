/**
 * PRO-1194 · The generator with a creator's sign-up: whoever comes with her
 * link (`cr-…`) gets her recipes in the first menu when they fit, with her
 * credit; never one that clashes with an allergy of the household; someone
 * without the link gets none forced. And the count in `/admin/usage`.
 * Against a running API + Postgres.
 *
 *   API_URL=http://localhost:8765 DATABASE_URL=… pnpm --filter @ona/api exec vitest run src/tests/creatorFirstMenu.smoke.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { inArray, sql } from 'drizzle-orm'
import type { DayMenu, RecipeDish } from '@ona/shared'
import { API_URL, reachable } from './smokeEnv.js'
import { db } from '../db/connection.js'
import { recipes } from '../db/schema.js'
import { loadMatchableRecipes } from '../services/matchableRecipes.js'
import { compileRestrictions, violatesRestrictions } from '../services/dietaryRestrictions.js'
import { loadCreatorFirstMenu, loadCreatorRecipeReport } from '../services/creatorRecipes.js'

const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
const REF = `cr-smk${tag}`
const CREDIT = 'Inspirada en una receta de Creadora de Prueba'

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

const recipeDishes = (days: DayMenu[]) =>
  days.flatMap((day) => Object.values(day ?? {}).flatMap((slot) => (slot?.dishes ?? []).filter((d): d is RecipeDish => d.kind === 'recipe')))

let n = 0
async function signUp(signupSource: string | null, restrictions: string[]) {
  const u = `crmenu_${tag}${++n}`
  const reg = await call('POST', '/register', {
    username: u, email: `${u}@test.local`, password: 'e2epass123', ageConfirmed: true, ...(signupSource ? { signupSource } : {}),
  })
  expect(reg.status, JSON.stringify(reg.body)).toBe(201)
  const auth = { Authorization: `Bearer ${reg.body.token}` }
  const userId = reg.body.user.id as string
  const onb = await call('POST', `/user/${userId}/onboarding`, { adults: 2, kidsCount: 0, cookingFreq: 'daily', restrictions, priority: 'varied', ...(restrictions.length ? { healthConsent: true } : {}) }, auth)
  expect(onb.status, JSON.stringify(onb.body)).toBe(200)
  return { userId, auth }
}

/** Her recipes: lunch-and-dinner mains of the catalogue, quick, that a gluten allergy allows; plus one with gluten. */
let safeIds: string[] = []
let glutenId = ''
const before = new Map<string, unknown>()

describe.skipIf(!reachable)('las recetas de la creadora en el primer menú (PRO-1194)', () => {
  beforeAll(async () => {
    const probe = await signUp(null, [])
    const pool = await loadMatchableRecipes(probe.userId)
    const noGluten = compileRestrictions(['gluten'])
    const catalogue = pool.filter((r) => r.authorId == null && (r.course == null || r.course === 'main') && (r.catalogAuditIssues?.length ?? 0) === 0)
    const quickMain = (r: (typeof catalogue)[number]) =>
      (r.meals ?? []).includes('lunch') && (r.meals ?? []).includes('dinner') && r.activeTime != null && r.activeTime <= 25 && (r.totalTime ?? 999) <= 60
    safeIds = catalogue.filter((r) => quickMain(r) && !violatesRestrictions(r, noGluten)).slice(0, 3).map((r) => r.id)
    glutenId = catalogue.find((r) => quickMain(r) && violatesRestrictions(r, noGluten))?.id ?? ''
    expect(safeIds.length, 'recetas rápidas sin gluten en el catálogo').toBeGreaterThanOrEqual(3)
    expect(glutenId, 'una receta rápida con gluten en el catálogo').not.toBe('')
    const mine = [...safeIds, glutenId]
    for (const r of await db.select({ id: recipes.id, catalogSource: recipes.catalogSource }).from(recipes).where(inArray(recipes.id, mine))) before.set(r.id, r.catalogSource)
    await db.execute(sql`
      UPDATE recipes SET catalog_source = COALESCE(catalog_source, '{}'::jsonb) || ${JSON.stringify({ creatorRef: REF, credit: CREDIT })}::jsonb
       WHERE id IN (${sql.join(mine.map((id) => sql`${id}::uuid`), sql`, `)})
    `)
  })

  afterAll(async () => {
    for (const [id, source] of before) {
      await db.execute(sql`UPDATE recipes SET catalog_source = ${source == null ? null : JSON.stringify(source)}::jsonb WHERE id = ${id}::uuid`)
    }
  })

  it('a sign-up with her link: her recipes in the first menu, with her credit, and counted in /admin/usage', { timeout: 120_000 }, async () => {
    const { userId, auth } = await signUp(`${REF}-ig`, [])
    const first = await call('POST', '/menu/generate', { userId, weekStart: monday(1), fromDate: monday(1) }, auth)
    expect(first.status, JSON.stringify(first.body)).toBe(201)
    const mine = new Set([...safeIds, glutenId])
    const hers = recipeDishes(first.body.days).filter((d) => mine.has(d.recipeId))
    expect(hers.length, 'sus recetas en el primer menú').toBeGreaterThanOrEqual(2)
    // (No upper bound here: with the smoke's small catalogue the plain draw brings hers too; the cap of 3 is unit-tested.)
    expect(new Set(hers.map((d) => d.recipeId)).size).toBe(hers.length)
    for (const d of hers) expect(d.creator?.credit).toBe(CREDIT)

    // The menu as read again says the same.
    const read = await call('GET', `/menu/${userId}/${monday(1)}`, undefined, auth)
    expect(read.status).toBe(200)
    const again = recipeDishes(read.body.days).filter((d) => mine.has(d.recipeId))
    expect(again.length).toBe(hers.length)
    for (const d of again) expect(d.creator?.credit).toBe(CREDIT)

    // The second week of the sign-up doesn't add more than the three of the first menu.
    expect((await loadCreatorFirstMenu(userId, monday(2), monday(1)))?.want).toBe(Math.max(0, 3 - hers.length))
    // A household with weeks before isn't signing up: nothing.
    expect(await loadCreatorFirstMenu(userId, monday(4), monday(4))).toBeNull()

    const report = await loadCreatorRecipeReport({ from: new Date(Date.now() - 86_400_000), fromDay: monday(0), includeInternal: true })
    expect(report.households).toBeGreaterThanOrEqual(1)
    expect(report.creator.inMenu).toBeGreaterThanOrEqual(hers.length)
    expect(report.catalogue.inMenu).toBeGreaterThan(0)
  })

  it('never one that clashes with an allergy of the household', { timeout: 120_000 }, async () => {
    const { userId, auth } = await signUp(REF, ['gluten'])
    const first = await call('POST', '/menu/generate', { userId, weekStart: monday(1), fromDate: monday(1) }, auth)
    expect(first.status, JSON.stringify(first.body)).toBe(201)
    const ids = recipeDishes(first.body.days).map((d) => d.recipeId)
    expect(ids, 'la receta con gluten no entra').not.toContain(glutenId)
    expect(ids.filter((id) => safeIds.includes(id)).length, 'las suyas que encajan, sí').toBeGreaterThanOrEqual(2)
  })

  it('without her link, none is forced', { timeout: 60_000 }, async () => {
    const { userId } = await signUp(null, [])
    expect(await loadCreatorFirstMenu(userId, monday(1), monday(1))).toBeNull()
  })
})
