/**
 * PRO-1116: un aviso nunca impide guardar una receta de hogar.
 *
 *   - La sal que no sale en ningún paso: con el guardado suave de la web
 *     (`?force=1&askDiet=1`) se guarda al primer intento, devuelve su aviso y
 *     la ficha se lo enseña al autor (`reviewNotes`). Sin `force` (Admin, el
 *     importador del catálogo) sigue parando como antes.
 *   - La seguridad (condición de Miguel): un paso con «gambas» que no están en
 *     la lista hace la pregunta (422 con solo esa pregunta); con «Guardar así»
 *     la receta queda con marisco en sus alérgenos y fuera del menú de un
 *     hogar alérgico al marisco, también solo por sus alérgenos guardados.
 *
 * Contra la API de verdad (smokeEnv.ts: se salta en local sin API, falla en
 * CI si no está).
 *
 *   API_URL=… DATABASE_URL=… SMOKE_USER_TOKEN=… SMOKE_USER_ID=… pnpm --filter @ona/api exec vitest run src/tests/recipeSoftSave.smoke.ts
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { inArray, sql } from 'drizzle-orm'
import { API_URL, reachable, TOKEN, USER_ID } from './smokeEnv.js'

const tag = `suave${Date.now().toString(36)}`
const auth = { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` }

describe.skipIf(!reachable || !TOKEN)('un aviso no impide guardar (PRO-1116)', () => {
  const createdRecipes: string[] = []
  const createdIngredients: string[] = []
  let lentejas = ''
  let sal = ''

  beforeAll(async () => {
    const { db } = await import('../db/connection.js')
    const { ingredients } = await import('../db/schema.js')
    const [row] = await db.insert(ingredients).values({ name: `Lentejas ${tag}` }).returning({ id: ingredients.id })
    lentejas = row.id
    createdIngredients.push(row.id)
    const [salRow] = await db.select({ id: ingredients.id }).from(ingredients).where(sql`lower(${ingredients.name}) = 'sal'`).limit(1)
    if (salRow) {
      sal = salRow.id
    } else {
      const [made] = await db.insert(ingredients).values({ name: 'Sal' }).returning({ id: ingredients.id })
      sal = made.id
      createdIngredients.push(made.id)
    }
  })

  afterAll(async () => {
    const { db } = await import('../db/connection.js')
    const { ingredients, recipes } = await import('../db/schema.js')
    if (createdRecipes.length) await db.delete(recipes).where(inArray(recipes.id, createdRecipes))
    if (createdIngredients.length) await db.delete(ingredients).where(inArray(ingredients.id, createdIngredients))
  })

  const recipe = (name: string, steps: string[]) => ({
    name: `__smoke ${name} ${tag}__`,
    servings: 2,
    meals: ['lunch', 'dinner'],
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    ingredients: [
      { ingredientId: lentejas, quantity: 160, unit: 'g' },
      { ingredientId: sal, quantity: 0, unit: 'g' },
    ],
    steps: steps.map((text, index) => ({ index, text })),
  })

  it('la sal sin nombrar en los pasos: se guarda al primer intento y devuelve su aviso', async () => {
    const body = JSON.stringify(recipe('sal sin paso', [`Cuece las lentejas ${tag} 30 minutos.`]))

    // Sin el guardado suave (Admin, importador del catálogo), como siempre: para.
    const strict = await fetch(`${API_URL}/recipes`, { method: 'POST', headers: auth, body })
    expect(strict.status).toBe(422)
    const { errors } = (await strict.json()) as { errors: Array<{ code: string }> }
    expect(errors.map((e) => e.code)).toContain('ORPHAN_INGREDIENT')

    const post = await fetch(`${API_URL}/recipes?force=1&askDiet=1`, { method: 'POST', headers: auth, body })
    expect(post.status).toBe(201)
    const created = (await post.json()) as { id: string; warnings: Array<{ code: string; message: string }> }
    createdRecipes.push(created.id)
    const orphan = created.warnings.find((w) => w.code === 'ORPHAN_INGREDIENT')
    expect(orphan?.message).toMatch(/sal/i)

    // La ficha se lo enseña a su autor.
    const get = await fetch(`${API_URL}/recipes/${created.id}`, { headers: auth })
    const ficha = (await get.json()) as { reviewNotes?: Array<{ code: string; message: string }> }
    expect(ficha.reviewNotes?.map((n) => n.code)).toEqual(['ORPHAN_INGREDIENT'])

    // Al corregirla y guardar otra vez, el aviso se va.
    const fixed = recipe('sal sin paso', [`Cuece las lentejas ${tag} 30 minutos con sal.`])
    const put = await fetch(`${API_URL}/recipes/${created.id}?force=1&askDiet=1`, { method: 'PUT', headers: auth, body: JSON.stringify(fixed) })
    expect(put.status).toBe(200)
    const saved = (await put.json()) as { reviewNotes?: unknown[] }
    expect(saved.reviewNotes).toBeUndefined()
  })

  it('un paso con «gambas» sin listar: pregunta, y «Guardar así» la deja con marisco y fuera del menú de un alérgico', async () => {
    const body = JSON.stringify(recipe('gambas sin listar', [`Cuece las lentejas ${tag} con sal.`, 'Saltea las gambas y añádelas al final.']))

    // Primer intento de la web: solo la pregunta, y nada guardado.
    const ask = await fetch(`${API_URL}/recipes?force=1&askDiet=1`, { method: 'POST', headers: auth, body })
    expect(ask.status).toBe(422)
    const { errors } = (await ask.json()) as { errors: Array<{ code: string; message: string; path: string; term: string }> }
    expect(errors).toEqual([
      {
        code: 'STEP_DIET_INGREDIENT_NOT_LISTED',
        message: 'El paso 2 dice «gambas». ¿Lo añado a los ingredientes?',
        path: 'steps[1].text',
        term: 'gambas',
      },
    ])

    // «Guardar así».
    const post = await fetch(`${API_URL}/recipes?force=1`, { method: 'POST', headers: auth, body })
    expect(post.status).toBe(201)
    const created = (await post.json()) as { id: string; allergens: string[] }
    createdRecipes.push(created.id)
    expect(created.allergens).toContain('marisco')

    const { db } = await import('../db/connection.js')
    const { recipes } = await import('../db/schema.js')
    const [row] = await db.select({ allergens: recipes.allergens }).from(recipes).where(inArray(recipes.id, [created.id]))
    expect(row.allergens).toEqual(expect.arrayContaining(['marisco', 'crustaceos']))

    if (!USER_ID) return
    const { loadMatchableRecipes } = await import('../services/matchableRecipes.js')
    const { compileRestrictions, violatesRestrictions } = await import('../services/dietaryRestrictions.js')
    const mine = (await loadMatchableRecipes(USER_ID, db)).find((r) => r.id === created.id)
    expect(mine).toBeDefined()
    const shellfish = compileRestrictions(['marisco'])
    expect(violatesRestrictions(mine!, shellfish)).toBe(true)
    // Solo por sus alérgenos guardados, sin leer los pasos.
    expect(violatesRestrictions({ ...mine!, stepMentions: [] }, shellfish)).toBe(true)
    // Y no por otra cosa: un hogar sin gluten la puede tener.
    expect(violatesRestrictions(mine!, compileRestrictions(['gluten']))).toBe(false)
  })
})
