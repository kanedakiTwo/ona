/**
 * Smoke (Postgres de verdad) de PRO-1537: Mimo propone y apunta una lubina
 * «sin sal» con `swap_meal` y la receta del catálogo lleva «Sal · al gusto».
 * La receta que queda en el menú no lleva sal (la copia del hogar), la del
 * catálogo no cambia y la respuesta lo dice.
 */
import { describe, expect, it } from 'vitest'
import { and, eq } from 'drizzle-orm'
import { reachable, API_URL } from './smokeEnv.js'
import { db } from '../db/connection.js'
import { ingredients, menus, recipeIngredients, recipes, users } from '../db/schema.js'
import { skills } from '../services/assistant/skills.js'
import { runToolLoop } from '../services/assistant/engine.js'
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
  return { id: body.user.id as string, householdId: me.householdId! }
}

/** The catalogue ingredient with that name (made here if the database lacks it). */
async function ingredient(name: string, per100: { calories: number; protein: number; carbs: number; fat: number }, aisle: string) {
  await db.insert(ingredients).values({ name, ...per100, aisle }).onConflictDoNothing()
  const [row] = await db.select({ id: ingredients.id }).from(ingredients).where(eq(ingredients.name, name))
  return row.id
}

const usage = { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }
/** The model's turn, scripted: it puts the lubina in Thursday's dinner and says it goes without salt. */
function scriptedMimo(recipeName: string, reply: string) {
  const responses: any[] = [
    { content: [{ type: 'tool_use', id: 't1', name: 'swap_meal', input: { dayIndex: 3, nextWeek: true, meal: 'dinner', recipeName } }], usage, stop_reason: 'tool_use' },
    { content: [{ type: 'text', text: reply }], usage, stop_reason: 'end_turn' },
  ]
  return { messages: { create: async () => responses.shift() } }
}

const run = `${Date.now()}${Math.random().toString(36).slice(2, 6)}`

describe.skipIf(!reachable)('Mimo apunta un plato «sin sal»: la receta del menú no lleva sal (PRO-1537)', () => {
  it('la lubina del 25 queda sin sal en la receta que tiene el menú', async () => {
    const carmen = await register(`sw_carmen_${run}`)
    const lubina = await ingredient('Lubina', { calories: 97, protein: 18.4, carbs: 0, fat: 2.5 }, 'pescaderia')
    const sal = await ingredient('Sal', { calories: 0, protein: 0, carbs: 0, fat: 0 }, 'despensa')
    const name = `Lubina al horno smoke ${run}`
    const [rec] = await db.insert(recipes).values({ name, servings: 2, authorId: null, meals: ['dinner'] }).returning({ id: recipes.id })
    await db.insert(recipeIngredients).values([
      { recipeId: rec.id, ingredientId: lubina, quantity: 600, unit: 'g', displayOrder: 0 },
      { recipeId: rec.id, ingredientId: sal, quantity: 1, unit: 'al_gusto', displayOrder: 1 },
    ])
    await recomputeRecipes(db, [rec.id])
    const nextWeek = madridWeekStart(new Date(), 1)
    await db.insert(menus).values({ userId: carmen.id, householdId: carmen.householdId, weekStart: nextWeek, days: Array.from({ length: 7 }, () => ({})) })

    const reply = 'Te he puesto la lubina al horno para la cena del jueves. Sin sal queda muy rica con ajo laminado, perejil y limón.'
    const r = await runToolLoop({
      client: scriptedMimo(name, reply) as any,
      system: 'sys',
      tools: [],
      messages: [{ role: 'user', content: 'ponme algo rico para el jueves, poca sal' }],
      skills,
      ctx: { userId: carmen.id, db } as any,
    })

    expect(r.message.startsWith(reply)).toBe(true)
    expect(r.message).toContain('llevaba sal; se lo he quitado en vuestra versión')
    expect(r.corrections).toContain('said_without_fixed')

    // The recipe the menu has now: the household's copy, with the lubina and without salt.
    const [menu] = await db.select({ days: menus.days }).from(menus).where(and(eq(menus.householdId, carmen.householdId), eq(menus.weekStart, nextWeek)))
    const dish = (menu.days as any[])[3].dinner.dishes[0]
    expect(dish.recipeId).not.toBe(rec.id)
    const left = await db
      .select({ name: ingredients.name })
      .from(recipeIngredients)
      .innerJoin(ingredients, eq(recipeIngredients.ingredientId, ingredients.id))
      .where(eq(recipeIngredients.recipeId, dish.recipeId))
    expect(left.map((l) => l.name)).toEqual(['Lubina'])
    const [copy] = await db.select({ authorId: recipes.authorId }).from(recipes).where(eq(recipes.id, dish.recipeId))
    expect(copy.authorId).toBe(carmen.id)

    // The catalogue's stays as it was.
    expect(await db.select().from(recipeIngredients).where(eq(recipeIngredients.recipeId, rec.id))).toHaveLength(2)
  })
})
