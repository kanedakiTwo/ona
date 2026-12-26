/**
 * Smoke (Postgres de verdad) de PRO-1464: «quita la sal y la patata de la
 * lubina» deja los pasos sin ellas en el mismo turno, y `edit_recipe` reescribe
 * los pasos de una receta del hogar (las del catálogo, no).
 */
import { describe, expect, it } from 'vitest'
import { asc, eq } from 'drizzle-orm'
import { reachable, API_URL } from './smokeEnv.js'
import { db } from '../db/connection.js'
import { ingredients, recipeIngredients, recipeSteps, recipes } from '../db/schema.js'
import { skills } from '../services/assistant/skills.js'

async function register(username: string) {
  const r = await fetch(`${API_URL}/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, email: `${username}@test.local`, password: 'smokepass123', ageConfirmed: true }),
  })
  expect(r.status).toBe(201)
  return ((await r.json()) as any).user.id as string
}

/** The catalogue ingredient with that name (made here if the database lacks it). */
async function ingredient(name: string, aisle: string) {
  await db.insert(ingredients).values({ name, calories: 50, protein: 1, carbs: 1, fat: 1, aisle }).onConflictDoNothing()
  const [row] = await db.select({ id: ingredients.id }).from(ingredients).where(eq(ingredients.name, name))
  return row.id
}

const stepsOf = async (recipeId: string) =>
  db.select().from(recipeSteps).where(eq(recipeSteps.recipeId, recipeId)).orderBy(asc(recipeSteps.index))

const run = `${Date.now()}${Math.random().toString(36).slice(2, 6)}`

describe.skipIf(!reachable)('Mimo reescribe los pasos de una receta (PRO-1464)', () => {
  it('quitar la sal y la patata de la lubina: ningún paso las nombra', async () => {
    const carmen = await register(`srw_carmen_${run}`)
    const lubinaId = await ingredient('Lubina', 'pescaderia')
    const patataId = await ingredient('Patata', 'produce')
    const salId = await ingredient('Sal', 'despensa')
    const name = `Lubina al horno smoke ${run}`
    const [rec] = await db.insert(recipes).values({ name, servings: 2, authorId: carmen, meals: ['dinner'] }).returning({ id: recipes.id })
    const lines = await db
      .insert(recipeIngredients)
      .values([
        { recipeId: rec.id, ingredientId: lubinaId, quantity: 600, unit: 'g', displayOrder: 0 },
        { recipeId: rec.id, ingredientId: patataId, quantity: 400, unit: 'g', displayOrder: 1 },
        { recipeId: rec.id, ingredientId: salId, quantity: 5, unit: 'g', displayOrder: 2 },
      ])
      .returning({ id: recipeIngredients.id })
    await db.insert(recipeSteps).values([
      { recipeId: rec.id, index: 1, text: 'Precalentar el horno a 200 ºC.' },
      { recipeId: rec.id, index: 2, text: 'Pelar la patata y laminarla.', ingredientRefs: [lines[1].id] },
      { recipeId: rec.id, index: 3, text: 'Salpimentar la lubina.', ingredientRefs: [lines[0].id, lines[2].id] },
      { recipeId: rec.id, index: 4, text: 'Hornear 15 minutos.', durationMin: 15 },
    ])

    const tool = skills.find((s) => s.name === 'change_recipe_ingredients')!
    const r = await tool.handler(
      { recipeName: name, changes: [{ ingredient: 'sal', remove: true }, { ingredient: 'patata', remove: true }] },
      { userId: carmen, db } as any,
    )
    expect(r.summary).toMatch(/^Hecho/)
    expect(r.summary).toContain('Pasos reescritos')

    const steps = await stepsOf(rec.id)
    for (const s of steps) {
      expect(s.text).not.toMatch(/patata/i)
      expect(s.text).not.toMatch(/\bsal\b|salpiment|\bsalar\b/i)
    }
    expect(steps.map((s) => s.text)).toEqual(['Precalentar el horno a 200 ºC.', 'Sazonar con pimienta la lubina.', 'Hornear 15 minutos.'])
    expect(steps.map((s) => s.index)).toEqual([1, 2, 3])
    expect(steps[1].ingredientRefs).toEqual([lines[0].id])
    expect(steps[2].durationMin).toBe(15)
  })

  it('edit_recipe reescribe los pasos de una receta del hogar; las del catálogo no', async () => {
    const dani = await register(`srw_dani_${run}`)
    const butifarra = await ingredient('Butifarra', 'carniceria')
    const name = `Butifarra a la cerveza smoke ${run}`
    const [rec] = await db.insert(recipes).values({ name, servings: 2, authorId: dani, meals: ['dinner'] }).returning({ id: recipes.id })
    const [line] = await db.insert(recipeIngredients).values({ recipeId: rec.id, ingredientId: butifarra, quantity: 400, unit: 'g', displayOrder: 0 }).returning({ id: recipeIngredients.id })
    await db.insert(recipeSteps).values({ recipeId: rec.id, index: 0, text: 'Dorar la butifarra.' })

    const tool = skills.find((s) => s.name === 'edit_recipe')!
    const r = await tool.handler(
      { recipeId: rec.id, steps: ['1. Dorar la butifarra 5 minutos.', 'Añadir la cerveza sin gluten y el tamari y reducir 10 minutos.'] },
      { userId: dani, db } as any,
    )
    expect(r.summary).toMatch(/^Hecho\. He actualizado pasos \(2\)/)
    const steps = await stepsOf(rec.id)
    expect(steps.map((s) => [s.index, s.text])).toEqual([
      [0, 'Dorar la butifarra 5 minutos.'],
      [1, 'Añadir la cerveza sin gluten y el tamari y reducir 10 minutos.'],
    ])
    expect(steps[0].ingredientRefs).toEqual([line.id])

    const [cat] = await db.insert(recipes).values({ name: `Crema catálogo smoke ${run}`, servings: 2, authorId: null, meals: ['dinner'] }).returning({ id: recipes.id })
    await db.insert(recipeSteps).values({ recipeId: cat.id, index: 1, text: 'Salar y cocer.' })
    const c = await tool.handler({ recipeId: cat.id, steps: ['Cocer.'] }, { userId: dani, db } as any)
    expect(c.summary).toMatch(/^No he cambiado nada/)
    expect((await stepsOf(cat.id)).map((s) => s.text)).toEqual(['Salar y cocer.'])
  })
})
