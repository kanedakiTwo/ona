import { describe, expect, it } from 'vitest'
import { inferAllergenTagsFromName } from '../services/nutrition/allergens.js'
import { matchRecipes } from '../services/recipeMatcher.js'

// 2026-12-01: the generator asked the same names and recipes thousands of times per week
// (17 s for a vegan household in the small seed); both answers are now kept. A cached
// answer must stay right and can't be poisoned by a caller that edits it.
describe('restriction caches', () => {
  it('inferAllergenTagsFromName: same answer twice, and a caller editing it changes nothing', () => {
    const first = inferAllergenTagsFromName('alioli')
    expect(first).toContain('huevo')
    first.length = 0
    expect(inferAllergenTagsFromName('alioli')).toContain('huevo')
  })

  it('matchRecipes: the same restrictions over the same recipes give the same verdict on every call', () => {
    const recipes = [
      { id: 'a', name: 'Tortilla de patatas', meals: ['dinner'], seasons: [], ingredients: [{ ingredientName: 'huevo' }, { ingredientName: 'patata' }] },
      { id: 'b', name: 'Lentejas con verduras', meals: ['dinner'], seasons: [], ingredients: [{ ingredientName: 'lentejas' }, { ingredientName: 'zanahoria' }] },
    ] as any[]
    for (let i = 0; i < 3; i++) {
      expect(matchRecipes(recipes, { meal: 'dinner', season: 'autumn', usedRecipeIds: new Set(), favoriteRecipeIds: new Set(), restrictions: ['vegano'] } as any).map((r: any) => r.id)).toEqual(['b'])
      expect(matchRecipes(recipes, { meal: 'dinner', season: 'autumn', usedRecipeIds: new Set(), favoriteRecipeIds: new Set(), restrictions: [] } as any).map((r: any) => r.id)).toEqual(['a', 'b'])
    }
  })
})
