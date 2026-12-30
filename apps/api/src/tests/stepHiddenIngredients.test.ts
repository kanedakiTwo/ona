/**
 * PRO-1583 — the steps don't ask for anything the ingredients don't have.
 *
 * Dani y Sara (coeliac, 2026-12-30): «Pollo a la cerveza con tamari (sin
 * gluten)», step 5: «Si quieres la salsa fina, tritura la verdura con un poco
 * de caldo antes de espesar», with no stock in the ingredients, so no «caldo
 * sin gluten» notice. Now the ficha (and Mimo) tells a household with an
 * allergy, the reviewer warns whoever writes it and Cocina's audit lists it.
 */
import { describe, expect, it } from 'vitest'
import { compileRestrictions } from '../services/dietaryRestrictions.js'
import { hiddenIngredientNotices, unlistedHiddenIngredients } from '../services/stepHiddenIngredients.js'
import { auditStepMentions, renderStepMentionsReport } from '../services/stepDietMentionsAudit.js'
import { lintRecipe, type CatalogIngredient, type RecipeInput } from '../services/recipeLint.js'
import { seedRecipes } from '../seed/recipes.js'

const POLLO = {
  name: 'Pollo a la cerveza con tamari (sin gluten)',
  ingredients: [
    'Contramuslos de pollo deshuesados y sin piel', 'Cebolla', 'Zanahoria', 'Ajo', 'Laurel', 'Cerveza sin gluten',
    'Tamari sin gluten', 'Maicena', 'Aceite de oliva virgen extra', 'Sal', 'Pimienta negra',
  ],
  steps: [
    'Salpimienta el pollo y dóralo en la cazuela con el aceite. Resérvalo.',
    'En la misma cazuela, pocha la cebolla en juliana y la zanahoria en rodajas 8-10 minutos a fuego medio. Añade el ajo picado y el laurel, 1 minuto.',
    'Vuelve el pollo, echa la cerveza sin gluten y deja 2-3 minutos a fuego fuerte para que se evapore el alcohol.',
    'Añade el tamari, tapa y deja 25-30 minutos a fuego suave, hasta que el pollo esté tierno.',
    'Disuelve la maicena en 3 cucharadas de agua fría, échala a la salsa y remueve 2 minutos hasta que espese. Si quieres la salsa fina, tritura la verdura con un poco de caldo antes de espesar.',
    'Para el lote: reparte en táperes con la salsa en tarritos aparte, deja templar destapados y a la nevera antes de una hora.',
  ],
}

const household = (...restrictions: string[]) => compileRestrictions(restrictions).allergens

describe('the pollo a la cerveza of Dani y Sara', () => {
  const found = unlistedHiddenIngredients(POLLO.steps, POLLO.ingredients, POLLO.name)

  it('finds the stock of step 5, which may carry gluten or celery', () => {
    expect(found.map((m) => [m.step, m.term, m.kind])).toEqual([[4, 'caldo', 'caldo']])
    expect(found[0].allergens).toEqual(expect.arrayContaining(['gluten', 'apio']))
  })

  it('a coeliac household is told to pick it gluten-free', () => {
    expect(hiddenIngredientNotices(found, household('sin gluten'))).toEqual([
      'El paso 5 nombra caldo y no está en los ingredientes: si lo usas, elígelo sin gluten',
    ])
    expect(hiddenIngredientNotices(found, household('celiaco', 'apio'))).toEqual([
      'El paso 5 nombra caldo y no está en los ingredientes: si lo usas, elígelo sin gluten ni apio',
    ])
  })

  it('a household without allergies sees nothing', () => {
    expect(hiddenIngredientNotices(found, household())).toEqual([])
    expect(hiddenIngredientNotices(found, household('vegetariano'))).toEqual([])
  })

  it('the reviewer warns, without blocking the save', () => {
    const catalog: CatalogIngredient[] = POLLO.ingredients.map((name) => ({ id: `cat:${name}`, name, fdcId: 1, density: 1 }))
    const input: RecipeInput = {
      name: POLLO.name,
      servings: 8,
      ingredients: POLLO.ingredients.map((name, i) => ({ id: `row-${i}`, ingredientId: `cat:${name}`, quantity: 100, unit: 'g' as const })),
      steps: POLLO.steps.map((text, index) => ({ index, text, ingredientRefs: index === 0 ? POLLO.ingredients.map((_, i) => `row-${i}`) : [] })),
    }
    const { errors, warnings } = lintRecipe(input, { ingredientCatalog: catalog, force: true })
    expect(errors.filter((e) => e.path === 'steps[4].text')).toEqual([])
    const w = warnings.filter((x) => x.code === 'STEP_HIDDEN_INGREDIENT_NOT_LISTED')
    expect(w.map((x) => x.path)).toEqual(['steps[4].text'])
    expect(w[0].message).toContain('El paso 5 nombra "caldo" pero no está en los ingredientes')
    // Corrected: the stock listed (and gluten-free) and nothing is warned.
    const fixed = unlistedHiddenIngredients(POLLO.steps, [...POLLO.ingredients, 'Caldo de pollo sin gluten'], POLLO.name)
    expect(fixed).toEqual([])
  })
})

