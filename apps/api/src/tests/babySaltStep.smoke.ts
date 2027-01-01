/**
 * Smoke (PRO-1582): a catalogue recipe that salts in step 1, opened by a
 * household with Leo (aged 0 to 2, «sin sal»), starts with «Aparta la
 * ración de Leo»; for a household without a baby it's as it is saved.
 *
 * Needs Postgres (DATABASE_URL) and a running API, like the CI smoke job;
 * skips otherwise.
 */
import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { API_URL, reachable } from './smokeEnv.js'
import { db } from '../db/connection.js'
import { householdPersons, profileFacts, recipeSteps, recipes, users } from '../db/schema.js'

const STEPS = [
  'Corta el tomate en rodajas, ponle sal, un chorrito de aceite y orégano.',
  'Seca los filetes de lomo con papel de cocina. Ponles sal por los dos lados.',
  'Calienta la plancha a fuego fuerte y hazlos 2 minutos por cada lado.',
]

async function call(path: string, token?: string) {
  const r = await fetch(`${API_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
  return { status: r.status, json: (await r.json().catch(() => null)) as any }
}

async function register(tag: string) {
  const name = `${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
  const r = await fetch(`${API_URL}/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: name, email: `${name}@test.local`, password: 'e2epass123', ageConfirmed: true }),
  })
  const json = (await r.json()) as any
  expect(r.status, JSON.stringify(json)).toBeLessThan(300)
  return { token: json.token as string, id: json.user.id as string }
}

describe.skipIf(!reachable)('the baby\'s ración before the salt, in a catalogue recipe (PRO-1582)', () => {
  it('Leo «sin sal» gets «Aparta la ración de Leo» before step 1; a household without a baby, the steps as they are', async () => {
    const [r] = await db
      .insert(recipes)
      .values({ name: `Filetes de lomo a la plancha con tomate aliñado ${Date.now()}`, servings: 2, meals: ['dinner'], seasons: ['winter'], imageUrl: 'https://example.com/lomo.jpg' } as any)
      .returning({ id: recipes.id })
    await db.insert(recipeSteps).values(STEPS.map((text, index) => ({ recipeId: r.id, index, text })) as any)

    const marta = await register('bebesal_m')
    const [u] = await db.select({ householdId: users.primaryHouseholdId }).from(users).where(eq(users.id, marta.id))
    expect(u.householdId).toBeTruthy()
    const [leo] = await db.insert(householdPersons).values({ householdId: u.householdId!, alias: 'Leo', ageBand: '0-2' }).returning({ id: householdPersons.id })
    await db.insert(profileFacts).values({ householdId: u.householdId!, subjectPersonId: leo.id, type: 'restrictions', value: ['sin sal'], origin: 'user' } as any)

    const withLeo = await call(`/recipes/${r.id}`, marta.token)
    expect(withLeo.status).toBe(200)
    expect(withLeo.json.steps.map((s: any) => s.text)).toEqual([
      'Aparta la ración de Leo antes de echar la sal: la sal, solo para el resto.',
      ...STEPS,
    ])
    expect(withLeo.json.steps[0].forHousehold).toBe(true)
    // PRO-1595: the menu and «Empezar a cocinar» open it for the week's diners (`?servings=`).
    const forThree = await call(`/recipes/${r.id}?servings=3`, marta.token)
    expect(forThree.status).toBe(200)
    expect(forThree.json.steps.map((s: any) => s.text)).toEqual([
      'Aparta la ración de Leo antes de echar la sal: la sal, solo para el resto.',
      ...STEPS,
    ])

    const other = await register('bebesal_o')
    const without = await call(`/recipes/${r.id}`, other.token)
    expect(without.json.steps.map((s: any) => s.text)).toEqual(STEPS)
    const anonymous = await call(`/recipes/${r.id}`)
    expect(anonymous.json.steps.map((s: any) => s.text)).toEqual(STEPS)

    await db.delete(recipes).where(eq(recipes.id, r.id))
  }, 60_000)
  // PRO-1608: the espaguetis con almejas salt the pasta water («…y salarla»), for «el peque» with a list of several things.
  it('«salarla» in step 2 gets «Aparta la ración del peque» before it, in the recipe and in cook mode', async () => {
    const ESPAGUETIS = [
      'Picar cinco dientes del ajo junto con la cebolla, el puerro y el apio.',
      'Llevar a ebullición el agua en una cazuela amplia y salarla.',
      'Echar los espaguetis en el agua hirviendo y cocerlos según el tiempo que marque el paquete.',
    ]
    const [r] = await db
      .insert(recipes)
      .values({ name: `Espaguetis con almejas ${Date.now()}`, servings: 4, meals: ['dinner'], seasons: ['winter'], imageUrl: 'https://example.com/espaguetis.jpg' } as any)
      .returning({ id: recipes.id })
    await db.insert(recipeSteps).values(ESPAGUETIS.map((text, index) => ({ recipeId: r.id, index, text })) as any)

    const marta = await register('bebesal_e')
    const [u] = await db.select({ householdId: users.primaryHouseholdId }).from(users).where(eq(users.id, marta.id))
    const [peque] = await db.insert(householdPersons).values({ householdId: u.householdId!, alias: 'el peque', ageBand: '0-2' }).returning({ id: householdPersons.id })
    await db.insert(profileFacts).values({
      householdId: u.householdId!, subjectPersonId: peque.id, type: 'restrictions', origin: 'user',
      value: ['sin miel', 'sin acelgas', 'sin sal', 'sin azúcar'],
    } as any)

    const aside = 'Aparta la ración del peque antes de echar la sal: la sal, solo para el resto.'
    for (const path of [`/recipes/${r.id}`, `/recipes/${r.id}?servings=2`]) {
      const res = await call(path, marta.token)
      expect(res.status).toBe(200)
      expect(res.json.steps.map((s: any) => s.text)).toEqual([ESPAGUETIS[0], aside, ...ESPAGUETIS.slice(1)])
      expect(res.json.steps[1].forHousehold).toBe(true)
    }

    await db.delete(recipes).where(eq(recipes.id, r.id))
  }, 60_000)
})
