/**
 * PRO-1476 — matching an ingredient name to the catalogue never drops nor
 * adds an allergen «sin …». Mimo saved a katsu with «Panko sin gluten»: had it
 * gone to the catalogue's «Panko», its `gluten` tag would have reached the
 * recipe. `keepsFreeFrom` guards the token match and the model's aliases in
 * `matchIngredients` (recipeExtractor.ts).
 *
 * Run: cd apps/api && npx vitest run src/tests/ingredientFreeFromMatch.test.ts
 */
import { describe, it, expect } from 'vitest'
import { keepsFreeFrom } from '../services/recipeExtractor.js'

describe('keepsFreeFrom (PRO-1476)', () => {
  it('a «sin gluten» name never goes to the plain catalogue row, nor the other way round', () => {
    expect(keepsFreeFrom('Panko sin gluten', 'Panko')).toBe(false)
    expect(keepsFreeFrom('Tamari sin gluten', 'Salsa de soja')).toBe(false)
    expect(keepsFreeFrom('panko', 'Panko sin gluten')).toBe(false)
    expect(keepsFreeFrom('Leche sin lactosa', 'Leche entera')).toBe(false)
  })

  it('the same «sin …» on both sides, or none, is fine', () => {
    expect(keepsFreeFrom('Panko sin gluten', 'Pan rallado panko sin gluten')).toBe(true)
    expect(keepsFreeFrom('harina de arroz o de maíz (SIN GLUTEN)', 'Harina de maíz sin gluten')).toBe(true)
    expect(keepsFreeFrom('cebolla picada', 'cebolla')).toBe(true)
  })

  it('a «sin …» that is not an allergen does not count', () => {
    expect(keepsFreeFrom('aceitunas sin hueso', 'aceitunas')).toBe(true)
    expect(keepsFreeFrom('tomate sin piel', 'tomate')).toBe(true)
  })
})
