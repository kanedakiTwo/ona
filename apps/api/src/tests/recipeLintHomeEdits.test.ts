/**
 * PRO-1543 — avisos del comprobador que asustaban al corregir una receta
 * (hogares de prueba, 2026-12-25 a 2026-12-28). Frases inventadas que
 * reproducen cada caso; al final, lo que el comprobador tiene que seguir
 * cazando.
 *
 * Run: cd apps/api && npx vitest run src/tests/recipeLintHomeEdits.test.ts
 */
import { describe, it, expect } from 'vitest'
import { unlistedDietMentions } from '../services/stepDietMentions.js'
import { lintRecipe, type CatalogIngredient, type LintIssue, type RecipeInput } from '../services/recipeLint.js'

const terms = (steps: string[], names: string[]) => unlistedDietMentions(steps, names).map((m) => m.term)

describe('la carne del pescado no es carne', () => {
  it('«hasta que la carne se separe» en una lubina no avisa de carne', () => {
    expect(terms(['Hornea la lubina 20 minutos, hasta que la carne se separe con facilidad.'], ['lubina', 'limón'])).toEqual([])
  })

  it('«la carne del pescado», «la carne del mejillón», «cuando la carne esté opaca»', () => {
    expect(terms(['Desmenuza la carne del pescado.'], ['merluza'])).toEqual([])
    expect(terms(['Separa la carne del mejillón de la concha.'], ['mejillones'])).toEqual([])
    expect(terms(['Retira del fuego cuando la carne esté opaca.'], ['langostinos'])).toEqual([])
    expect(terms(['Cuece hasta que su carne quede blanca.'], ['bacalao desalado'])).toEqual([])
  })

  it('sigue avisando de la carne de verdad, también en una receta con pescado', () => {
    expect(terms(['Dora la carne en la paellera.'], ['gambas', 'arroz'])).toEqual(['carne'])
    expect(terms(['Añade la carne picada.'], ['merluza'])).toEqual(['carne'])
    expect(terms(['Cuece hasta que la carne se separe del hueso.'], ['patata'])).toEqual(['carne', 'hueso'])
  })
})

// ─── El comprobador entero (recipeLint) ──────────────────────────

const NAMES = [
  'tomate triturado', 'bacalao', 'azúcar', 'sal', 'salsa teriyaki', 'salsa de soja', 'miel', 'jengibre', 'quinoa',
  'pollo', 'lomos de merluza sin piel', 'pasta de tomate', 'carrilleras de cerdo', 'vino tinto', 'atún', 'huevos',
  'mayonesa', 'pimiento rojo',
] as const
type Name = (typeof NAMES)[number]
const catId = (name: string) => `cat:${name}`
const CATALOG: CatalogIngredient[] = NAMES.map((name, i) => ({ id: catId(name), name, fdcId: 1000 + i, density: 1 }))

function recipe(lines: Array<[Name, number]>, steps: string[], servings = 2): RecipeInput {
  return {
    name: 'Receta de prueba',
    servings,
    equipment: ['sartén'],
    ingredients: lines.map(([name, quantity], i) => ({ id: `row-${i}`, ingredientId: catId(name), quantity, unit: 'g' })),
    steps: steps.map((text, i) => ({ index: i, text })),
  }
}
const lint = (r: RecipeInput) => lintRecipe(r, { ingredientCatalog: CATALOG })
const codes = (errors: LintIssue[], code: string) => errors.filter((e) => e.code === code).map((e) => e.message)

describe('ingredientes que faltan y que sobran', () => {
  it('«sin azúcar y sin sal» no pide azúcar', () => {
    const r = lint(recipe([['bacalao', 300], ['tomate triturado', 200]], ['Añade el tomate triturado, sin azúcar y sin sal.', 'Pon el bacalao encima.']))
    expect(codes(r.errors, 'STEP_INGREDIENT_NOT_LISTED')).toEqual([])
  })

  it('la salsa que se prepara en un paso con sus ingredientes no falta, ni en ese paso ni después', () => {
    const r = lint(recipe(
      [['quinoa', 150], ['pollo', 250], ['salsa de soja', 30], ['miel', 20], ['jengibre', 5]],
      ['Cuece la quinoa.', 'Prepara la salsa teriyaki mezclando la salsa de soja, la miel y el jengibre.',
        'Saltea el pollo y báñalo con la salsa teriyaki.'],
    ))
    expect(codes(r.errors, 'STEP_INGREDIENT_NOT_LISTED')).toEqual([])
    expect(codes(r.errors, 'ORPHAN_INGREDIENT')).toEqual([])
  })

  it('una salsa que nadie prepara sigue faltando', () => {
    const r = lint(recipe([['pollo', 250]], ['Saltea el pollo y báñalo con la salsa teriyaki.']))
    expect(codes(r.errors, 'STEP_INGREDIENT_NOT_LISTED')).toHaveLength(1)
    const mayo = lint(recipe([['atún', 120], ['pimiento rojo', 100]], ['Mezcla el atún y el pimiento con la mayonesa.']))
    expect(codes(mayo.errors, 'STEP_INGREDIENT_NOT_LISTED')).toHaveLength(1)
  })

  it('el paso nombra el ingrediente por lo que es: «la merluza», «la soja», «el tomate concentrado»', () => {
    const merluza = lint(recipe([['lomos de merluza sin piel', 300]], ['Quita las espinas a la merluza.', 'Hazla a la plancha.']))
    expect(codes(merluza.errors, 'ORPHAN_INGREDIENT')).toEqual([])
    const soja = lint(recipe([['pollo', 250], ['salsa de soja', 30]], ['Saltea el pollo con un chorrito de soja.']))
    expect(codes(soja.errors, 'ORPHAN_INGREDIENT')).toEqual([])
    const carrilleras = lint(recipe(
      [['carrilleras de cerdo', 500], ['vino tinto', 200], ['pasta de tomate', 30]],
      ['Dora las carrilleras.', 'Añade el tomate concentrado.', 'Moja con el vino tinto y guisa.'],
    ))
    expect(codes(carrilleras.errors, 'ORPHAN_INGREDIENT')).toEqual([])
  })

  it('un ingrediente que ningún paso nombra sigue saliendo', () => {
    const r = lint(recipe([['pollo', 250], ['salsa de soja', 30]], ['Saltea el pollo.']))
    expect(codes(r.errors, 'ORPHAN_INGREDIENT')).toEqual(['El ingrediente "salsa de soja" no se menciona en ningún paso.'])
  })
})

describe('las cantidades', () => {
  it('60 g de atún por ración en un revuelto están bien', () => {
    const r = lint(recipe([['atún', 120], ['huevos', 240]], ['Bate los huevos con el atún y cuájalos.']))
    expect(codes(r.errors, 'QUANTITY_OUT_OF_RANGE')).toEqual([])
  })

  it('cuando una cantidad se sale, lo dice en llano', () => {
    const r = lint(recipe([['atún', 20], ['huevos', 240]], ['Bate los huevos con el atún y cuájalos.']))
    expect(codes(r.errors, 'QUANTITY_OUT_OF_RANGE')).toEqual([
      'Hay 10 g de "atún" por ración y lo normal es entre 40 y 250 g: revisa la cantidad; si es la que quieres, está bien así.',
    ])
  })
})
