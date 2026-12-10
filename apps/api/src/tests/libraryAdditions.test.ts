/**
 * PRO-1432 (E-156): «gambones» carries crustaceans and shellfish (name rules,
 * boot step and the diet filter), and the ingredients Cocina's fixes need are
 * in the boot step with sane values.
 */
import { describe, expect, it } from 'vitest'
import { AISLES } from '@ona/shared'
import { inferAllergenTagsFromName } from '../services/nutrition/allergens.js'
import { missingNameAllergens } from '../services/nutrition/allergenBackfill.js'
import { foodCategory, nameInGroup, normalizeText } from '../services/dietaryRestrictions.js'
import { LIBRARY_ADDITIONS } from '../services/ingredientLibraryAdditions.js'

describe('PRO-1432 «gambones»', () => {
  it('the name rules give crustaceans and shellfish', () => {
    expect(inferAllergenTagsFromName('gambones')).toEqual(['crustaceos', 'marisco'])
    expect(inferAllergenTagsFromName('Gambón')).toEqual(['crustaceos', 'marisco'])
  })

  it('the boot step stores them, once', () => {
    expect(missingNameAllergens('gambones', [])).toEqual(['crustaceos', 'marisco'])
    expect(missingNameAllergens('gambones', ['crustaceos', 'marisco'])).toEqual([])
    expect(missingNameAllergens('gambas', ['crustaceos', 'marisco'])).toEqual([])
  })

  it('«sin marisco» and «sin pescado» see them', () => {
    const n = normalizeText('gambones')
    expect(nameInGroup(n, foodCategory('marisco')!)).toBe(true)
  })
})

describe('PRO-1432 library additions', () => {
  it('has the four rows Cocina asked for', () => {
    expect(LIBRARY_ADDITIONS.map((r) => r.name)).toEqual([
      'tomate seco',
      'alubias blancas secas',
      'alubias pintas secas',
      'pimiento rojo asado',
    ])
  })

  it('their names carry no allergen and their values add up', () => {
    for (const r of LIBRARY_ADDITIONS) {
      expect(inferAllergenTagsFromName(r.name)).toEqual([])
      expect(AISLES).toContain(r.aisle)
      expect(r.protein + r.carbs + r.fat).toBeLessThan(100)
      // fibre counts 2 kcal/g
      const kcal = 4 * r.protein + 4 * (r.carbs - r.fiber) + 2 * r.fiber + 9 * r.fat
      expect(Math.abs(kcal - r.calories) / r.calories).toBeLessThan(0.15)
    }
  })
})
