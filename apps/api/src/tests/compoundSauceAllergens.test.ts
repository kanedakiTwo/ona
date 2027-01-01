/**
 * 2026-12-01 — «alioli» reached production without the egg tag, and
 * «Butifarra con judías», which uses it, showed no allergens: it was offered
 * to a household allergic to egg. A bought sauce or preparation whose name
 * doesn't say what it's made of must still carry its allergens, both when the
 * name is read (menu filter, recipe ficha) and in the stored tags the boot
 * step backfills (`applyNameAllergenTags`).
 */
import { describe, it, expect } from 'vitest'
import { COMPOUND_PREPARATIONS, inferAllergenTagsFromName } from '../services/nutrition/allergens.js'
import { missingNameAllergens } from '../services/nutrition/allergenBackfill.js'
import { compileRestrictions, violatesRestrictions } from '../services/dietaryRestrictions.js'

/** Known compound preparations and the tags they must never lose. */
const MUST_CARRY: Array<[string, string[]]> = [
  ['alioli', ['huevo']],
  ['Alioli', ['huevo']],
  ['allioli', ['huevo']],
  ['ali-oli', ['huevo']],
  ['ali oli', ['huevo']],
  ['all i oli', ['huevo']],
  ['aioli', ['huevo']],
  ['salsa alioli', ['huevo']],
  ['mayonesa', ['huevo']],
  ['mahonesa', ['huevo']],
  ['salsa rosa', ['huevo']],
  ['salsa golf', ['huevo']],
  ['salsa tártara', ['huevo', 'mostaza']],
  ['salsa césar', ['huevo', 'lactosa', 'pescado']],
  ['salsa holandesa', ['huevo', 'lactosa']],
  ['salsa bearnesa', ['huevo', 'lactosa']],
  ['bechamel', ['gluten', 'lactosa']],
  ['besamel', ['gluten', 'lactosa']],
  ['salsa bechamel', ['gluten', 'lactosa']],
  ['pesto', ['frutos_secos', 'lactosa']],
  ['pesto genovés', ['frutos_secos', 'lactosa']],
  ['salsa romesco', ['frutos_secos', 'gluten']],
  ['salsa brava', ['gluten']],
  ['salsa de bravas', ['gluten']],
  ['tzatziki', ['lactosa']],
]

describe('compound sauces carry their allergens (2026-12-01, alioli without egg)', () => {
  it.each(MUST_CARRY)('%s → has %j', (name, tags) => {
    const inferred = inferAllergenTagsFromName(name)
    for (const t of tags) expect(inferred, `${name} lost ${t}`).toContain(t)
  })

  it('the boot step adds the missing tags to a stored row that lacks them', () => {
    expect(missingNameAllergens('alioli', [])).toEqual(['huevo'])
    expect(missingNameAllergens('Ali-oli', null)).toEqual(['huevo'])
    expect(missingNameAllergens('salsa rosa', [])).toEqual(['huevo'])
    expect(missingNameAllergens('pesto', ['lactosa'])).toEqual(['frutos_secos'])
    expect(missingNameAllergens('bechamel', ['lactosa'])).toEqual(['gluten'])
    expect(missingNameAllergens('salsa romesco', [])).toEqual(['frutos_secos', 'gluten'])
    // Nothing missing → nothing to add; never removes.
    expect(missingNameAllergens('alioli', ['huevo'])).toEqual([])
    expect(missingNameAllergens('alioli', ['huevo', 'mostaza'])).toEqual([])
  })

  it('every compound in the table is caught by the name rules and by the boot step', () => {
    for (const c of COMPOUND_PREPARATIONS) {
      for (const term of c.terms) {
        const inferred = inferAllergenTagsFromName(term)
        for (const t of c.tags) expect(inferred, `${term} → ${t}`).toContain(t)
        expect([...missingNameAllergens(term, [])].sort(), term).toEqual(expect.arrayContaining([...c.tags]))
      }
    }
  })

  it('«sin gluten» still drops gluten, and look-alike names stay out', () => {
    expect(inferAllergenTagsFromName('bechamel sin gluten')).not.toContain('gluten')
    expect(inferAllergenTagsFromName('tartar de atún')).not.toContain('huevo')
    expect(inferAllergenTagsFromName('rosa de azafrán')).not.toContain('huevo')
    expect(inferAllergenTagsFromName('ajo')).toEqual([])
  })
})

describe('the menu and the deck refuse it even with stale stored tags', () => {
  it('«Butifarra con judías» with alioli tagged [] breaks an egg allergy', () => {
    const recipe = {
      name: 'Butifarra con judías (botifarra amb seques)',
      allergens: [],
      ingredients: [
        { ingredientName: 'butifarra', allergenTags: [] },
        { ingredientName: 'judías blancas cocidas', allergenTags: [] },
        { ingredientName: 'alioli', allergenTags: [] },
      ],
    }
    expect(violatesRestrictions(recipe, compileRestrictions(['huevo']))).toBe(true)
    expect(violatesRestrictions(recipe, compileRestrictions(['sin gluten']))).toBe(false)
  })
})
