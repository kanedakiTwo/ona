/**
 * Smoke (real Postgres) for «Arreglar» of La mesa de la Yaya (D-1065,
 * specs/mesa-yaya.md), with the model faked:
 *   - what she says comes back as changes on the recipe's real rows;
 *   - what she accepts is saved at once through Cocina's fix (the recipe
 *     changed, the `catalog_recipe.edit` row with her words);
 *   - a change that brings an allergen is held: not saved, the recipe in
 *     «La Yaya pide mirarlas» with what was held, out of her queue;
 *   - a held fix takes a draft out of her queue too;
 *   - what Cocina's check refuses is held, never lost.
 *
 *   DATABASE_URL=… SMOKE_USER_ID=… pnpm --filter @ona/api exec vitest run src/tests/mesaArreglar.smoke.ts
 */
import { randomUUID } from 'node:crypto'
import type Anthropic from '@anthropic-ai/sdk'
import { afterAll, describe, expect, it } from 'vitest'
import { and, asc, eq, inArray, isNull, not, sql } from 'drizzle-orm'
import { MESA_FIX_TAG } from '@ona/shared'
import { reachable, USER_ID } from './smokeEnv.js'
import { db } from '../db/connection.js'
import { adminAuditLog, ingredients, recipeIngredients, recipeSteps, recipes } from '../db/schema.js'
import { loadMesaFixes } from '../services/catalogReview.js'
import { loadMesaQueue } from '../services/mesa.js'
import { loadFixRecipe, proposeMesaFix, saveMesaFix } from '../services/mesaArreglar.js'

const tag = `arreglo${Date.now().toString(36)}`
const created: string[] = []

/** An ingredient that carries an allergen, and that allergen. */
async function allergenIngredient(): Promise<{ id: string; name: string; tag: string }> {
  const [row] = await db
    .select({ id: ingredients.id, name: ingredients.name, tags: ingredients.allergenTags })
    .from(ingredients)
    .where(sql`cardinality(coalesce(${ingredients.allergenTags}, '{}'::text[])) > 0`)
    .orderBy(asc(ingredients.name))
    .limit(1)
  return { id: row.id, name: row.name, tag: row.tags![0] }
}

/** A copy of a published catalogue recipe without that allergen (in no ingredient), with its ingredients and steps. */
async function copyRecipe(name: string, status: 'published' | 'draft', without: string): Promise<string> {
  const [src] = await db
    .select()
    .from(recipes)
    .where(and(
      isNull(recipes.authorId),
      eq(recipes.status, 'published'),
      not(sql`coalesce(${recipes.allergens}, '{}'::text[]) @> ARRAY[${without}]::text[]`),
      sql`not exists (select 1 from recipe_ingredients ri join ingredients i on i.id = ri.ingredient_id where ri.recipe_id = ${recipes.id} and i.allergen_tags @> ARRAY[${without}]::text[])`,
      sql`(select count(*) from recipe_steps s where s.recipe_id = ${recipes.id}) >= 2`,
    ))
    .orderBy(asc(recipes.name))
    .limit(1)
  const { id: srcId, createdAt: _c, updatedAt: _u, ...rest } = src
  const [row] = await db
    .insert(recipes)
    .values({
      ...rest,
      name,
      status,
      internalTags: [],
      importBatch: tag,
      createdAt: new Date(Date.now() - 20 * 365 * 24 * 3600 * 1000 + created.length * 1000),
      catalogSource: status === 'draft' ? { origin: 'cocina', batch: tag, auditIssues: [], allergenDoubt: false } : null,
    })
    .returning({ id: recipes.id })
  created.push(row.id)
  const ings = await db.select().from(recipeIngredients).where(eq(recipeIngredients.recipeId, srcId)).orderBy(asc(recipeIngredients.displayOrder))
  const ids = new Map(ings.map((i) => [i.id, randomUUID()]))
  if (ings.length) await db.insert(recipeIngredients).values(ings.map((i) => ({ ...i, id: ids.get(i.id)!, recipeId: row.id })))
  const steps = await db.select().from(recipeSteps).where(eq(recipeSteps.recipeId, srcId)).orderBy(asc(recipeSteps.index))
  await db.insert(recipeSteps).values(steps.map(({ id: _id, ...s }) => ({ ...s, recipeId: row.id, ingredientRefs: (s.ingredientRefs ?? []).map((r) => ids.get(r) ?? r) })))
  return row.id
}

/** The model, faked: changes the first ingredient, the cooking time and adds the allergen ingredient. */
const fakeModel = (nutName: string) => async () =>
  ({
    content: [{ type: 'text', text: JSON.stringify({ cambios: [{ tipo: 'cantidad', ref: 'i1', cantidad: 333, unidad: 'g' }, { tipo: 'tiempo', campo: 'coccion', minutos: 47 }, { tipo: 'anadir_ingrediente', nombre: nutName, cantidad: 50, unidad: 'g' }], nota: 'La foto la cambia la cocina.' }) }],
    usage: null,
  }) as unknown as Anthropic.Message

afterAll(async () => {
  if (!reachable || !created.length) return
  await db.delete(adminAuditLog).where(inArray(adminAuditLog.targetId, created))
  await db.delete(recipes).where(inArray(recipes.id, created))
})

