/**
 * Smoke (Postgres de verdad) de PRO-1343: el hogar elige «la compro» para la
 * salsa de tomate desde la ficha (`PUT /recipes/:id/base-choice`) y Mimo, con
 * get_recipe_details del plato, lee la base con esa elección, sus pasos y
 * qué mirar en la etiqueta; otro hogar la lee como la puso Cocina.
 */
import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { reachable, API_URL } from './smokeEnv.js'
import { db } from '../db/connection.js'
import { ingredients, recipeBases, recipes, recipeSteps, users } from '../db/schema.js'
import { skills } from '../services/assistant/skills.js'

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

const run = `${Date.now()}${Math.random().toString(36).slice(2, 6)}`
const LABEL = 'tomate primero, aceite de oliva, sin azúcar añadido'

describe.skipIf(!reachable)('Mimo lee las bases del plato (PRO-1343)', () => {
  it('get_recipe_details trae la base con la elección del hogar', async () => {
    const ana = await register(`rb_ana_${run}`)
    const otro = await register(`rb_otro_${run}`)
    const [frito] = await db.insert(ingredients).values({ name: `Tomate frito smoke ${run}` }).returning({ id: ingredients.id })
    const [salsa] = await db
      .insert(recipes)
      .values({ name: `Salsa de tomate smoke ${run}`, servings: 13, activeTime: 10, tags: ['base'], baseBought: { ingredientId: frito.id, label: LABEL, unit: 'g' } })
      .returning({ id: recipes.id })
    await db.insert(recipeSteps).values([
      { recipeId: salsa.id, index: 0, text: 'Sofríe el ajo en el aceite.' },
      { recipeId: salsa.id, index: 1, text: 'Añade el tomate y cuece 20 minutos.' },
    ])
    const dishName = `Albóndigas en salsa smoke ${run}`
    const [plato] = await db.insert(recipes).values({ name: dishName, servings: 4 }).returning({ id: recipes.id })
    await db.insert(recipeBases).values({ recipeId: plato.id, baseRecipeId: salsa.id, servingsUsed: 4, startsWith: 'make' })

    const put = await fetch(`${API_URL}/recipes/${salsa.id}/base-choice`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ana.token}` },
      body: JSON.stringify({ choice: 'buy' }),
    })
    expect(put.status).toBe(200)

    const details = skills.find((s) => s.name === 'get_recipe_details')!
    const r = await details.handler({ recipeName: dishName }, { userId: ana.id, db } as any)
    expect(r.summary).toContain('Bases del plato')
    expect(r.summary).toContain(`Salsa de tomate smoke ${run} · 400 g: la compra hecha (lo eligió el hogar).`)
    expect(r.summary).toContain(`Si no la hace: Tomate frito smoke ${run}; en la etiqueta, mirar: ${LABEL}.`)
    expect(r.summary).toContain('1. Sofríe el ajo en el aceite.')
    expect(r.data.bases).toEqual([expect.objectContaining({ id: salsa.id, choice: 'buy', chosen: true })])

    const r2 = await details.handler({ recipeName: dishName }, { userId: otro.id, db } as any)
    expect(r2.summary).toContain(`Salsa de tomate smoke ${run} · 400 g: la hace en casa, +10 min de trabajo (empieza así, lo puso Cocina; el hogar lo puede cambiar).`)

    // Reading the base itself: «Si no la haces», no brand.
    const r3 = await details.handler({ recipeName: `Salsa de tomate smoke ${run}` }, { userId: ana.id, db } as any)
    expect(r3.summary).toContain('Es una base: la usa 1 plato.')
    expect(r3.summary).toMatch(/nunca una marca/)
  })
})
