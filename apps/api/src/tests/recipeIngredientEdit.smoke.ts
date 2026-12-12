/**
 * Smoke (Postgres de verdad) de PRO-1415: «añade 300 g de pechuga al curry»
 * cambia los ingredientes de la copia del hogar (no una nota), el menú pasa a
 * usar esa copia, la proteína por ración sube y la lista pide la pechuga.
 */
import { describe, expect, it } from 'vitest'
import { and, eq, inArray } from 'drizzle-orm'
import { reachable, API_URL } from './smokeEnv.js'
import { db } from '../db/connection.js'
import { ingredients, menus, recipeIngredients, recipes, users } from '../db/schema.js'
import { skills } from '../services/assistant/skills.js'
import { recomputeRecipes } from '../services/nutrition/recomputeRecipes.js'
import { madridWeekStart } from '../services/madridTime.js'

async function register(username: string) {
  const r = await fetch(`${API_URL}/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, email: `${username}@test.local`, password: 'smokepass123', ageConfirmed: true }),
  })
  expect(r.status).toBe(201)
  const body = (await r.json()) as any
  const [me] = await db.select({ householdId: users.primaryHouseholdId }).from(users).where(eq(users.id, body.user.id))
  return { id: body.user.id as string, token: body.token as string, householdId: me.householdId! }
}

/** The catalogue ingredient with that name (made here if the database lacks it). */
async function ingredient(name: string, per100: { calories: number; protein: number; carbs: number; fat: number }, aisle: string) {
  await db.insert(ingredients).values({ name, ...per100, aisle }).onConflictDoNothing()
  const [row] = await db.select({ id: ingredients.id }).from(ingredients).where(eq(ingredients.name, name))
  return row.id
}

const run = `${Date.now()}${Math.random().toString(36).slice(2, 6)}`
const dinner = (recipeId: string, recipeName: string) => ({ dinner: { dishes: [{ kind: 'recipe', recipeId, recipeName }] } })

describe.skipIf(!reachable)('Mimo cambia los ingredientes de una receta del menú (PRO-1415)', () => {
  it('«añade 300 g de pechuga al curry»: copia del hogar, menú, nutrición y lista', async () => {
    const dani = await register(`rie_dani_${run}`)
    const setas = await ingredient('Champiñón', { calories: 22, protein: 3.1, carbs: 3.3, fat: 0.3 }, 'produce')
    await ingredient('Pechuga de pollo', { calories: 120, protein: 22.5, carbs: 0, fat: 2.6 }, 'proteinas')
    const name = `Curry de setas smoke ${run}`
    const [curry] = await db.insert(recipes).values({ name, servings: 2, authorId: null, meals: ['dinner'] }).returning({ id: recipes.id })
    await db.insert(recipeIngredients).values({ recipeId: curry.id, ingredientId: setas, quantity: 400, unit: 'g', displayOrder: 0 })
    await recomputeRecipes(db, [curry.id])

    const thisWeek = madridWeekStart(new Date())
    const nextWeek = madridWeekStart(new Date(), 1)
    const week = (day: number) => Array.from({ length: 7 }, (_, i) => (i === day ? dinner(curry.id, name) : {}))
    await db.insert(menus).values([
      { userId: dani.id, householdId: dani.householdId, weekStart: thisWeek, days: week(6) },
      { userId: dani.id, householdId: dani.householdId, weekStart: nextWeek, days: week(2) },
    ])

    const tool = skills.find((s) => s.name === 'change_recipe_ingredients')!
    const r = await tool.handler(
      { recipeName: 'curry de setas', changes: [{ ingredient: 'pechuga de pollo', quantity: 300, unit: 'g' }] },
      { userId: dani.id, db } as any,
    )
    expect(r.summary).toMatch(/^Hecho/)
    expect(r.summary).toContain('El menú ya usa esta versión')
    const copyId = (r.data as any).recipeId as string
    expect(copyId).not.toBe(curry.id)

    // The copy is the household's, with the chicken in its ingredients; the catalogue's stays as it was.
    const [copy] = await db.select().from(recipes).where(eq(recipes.id, copyId))
    expect(copy.authorId).toBe(dani.id)
    expect(copy.copiedFromRecipeId).toBe(curry.id)
    expect(await db.select().from(recipeIngredients).where(eq(recipeIngredients.recipeId, copyId))).toHaveLength(2)
    expect(await db.select().from(recipeIngredients).where(eq(recipeIngredients.recipeId, curry.id))).toHaveLength(1)

    // Protein per serving goes up: 300 g of chicken for 2 servings is about 34 g more.
    const protein = (copy.nutritionPerServing as any).proteinG as number
    const [orig] = await db.select({ n: recipes.nutritionPerServing }).from(recipes).where(eq(recipes.id, curry.id))
    expect(protein).toBeGreaterThan((orig.n as any).proteinG + 30)

    // Both menus now use the copy.
    const rows = await db.select({ days: menus.days }).from(menus).where(and(eq(menus.householdId, dani.householdId), inArray(menus.weekStart, [thisWeek, nextWeek])))
    for (const m of rows) {
      const ids = JSON.stringify(m.days)
      expect(ids).toContain(copyId)
      expect(ids).not.toContain(curry.id)
    }

    // The list asks for the chicken.
    const list = await fetch(`${API_URL}/shopping-list`, { headers: { Authorization: `Bearer ${dani.token}` } })
    expect(list.status).toBe(200)
    const items = ((await list.json()) as any).items as Array<{ name: string; quantity: number; unit: string }>
    const pechuga = items.find((i) => /pechuga/i.test(i.name))
    expect(pechuga).toBeTruthy()

    // Again («que sean 400 g»): the same copy, no other one.
    const again = await tool.handler(
      { recipeName: 'curry de setas', changes: [{ ingredient: 'pechuga', quantity: 400 }] },
      { userId: dani.id, db } as any,
    )
    expect((again.data as any).recipeId).toBe(copyId)
    expect(again.summary).toContain('400 g (antes 300 g)')
    expect(await db.select({ id: recipes.id }).from(recipes).where(eq(recipes.copiedFromRecipeId, curry.id))).toHaveLength(1)
  })

  it('«para 1, con 2 huevos»: cambia las raciones y escala lo demás en su receta', async () => {
    const laura = await register(`rie_laura_${run}`)
    const huevo = await ingredient('Huevo', { calories: 143, protein: 12.6, carbs: 0.7, fat: 9.5 }, 'lacteos')
    const alcachofa = await ingredient('Alcachofa', { calories: 47, protein: 3.3, carbs: 10.5, fat: 0.2 }, 'produce')
    const aceite = await ingredient('Aceite de oliva virgen extra', { calories: 884, protein: 0, carbs: 0, fat: 100 }, 'despensa')
    const name = `Revuelto de alcachofas smoke ${run}`
    const [rev] = await db.insert(recipes).values({ name, servings: 2, authorId: laura.id, meals: ['dinner'] }).returning({ id: recipes.id })
    await db.insert(recipeIngredients).values([
      { recipeId: rev.id, ingredientId: huevo, quantity: 5, unit: 'u', displayOrder: 0 },
      { recipeId: rev.id, ingredientId: alcachofa, quantity: 5, unit: 'u', displayOrder: 1 },
      { recipeId: rev.id, ingredientId: aceite, quantity: 30, unit: 'ml', displayOrder: 2 },
    ])

    const tool = skills.find((s) => s.name === 'change_recipe_ingredients')!
    const r = await tool.handler(
      { recipeName: name, servings: 1, changes: [{ ingredient: 'huevos', quantity: 2, unit: 'u' }, { ingredient: 'alcachofas', quantity: 2 }] },
      { userId: laura.id, db } as any,
    )
    expect(r.summary).toMatch(/^Hecho en los ingredientes de su receta/)
    expect((r.data as any).recipeId).toBe(rev.id)
    const [row] = await db.select({ servings: recipes.servings }).from(recipes).where(eq(recipes.id, rev.id))
    expect(row.servings).toBe(1)
    const lines = await db.select().from(recipeIngredients).where(eq(recipeIngredients.recipeId, rev.id))
    const q = (id: string) => lines.find((l) => l.ingredientId === id)!.quantity
    expect([q(huevo), q(alcachofa), q(aceite)]).toEqual([2, 2, 15])
  })
})
