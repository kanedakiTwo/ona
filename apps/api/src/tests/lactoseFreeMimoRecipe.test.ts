/**
 * PRO-1574 — lo «sin lactosa» vuelve a salir con lactosa (vuelve PRO-1538;
 * hogares de prueba, el recién llegado, 2026-12-29). Aitana, intolerante a la
 * lactosa, pidió a Mimo unos macarrones gratinados; Mimo los creó con «Queso
 * rallado sin lactosa» y la ficha decía «Gluten · Lactosa». La receta que crea
 * Mimo (`create_recipe`) guardaba los alérgenos con las etiquetas del
 * catálogo tal cual: la fila «Queso rallado sin lactosa» se creó antes de
 * PRO-1538 con `lactosa`. Y un paso con «leche sin lactosa» añadía lactosa.
 *
 * El test pasa por la herramienta de verdad (create_recipe →
 * createRecipeFromParts → persistRecipe) con una base de datos falsa.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

/** The catalogue as production has it: the lactose-free cheese saved with `lactosa` before PRO-1538. */
const CATALOG = [
  { id: 'i-macarrones', name: 'Macarrones', allergenTags: ['gluten'] },
  { id: 'i-queso-sl', name: 'Queso rallado sin lactosa', allergenTags: ['lactosa'] },
  { id: 'i-queso', name: 'Queso rallado', allergenTags: ['lactosa'] },
  { id: 'i-tomate', name: 'Tomate triturado', allergenTags: [] },
  { id: 'i-aceite', name: 'Aceite de oliva virgen extra', allergenTags: [] },
].map((c) => ({ ...c, fdcId: null, density: null, unitWeight: null, edibleFraction: null, calories: 100, protein: 1, carbs: 1, fat: 1, fiber: 0, salt: 0 }))

/** What the recipe row was inserted with. */
const savedRecipes: Array<{ allergens: string[] }> = []

/** A drizzle-like chain: every call returns it; awaiting it gives the catalogue. */
function query(rows: unknown[]): any {
  const node: any = new Proxy(
    {},
    {
      get(_, prop) {
        if (prop === 'then') return (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(rows).then(res, rej)
        return () => node
      },
    },
  )
  return node
}

vi.mock('../db/connection.js', () => ({
  db: {
    select: () => query(CATALOG),
    transaction: async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        insert: () => ({
          values: (v: any) => {
            if (!Array.isArray(v) && 'allergens' in v) savedRecipes.push(v)
            return query([{ id: 'r-new' }])
          },
        }),
      }),
  },
}))
vi.mock('../services/recipeExtractor.js', () => ({
  extractRecipeFromImage: vi.fn(),
  // The catalogue row with the same name (stage 1 of the real matcher).
  matchIngredients: vi.fn(async (ings: Array<{ name: string; quantity: number; unit: string }>) => ({
    matched: ings.map((i) => {
      const row = CATALOG.find((c) => c.name.toLowerCase() === i.name.toLowerCase())!
      return { extractedName: i.name, ingredientId: row.id, ingredientName: row.name, quantity: i.quantity, unit: i.unit, matched: true }
    }),
    warnings: [],
  })),
}))
vi.mock('../services/recipeUrlExtractor.js', () => ({ extractRecipeFromUrl: vi.fn() }))
vi.mock('../services/recipeHouseImage.js', () => ({ scheduleHouseImage: vi.fn() }))
vi.mock('../services/providers/anthropic.js', () => ({ AnthropicProvider: vi.fn() }))
vi.mock('../services/dishTypes.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/dishTypes.js')>()),
  refreshRecipeDishTypes: vi.fn(async () => undefined),
}))

import { skills } from '../services/assistant/skills.js'
import { compileRestrictions, violatesRestrictions } from '../services/dietaryRestrictions.js'
import { unlistedDietMentions } from '../services/stepDietMentions.js'

const createRecipe = skills.find((s) => s.name === 'create_recipe')!

function macarrones(queso: string, steps: string[] = ['Cuece los macarrones.', `Mézclalos con el tomate, cubre con el ${queso.toLowerCase()} y gratina 10 minutos.`]) {
  return {
    name: 'Macarrones gratinados con queso',
    servings: 2,
    prepTime: 10,
    cookTime: 20,
    ingredients: [
      { name: 'Macarrones', quantity: 200, unit: 'g' },
      { name: 'Tomate triturado', quantity: 300, unit: 'g' },
      { name: queso, quantity: 200, unit: 'g' },
      { name: 'Aceite de oliva virgen extra', quantity: 10, unit: 'ml' },
    ],
    steps,
  }
}

async function created(params: ReturnType<typeof macarrones>): Promise<string[]> {
  savedRecipes.length = 0
  const out = await createRecipe.handler(params, { userId: 'u-aitana', db: null } as any)
  expect(out.data).toMatchObject({ recipeId: 'r-new' })
  expect(savedRecipes).toHaveLength(1)
  return savedRecipes[0].allergens
}

describe('PRO-1574 — la receta que crea Mimo (create_recipe) con un lácteo sin lactosa', () => {
  beforeEach(() => {
    savedRecipes.length = 0
  })

  it('con «Queso rallado sin lactosa» no lleva «Lactosa», aunque la fila del catálogo la tenga guardada', async () => {
    const allergens = await created(macarrones('Queso rallado sin lactosa'))
    expect(allergens).not.toContain('lactosa')
    expect(allergens).toEqual(['gluten', 'leche'])
  })

  it('con «Queso rallado» sí lleva «Lactosa»', async () => {
    expect(await created(macarrones('Queso rallado'))).toEqual(['gluten', 'lactosa'])
  })

  it('un paso con «leche sin lactosa» que no está en los ingredientes cuenta leche, no lactosa', async () => {
    const steps = ['Cuece los macarrones.', 'Haz una bechamel con un chorrito de leche sin lactosa.', 'Cubre con el queso rallado sin lactosa y gratina.']
    expect(await created(macarrones('Queso rallado sin lactosa', steps))).toEqual(['gluten', 'leche'])
    // La leche de verdad en un paso sigue contando lactosa.
    const withMilk = ['Cuece los macarrones.', 'Haz una bechamel con un chorrito de leche.', 'Cubre con el queso rallado sin lactosa y gratina.']
    expect(await created(macarrones('Queso rallado sin lactosa', withMilk))).toContain('lactosa')
  })

  it('el menú: la «leche sin lactosa» de un paso vale para «sin lactosa» y no para la alergia a la leche', () => {
    const p = macarrones('Queso rallado sin lactosa', ['Haz una bechamel con leche sin lactosa.'])
    const stepMentions = unlistedDietMentions(p.steps, p.ingredients.map((i) => i.name), p.name)
    expect(stepMentions.map((m) => m.term)).toEqual(['leche sin lactosa'])
    const recipe = { name: p.name, ingredients: [{ ingredientName: 'Macarrones', allergenTags: ['gluten'] }], stepMentions }
    expect(violatesRestrictions(recipe, compileRestrictions(['sin lactosa']))).toBe(false)
    expect(violatesRestrictions(recipe, compileRestrictions(['leche (alergia)']))).toBe(true)
    const withMilk = { ...recipe, stepMentions: [{ term: 'leche', category: 'lacteos' as const }] }
    expect(violatesRestrictions(withMilk, compileRestrictions(['sin lactosa']))).toBe(true)
  })
})