describe('what is not a stock, a sauce or a blend to buy', () => {
  it('listed by name or offered in a note', () => {
    expect(unlistedHiddenIngredients(['Añade el caldo y cuece 20 minutos.'], ['caldo de verduras'])).toEqual([])
    expect(unlistedHiddenIngredients(['Añade un poco de caldo.'], [{ name: 'Agua', note: 'o caldo de pollo' }])).toEqual([])
    expect(unlistedHiddenIngredients(['Echa el curry y remueve.'], ['curry en polvo'])).toEqual([])
  })

  it('after «sin»', () => {
    expect(unlistedHiddenIngredients(['Cuécelo en agua, sin caldo, para que no quede salado.'], ['arroz'])).toEqual([])
  })

  it('the pot\'s own broth in a recipe cooked in water', () => {
    const steps = ['Cubre las lentejas con agua y cuece 40 minutos.', 'Cuando el caldo espese, apaga el fuego.']
    expect(unlistedHiddenIngredients(steps, ['lentejas'])).toEqual([])
    expect(unlistedHiddenIngredients(['Rehoga la cebolla.', 'Liga con el caldo que suelta la carne.'], ['cebolla', 'ternera'])).toEqual([])
    expect(unlistedHiddenIngredients(['Sirve los garbanzos, las carnes y el caldo.'], ['garbanzos', 'morcillo'], 'Cocido madrileño')).toEqual([])
  })

  it('a sauce made in the recipe, in that step or after', () => {
    const steps = ['Prepara la mayonesa batiendo el huevo con el aceite.', 'Cubre el pescado con la mayonesa.']
    expect(unlistedHiddenIngredients(steps, ['huevo', 'aceite de girasol', 'merluza'])).toEqual([])
  })
})

describe('what is', () => {
  it('a bought mayonnaise: an egg-allergic household is told', () => {
    const found = unlistedHiddenIngredients(['Hornea el bacalao.', 'Cúbrelo con una capa de mayonesa.'], ['bacalao'])
    expect(found.map((m) => [m.step, m.term])).toEqual([[1, 'mayonesa']])
    expect(hiddenIngredientNotices(found, household('huevo'))).toEqual([
      'El paso 2 nombra mayonesa y no está en los ingredientes: si la usas, elígela sin huevo',
    ])
  })

  it('a stock cube is one term, not also «caldo»; a blend too', () => {
    const found = unlistedHiddenIngredients(['Disuelve una pastilla de caldo en el agua.', 'Añade el curry.'], ['arroz'])
    expect(found.map((m) => m.term)).toEqual(['pastilla de caldo', 'curry'])
    expect(hiddenIngredientNotices(found, household('sin gluten'))).toEqual([
      'El paso 1 nombra pastilla de caldo y no está en los ingredientes: si la usas, elígela sin gluten',
      'El paso 2 nombra curry y no está en los ingredientes: si lo usas, elígelo sin gluten',
    ])
  })
})

describe('the catalogue pass (scripts/auditStepDietMentions.ts)', () => {
  it('lists the seed recipes whose steps ask for a stock the list lacks, not the cocido', () => {
    const recipes = seedRecipes.filter((r) => r.steps.length > 0).map((r) => ({ name: r.name, status: 'semilla', ingredients: r.ingredients.map((i) => i.name), steps: r.steps }))
    const audit = auditStepMentions(recipes, [...new Set(recipes.flatMap((r) => r.ingredients))])
    const names = audit.hidden.map((r) => r.name)
    expect(names).toContain('Crema de calabacín')
    expect(names).not.toContain('Cocido madrileño')
    const md = renderStepMentionsReport(audit, { date: '2026-12-30', source: 'prueba' })
    expect(md).toContain('## 2. Caldos, salsas y especias de mezcla')
    expect(md).toMatch(/\| Crema de calabacín \| semilla \| 2 \| caldo \| [^|]*gluten[^|]* \|/)
  })
})
