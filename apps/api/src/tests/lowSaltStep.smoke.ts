/**
 * Smoke (PRO-1591): a catalogue recipe with «Sal · al gusto» that salts in
 * step 3, opened by a household with «poca sal», reads «Sal · muy poca: en
 * esta casa, poca sal» and «En esta casa, poca sal…» before step 3; with a
 * baby «sin sal» too, «Aparta la ración de Leo» goes first, once; a
 * household without a salt restriction sees it as it is saved.
 *
 * Needs Postgres (DATABASE_URL) and a running API, like the CI smoke job;
 * skips otherwise.
 */
import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { API_URL, reachable } from './smokeEnv.js'
import { db } from '../db/connection.js'
import { householdPersons, ingredients, profileFacts, recipeIngredients, recipeSteps, recipes, users } from '../db/schema.js'

const STEPS = [
  'Precalienta el horno a 200 °C.',
  'Corta la coliflor en ramilletes y lamina los champiñones.',
  'Salar los contramuslos por los dos lados y ponlos en la bandeja.',
  'Añade la coliflor y los champiñones, sazona y riega con aceite. Hornea 40 minutos.',
]
const LOW = 'En esta casa, poca sal: echa muy poca o nada, y que cada uno añada en su plato.'
const ASIDE = 'Aparta la ración de Leo antes de echar la sal: la sal, solo para el resto.'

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

async function ingredientId(name: string): Promise<string> {
  const [found] = await db.select({ id: ingredients.id }).from(ingredients).where(eq(ingredients.name, name))
  if (found) return found.id
  const [made] = await db.insert(ingredients).values({ name }).onConflictDoNothing().returning({ id: ingredients.id })
  if (made) return made.id
  const [again] = await db.select({ id: ingredients.id }).from(ingredients).where(eq(ingredients.name, name))
  return again.id
}

const salt = (json: any) => json.ingredients.find((i: any) => i.ingredientName === 'Sal')