describe.skipIf(!reachable)('«Arreglar» of the mesa against Postgres', () => {
  it('her words → changes; what she accepts saved at once; the new allergen held for Miguel', async () => {
    const n = await allergenIngredient()
    const id = await copyRecipe(`Receta para arreglar ${tag}`, 'published', n.tag)
    const before = (await loadFixRecipe(id, db))!
    const firstRow = before.input.ingredients[0]

    const proposed = await proposeMesaFix(id, 'menos cantidad, son 47 minutos y lleva otra cosa', db, {
      create: fakeModel(n.name),
      match: async (names) => new Map(names.map((x) => [x, { id: n.id, name: n.name }])),
    })
    if (!proposed.ok) throw new Error('not found')
    expect(proposed.propuesta.cambios.map((c) => c.cambio.tipo)).toEqual(['cantidad', 'tiempo', 'anadir_ingrediente'])
    expect(proposed.propuesta.cambios[0].cambio).toMatchObject({ fila: firstRow.id, cantidad: 333 })
    expect(proposed.propuesta.cambios[1]).toMatchObject({ que: 'Tiempo de cocción', despues: '47 min' })
    expect(proposed.propuesta.nota).toBe('La foto la cambia la cocina.')

    const saved = await saveMesaFix(id, { texto: 'menos cantidad, son 47 minutos y lleva otra cosa', cambios: proposed.propuesta.cambios.map((c) => c.cambio) }, USER_ID, db)
    if (!saved.ok) throw new Error(`save failed: ${saved.code}`)
    expect(saved.arreglo.guardados).toHaveLength(2)
    expect(saved.arreglo.parados).toEqual([`Añadir ${n.name.toLowerCase()} (50 g)`])
    expect(saved.arreglo.recipe?.id).toBe(id)

    const [row] = await db.select().from(recipes).where(eq(recipes.id, id))
    expect(row.cookTime).toBe(47)
    expect(row.internalTags).toContain(MESA_FIX_TAG)
    expect(row.allergens ?? []).not.toContain(n.tag)
    const rows = await db.select().from(recipeIngredients).where(eq(recipeIngredients.recipeId, id))
    expect(rows.find((r) => r.id === firstRow.id)?.quantity).toBe(333)
    expect(rows.some((r) => r.ingredientId === n.id)).toBe(false)

    const audit = await db.select().from(adminAuditLog).where(eq(adminAuditLog.targetId, id))
    const edit = audit.find((a) => a.action === 'catalog_recipe.edit')
    expect((edit?.payload as { reason?: string }).reason).toBe('Arreglo de la mesa: «menos cantidad, son 47 minutos y lleva otra cosa»')
    const review = audit.find((a) => a.action === 'catalog_recipe.review')
    expect(review?.payload).toMatchObject({ by: 'mesa', verdict: 'mirar' })

    const fix = (await loadMesaFixes(db)).find((f) => f.id === id)
    expect(fix?.note).toContain(`Añadir ${n.name.toLowerCase()} (50 g)`)
    // Out of her queue until it is fixed.
    expect(await loadFixRecipe(id, db)).toBeNull()
    expect((await saveMesaFix(id, { texto: 'otra vez', cambios: [{ tipo: 'tiempo', campo: 'cookTime', minutos: 30 }] }, USER_ID, db)).ok).toBe(false)
  })

  it('when Cocina’s check refuses even a time (a step of the recipe names what its ingredients don’t carry), it goes to Miguel, never lost', async () => {
    const n = await allergenIngredient()
    const id = await copyRecipe(`Receta con paso raro ${tag}`, 'published', n.tag)
    await db.update(recipeSteps).set({ text: 'Sirve con unas lonchas de jamón ibérico por encima.' }).where(and(eq(recipeSteps.recipeId, id), eq(recipeSteps.index, 0)))
    const res = await saveMesaFix(id, { texto: 'son 52 minutos', cambios: [{ tipo: 'tiempo', campo: 'cookTime', minutos: 52 }] }, USER_ID, db)
    if (!res.ok) throw new Error(`save failed: ${res.code}`)
    expect(res.arreglo).toMatchObject({ guardados: [], parados: ['Tiempo de cocción: 52 min'], recipe: null })
    const [row] = await db.select().from(recipes).where(eq(recipes.id, id))
    expect(row.cookTime).not.toBe(52)
    expect(row.internalTags).toContain(MESA_FIX_TAG)
  })

  it('a held fix takes a draft out of her queue; a change that no longer fits is stale', async () => {
    const n = await allergenIngredient()
    const id = await copyRecipe(`Borrador para arreglar ${tag}`, 'draft', n.tag)
    const inQueue = async () => (await loadMesaQueue(db, 200, async () => new Map())).recetas.some((r) => r.id === id)
    expect(await inQueue()).toBe(true)

    const stale = await saveMesaFix(id, { texto: 'quita eso', cambios: [{ tipo: 'quitar_ingrediente', fila: randomUUID() }] }, USER_ID, db)
    expect(stale).toEqual({ ok: false, code: 'STALE' })

    const held = await saveMesaFix(id, { texto: 'con otra cosa', cambios: [{ tipo: 'anadir_ingrediente', ingrediente: n.id, nombre: n.name, cantidad: 40, unidad: 'g' }] }, USER_ID, db)
    if (!held.ok) throw new Error(`save failed: ${held.code}`)
    expect(held.arreglo).toMatchObject({ guardados: [], recipe: null })
    expect(held.arreglo.parados).toHaveLength(1)
    expect(await inQueue()).toBe(false)
    expect((await loadMesaFixes(db)).some((f) => f.id === id)).toBe(true)
  })
})
