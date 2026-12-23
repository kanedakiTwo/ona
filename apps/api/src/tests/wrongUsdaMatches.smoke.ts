/**
 * Smoke (Postgres) for PRO-1399: the boot step gives the rows that took
 * another food's values from USDA their reference values (or none), leaves a
 * row Cocina corrected alone, recomputes the recipes that use them, and finds
 * nothing to do the second time.
 *
 *   API_URL=… DATABASE_URL=… pnpm --filter @ona/api exec vitest run src/tests/wrongUsdaMatches.smoke.ts
 */
import { afterAll, describe, expect, it } from 'vitest'
import { eq, inArray } from 'drizzle-orm'
import { reachable } from './smokeEnv.js'
import { db } from '../db/connection.js'
import { ingredients, recipeIngredients, recipes } from '../db/schema.js'
import { applyWrongUsdaMatchFixes, referenceFor } from '../services/nutrition/wrongUsdaMatches.js'

const tag = `pro1399${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
const createdRecipes: string[] = []
const createdIngredients: string[] = []

const DULCE_DE_LECHE = { fdcId: 173461, calories: 315, protein: 6.84, carbs: 55.35, fat: 7.35, fiber: 0, salt: 0.3225 }

// The names are the catalogue's, so they need to be free in this database:
// any existing row with the name is renamed back afterwards.
async function ingredient(name: string, values: typeof DULCE_DE_LECHE): Promise<string> {
  const [row] = await db.insert(ingredients).values({ name, ...values }).returning({ id: ingredients.id })
  createdIngredients.push(row.id)
  return row.id
}

const renamed: Array<{ id: string; name: string }> = []
async function freeName(name: string) {
  const rows = await db.select({ id: ingredients.id, name: ingredients.name }).from(ingredients).where(eq(ingredients.name, name))
  for (const r of rows) {
    renamed.push(r)
    await db.update(ingredients).set({ name: `${r.name} ${tag}` }).where(eq(ingredients.id, r.id))
  }
}

afterAll(async () => {
  if (!reachable) return
  if (createdRecipes.length) await db.delete(recipes).where(inArray(recipes.id, createdRecipes))
  if (createdIngredients.length) await db.delete(ingredients).where(inArray(ingredients.id, createdIngredients))
  for (const r of renamed) await db.update(ingredients).set({ name: r.name }).where(eq(ingredients.id, r.id))
})

describe.skipIf(!reachable)('wrong USDA matches (PRO-1399)', () => {
  it('fixes the breast, clears an unknown name, keeps a corrected row, recomputes the recipe', async () => {
    for (const n of ['pechuga de pollo', `agua de flores ${tag}`, `aceite corregido ${tag}`]) await freeName(n)
    const pechuga = await ingredient('pechuga de pollo', DULCE_DE_LECHE)
    const unknown = await ingredient(`agua de flores ${tag}`, DULCE_DE_LECHE)
    const corrected = await ingredient(`aceite corregido ${tag}`, { ...DULCE_DE_LECHE, calories: 884, protein: 0, carbs: 0, fat: 100 })

    const [r] = await db
      .insert(recipes)
      .values({ name: `Pollo crujiente ${tag}`, servings: 2, meals: ['dinner'], nutritionPerServing: { kcal: 709, proteinG: 15.4, carbsG: 124.5, fatG: 16.5, fiberG: 0, saltG: 0.7 } })
      .returning({ id: recipes.id })
    createdRecipes.push(r.id)
    await db.insert(recipeIngredients).values({ recipeId: r.id, ingredientId: pechuga, quantity: 450, unit: 'g', displayOrder: 0 })

    const out = await applyWrongUsdaMatchFixes(db, () => {})
    expect(out.fixed).toContain('pechuga de pollo')
    expect(out.cleared).toContain(`agua de flores ${tag}`)
    expect(out.recomputed).toBeGreaterThanOrEqual(1)

    const row = async (id: string) => (await db.select().from(ingredients).where(eq(ingredients.id, id)))[0]
    expect((await row(pechuga)).protein).toBeCloseTo(referenceFor('pechuga de pollo')!.proteinG, 1)
    expect((await row(pechuga)).fdcId).toBeNull()
    expect((await row(unknown)).calories).toBe(0)
    expect((await row(corrected)).calories).toBe(884)
    expect((await row(corrected)).fdcId).toBe(173461)

    const [rec] = await db.select().from(recipes).where(eq(recipes.id, r.id))
    expect((rec.nutritionPerServing as { proteinG: number }).proteinG).toBeCloseTo(50.6, 0)
    expect((rec.nutritionPerServing as { carbsG: number }).carbsG).toBe(0)

    const again = await applyWrongUsdaMatchFixes(db, () => {})
    expect(again.fixed).not.toContain('pechuga de pollo')
    expect(again.cleared).not.toContain(`agua de flores ${tag}`)
  })
})