describe.skipIf(!reachable)('«poca sal» at home, in a catalogue recipe (PRO-1591)', () => {
  it('the salt line says «muy poca» and the step goes before the first salt; once with Leo; as it is elsewhere', async () => {
    const [r] = await db
      .insert(recipes)
      .values({ name: `Contramuslos de pollo al horno con coliflor y champiñones ${Date.now()}`, servings: 2, meals: ['dinner'], seasons: ['winter'], imageUrl: 'https://example.com/contramuslos.jpg' } as any)
      .returning({ id: recipes.id })
    await db.insert(recipeSteps).values(STEPS.map((text, index) => ({ recipeId: r.id, index, text })) as any)
    await db.insert(recipeIngredients).values([
      { recipeId: r.id, ingredientId: await ingredientId(`Contramuslos de pollo smoke ${Date.now()}`), quantity: 800, unit: 'g', displayOrder: 0 },
      { recipeId: r.id, ingredientId: await ingredientId('Sal'), quantity: 0, unit: 'al_gusto', displayOrder: 1 },
    ] as any)

    const carmen = await register('pocasal_c')
    await db.update(users).set({ restrictions: ['poca sal'] }).where(eq(users.id, carmen.id))
    const low = await call(`/recipes/${r.id}`, carmen.token)
    expect(low.status).toBe(200)
    expect(low.json.steps.map((s: any) => s.text)).toEqual([STEPS[0], STEPS[1], LOW, STEPS[2], STEPS[3]])
    expect(low.json.steps[2].forHousehold).toBe(true)
    expect(salt(low.json).householdAmount).toBe('muy poca: en esta casa, poca sal')
    // With diners: still «muy poca».
    const scaled = await call(`/recipes/${r.id}?servings=4`, carmen.token)
    expect(salt(scaled.json).householdAmount).toBe('muy poca: en esta casa, poca sal')

    const marta = await register('pocasal_b')
    await db.update(users).set({ restrictions: ['poca sal'] }).where(eq(users.id, marta.id))
    const [u] = await db.select({ householdId: users.primaryHouseholdId }).from(users).where(eq(users.id, marta.id))
    const [leo] = await db.insert(householdPersons).values({ householdId: u.householdId!, alias: 'Leo', ageBand: '0-2' }).returning({ id: householdPersons.id })
    await db.insert(profileFacts).values({ householdId: u.householdId!, subjectPersonId: leo.id, type: 'restrictions', value: ['sin sal'], origin: 'user' } as any)
    const withLeo = await call(`/recipes/${r.id}`, marta.token)
    expect(withLeo.json.steps.map((s: any) => s.text)).toEqual([STEPS[0], STEPS[1], ASIDE, LOW, STEPS[2], STEPS[3]])

    const other = await register('pocasal_o')
    const without = await call(`/recipes/${r.id}`, other.token)
    expect(without.json.steps.map((s: any) => s.text)).toEqual(STEPS)
    expect(salt(without.json).householdAmount).toBeUndefined()
    const anonymous = await call(`/recipes/${r.id}`)
    expect(anonymous.json.steps.map((s: any) => s.text)).toEqual(STEPS)

    await db.delete(recipes).where(eq(recipes.id, r.id))
  }, 60_000)

  // PRO-1602 (Carmen y Antonio, 2026-12-31): their «poca sal» typed by hand — with the diabetes,
  // with a reason, or only on Antonio's ficha. The ficha and «Empezar a cocinar» (`?servings=`) read the same.
  it('«diabetes, poca sal», «hipertensión: poca sal» or «poca sal» on an adult\'s ficha: «muy poca» and the step', async () => {
    const [r] = await db
      .insert(recipes)
      .values({ name: `Contramuslos de pollo al horno con coliflor y champiñones ${Date.now()}`, servings: 2, meals: ['dinner'], seasons: ['winter'], imageUrl: 'https://example.com/contramuslos.jpg' } as any)
      .returning({ id: recipes.id })
    await db.insert(recipeSteps).values(STEPS.map((text, index) => ({ recipeId: r.id, index, text })) as any)
    await db.insert(recipeIngredients).values([
      { recipeId: r.id, ingredientId: await ingredientId(`Contramuslos de pollo smoke ${Date.now()}`), quantity: 800, unit: 'g', displayOrder: 0 },
      { recipeId: r.id, ingredientId: await ingredientId('Sal'), quantity: 0, unit: 'al_gusto', displayOrder: 1 },
    ] as any)

    const reads = async (token: string) => {
      for (const path of [`/recipes/${r.id}`, `/recipes/${r.id}?servings=3`]) {
        const got = await call(path, token)
        expect(got.status).toBe(200)
        expect(got.json.steps.map((s: any) => s.text)).toEqual([STEPS[0], STEPS[1], LOW, STEPS[2], STEPS[3]])
        expect(salt(got.json).householdAmount).toBe('muy poca: en esta casa, poca sal')
      }
    }

    for (const typed of ['diabetes, poca sal', 'hipertensión: poca sal']) {
      const carmen = await register('pocasal_t')
      await db.update(users).set({ restrictions: [typed] }).where(eq(users.id, carmen.id))
      await reads(carmen.token)
    }

    const carmen = await register('pocasal_a')
    const [u] = await db.select({ householdId: users.primaryHouseholdId }).from(users).where(eq(users.id, carmen.id))
    const [antonio] = await db.insert(householdPersons).values({ householdId: u.householdId!, alias: 'Antonio', ageBand: 'adulto' }).returning({ id: householdPersons.id })
    await db.insert(profileFacts).values({ householdId: u.householdId!, subjectPersonId: antonio.id, type: 'restrictions', value: ['diabetes', 'poca sal'], origin: 'user' } as any)
    await reads(carmen.token)

    // «salsa de soja» and «salmón» are not salt.
    const other = await register('pocasal_s')
    await db.update(users).set({ restrictions: ['sin salsa de soja', 'salmón'] }).where(eq(users.id, other.id))
    const without = await call(`/recipes/${r.id}`, other.token)
    expect(without.json.steps.map((s: any) => s.text)).toEqual(STEPS)
    expect(salt(without.json).householdAmount).toBeUndefined()

    await db.delete(recipes).where(eq(recipes.id, r.id))
  }, 60_000)
  // PRO-1607 (same household, 2027-01-01): the menu's «Chipirones a la plancha…» salts only at the
  // end («Añadir la sal justo al terminar») and «Contramuslos de pollo guisados» in step 1 («Salpimentar»).
  it('the chipirones (salt in the last but one step) and the contramuslos guisados («Salpimentar», step 1)', async () => {
    const CHIPIRONES = [
      'Secar los chipirones a fondo con papel de cocina. Si quedan mojados, no se tuestan.',
      'Pelar el ajo y picarlo lo más menudo posible.',
      'Juntar en un cuenco el ajo, el perejil fresco picado, el zumo de limón y la mitad del aceite de oliva virgen extra. Remover y reservar este aliño.',
      'Calentar una plancha o una sartén amplia a fuego vivo con el aceite de oliva virgen extra restante.',
      'Colocar los chipirones bien repartidos, sin que se toquen, y dorarlos por la primera cara.',
      'Girarlos y dejarlos un poco más por el otro lado. Añadir la sal justo al terminar.',
      'Pasar los chipirones a una fuente, bañarlos con el aliño y llevarlos a la mesa enseguida.',
    ]
    const GUISADOS = [
      'Salpimentar los contramuslos. Dorarlos en aceite a fuego fuerte por ambos lados. Reservar.',
      'En misma cazuela sofreír cebolla, ajo y zanahoria a fuego medio.',
      'Añadir tomate y cocinar 5 minutos.',
      'Verter el vino y dejar evaporar 2 min. Añadir caldo, laurel, tomillo.',
      'Devolver el pollo a la cazuela, tapar y cocer 30 minutos a fuego suave.',
    ]
    const make = async (name: string, texts: string[], main: string) => {
      const [r] = await db
        .insert(recipes)
        .values({ name: `${name} ${Date.now()}`, servings: 4, meals: ['lunch', 'dinner'], seasons: ['winter'], imageUrl: 'https://example.com/receta.jpg' } as any)
        .returning({ id: recipes.id })
      await db.insert(recipeSteps).values(texts.map((text, index) => ({ recipeId: r.id, index, text })) as any)
      await db.insert(recipeIngredients).values([
        { recipeId: r.id, ingredientId: await ingredientId(`${main} smoke ${Date.now()}`), quantity: 300, unit: 'g', displayOrder: 0 },
        { recipeId: r.id, ingredientId: await ingredientId('Sal'), quantity: 0, unit: 'al_gusto', displayOrder: 1 },
      ] as any)
      return r.id
    }
    const chipirones = await make('Chipirones a la plancha con ajo, perejil y limón', CHIPIRONES, 'Chipirones')
    const guisados = await make('Contramuslos de pollo guisados', GUISADOS, 'Contramuslos de pollo')

    const carmen = await register('pocasal_m')
    await db.update(users).set({ restrictions: ['diabetes', 'poca sal'] }).where(eq(users.id, carmen.id))
    // The ficha and «Empezar a cocinar» (`?servings=`, as the menu opens them).
    for (const q of ['', '?servings=2']) {
      const c = await call(`/recipes/${chipirones}${q}`, carmen.token)
      expect(c.status).toBe(200)
      expect(c.json.steps.map((s: any) => s.text)).toEqual([...CHIPIRONES.slice(0, 5), LOW, CHIPIRONES[5], CHIPIRONES[6]])
      expect(c.json.steps[5].forHousehold).toBe(true)
      expect(salt(c.json).householdAmount).toBe('muy poca: en esta casa, poca sal')

      const g = await call(`/recipes/${guisados}${q}`, carmen.token)
      expect(g.status).toBe(200)
      expect(g.json.steps.map((s: any) => s.text)).toEqual([LOW, ...GUISADOS])
      expect(g.json.steps[0].forHousehold).toBe(true)
      expect(salt(g.json).householdAmount).toBe('muy poca: en esta casa, poca sal')
    }

    // Without little salt at home, as they are saved.
    const other = await register('pocasal_n')
    const plain = await call(`/recipes/${chipirones}`, other.token)
    expect(plain.json.steps.map((s: any) => s.text)).toEqual(CHIPIRONES)
    expect(salt(plain.json).householdAmount).toBeUndefined()

    await db.delete(recipes).where(eq(recipes.id, chipirones))
    await db.delete(recipes).where(eq(recipes.id, guisados))
  }, 60_000)
})
