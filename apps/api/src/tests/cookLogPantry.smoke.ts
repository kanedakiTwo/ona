/**
 * Smoke (PRO-1550, Familia Ruiz 2026-12-26 → 30): POST /cook-logs takes out
 * of the house what the recipe uses × the rations, and nothing else. 2200 g
 * of tomate triturado and a recipe of 500 g for 5 cooked for 5 leave 1700 g;
 * the huevos Mimo wrote by hand (no catalogue link) come out too; the
 * tomatoes, not in the recipe, stay. «Ya la hemos hecho» on a menu meal for
 * 4 takes the recipe for 4; a leftover meal takes nothing.
 * Requires SMOKE_USER_ID + SMOKE_USER_TOKEN and DATABASE_URL (smoke orchestrator provides them).
 */
import { describe, it, expect } from 'vitest'
import { eq, inArray } from 'drizzle-orm'
import { API_URL, TOKEN, USER_ID, authHeaders as auth, reachable } from './smokeEnv.js'
import { db } from '../db/connection.js'
import { ingredients, menus, recipeIngredients, recipes } from '../db/schema.js'
import { getPrimaryHouseholdId } from '../services/scopeResolver.js'

const ready = reachable && !!TOKEN && !!USER_ID
const tag = `p1550${Date.now().toString(36)}`

describe('cook log takes the recipe out of the pantry (smoke)', () => {
  it.skipIf(!ready)('2200 g − 500 g for 5 = 1700 g; hand rows by name; the rest untouched; menu rations', async () => {
    const [tt, hu, to] = await db
      .insert(ingredients)
      .values([{ name: `Tomate triturado ${tag}` }, { name: `Huevo ${tag}` }, { name: `Tomate ${tag}` }])
      .returning({ id: ingredients.id })
    const [rec] = await db.insert(recipes).values({ name: `Arroz con tomate ${tag}`, servings: 5 }).returning({ id: recipes.id })
    await db.insert(recipeIngredients).values([
      { recipeId: rec.id, ingredientId: tt.id, quantity: 500, unit: 'g' },
      { recipeId: rec.id, ingredientId: hu.id, quantity: 5, unit: 'u' },
    ] as any)

    const add = async (body: Record<string, unknown>) => {
      const r = await fetch(`${API_URL}/pantry`, { method: 'POST', headers: auth(), body: JSON.stringify(body) })
      expect(r.status).toBe(201)
      return (await r.json()).id as string
    }
    const pTt = await add({ name: `Tomate triturado ${tag}`, ingredientId: tt.id, quantity: 2200, unit: 'g' })
    const pHu = await add({ name: `Huevos ${tag}`, quantity: 36, unit: 'u' })
    const pTo = await add({ name: `Tomate ${tag}`, ingredientId: to.id, quantity: 4, unit: 'u' })
    const qty = async () => {
      const rows: any[] = await (await fetch(`${API_URL}/pantry`, { headers: auth() })).json()
      const of = (id: string) => rows.find((r) => r.id === id)?.quantity
      return { tt: of(pTt), hu: of(pHu), to: of(pTo) }
    }
    const cook = async (body: Record<string, unknown>) => {
      const r = await fetch(`${API_URL}/cook-logs`, { method: 'POST', headers: auth(), body: JSON.stringify({ recipeId: rec.id, ...body }) })
      expect(r.status).toBe(201)
      return r.json()
    }

    try {
      const first = await cook({ servings: 5 })
      expect(first.pantry.updatedRowIds.sort()).toEqual([pTt, pHu].sort())
      expect(await qty()).toEqual({ tt: 1700, hu: 31, to: 4 })

      // A menu meal for 4, no servings in the body: the recipe for 4.
      const householdId = await getPrimaryHouseholdId(USER_ID)
      const days: any[] = [{}, {}, {}, {}, {}, {}, {}]
      days[1] = {
        lunch: { servings: 4, dishes: [{ kind: 'recipe', recipeId: rec.id, recipeName: 'Arroz' }] },
        dinner: { servings: 4, dishes: [{ kind: 'recipe', recipeId: rec.id, recipeName: 'Arroz', variant: 'leftover', leftoverOf: { day: 0, meal: 'dinner' } }] },
      }
      const [m] = await db.insert(menus).values({ userId: USER_ID, householdId, weekStart: '2031-01-06', days }).returning({ id: menus.id })
      try {
        await cook({ menuId: m.id, dayIndex: 1, meal: 'lunch' })
        expect(await qty()).toEqual({ tt: 1300, hu: 27, to: 4 })
        await cook({ menuId: m.id, dayIndex: 1, meal: 'dinner' })
        expect(await qty()).toEqual({ tt: 1300, hu: 27, to: 4 })
      } finally {
        await db.delete(menus).where(eq(menus.id, m.id))
      }
    } finally {
      for (const id of [pTt, pHu, pTo]) await fetch(`${API_URL}/pantry/${id}`, { method: 'DELETE', headers: auth() })
      await db.delete(recipes).where(eq(recipes.id, rec.id))
      await db.delete(ingredients).where(inArray(ingredients.id, [tt.id, hu.id, to.id]))
    }
  }, 30_000)
})
