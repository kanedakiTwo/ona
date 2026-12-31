/**
 * PRO-399: the ingredient → allergen reference (`allergenReference.json`)
 * through the name detector. Every case must come out exactly as written:
 * a missing tag is a reaction, an extra one hides a recipe. When Cocina
 * corrects a case, change the file and then the detector until this passes.
 */
import { describe, it, expect } from 'vitest'
import { ALLERGEN_TAGS, brandDependentAllergens, effectiveAllergens, inferAllergenTagsFromName } from '../services/nutrition/allergens.js'
import { unlistedDietMentions } from '../services/stepDietMentions.js'
import { compileRestrictions, stepMentionAllergens, violatesRestrictions } from '../services/dietaryRestrictions.js'
import reference from '../services/nutrition/allergenReference.json'

type Case = { ingrediente: string; alergenos: string[]; dudas?: string[]; grupo: string; por: string; nota?: string }
const cases = reference.casos as Case[]

describe('allergen reference (PRO-399)', () => {
  it('is well formed: known tags, sorted, no repeated name', () => {
    expect(reference.etiquetas).toEqual([...ALLERGEN_TAGS])
    const seen = new Set<string>()
    for (const c of cases) {
      expect(c.ingrediente.trim(), 'empty name').not.toBe('')
      expect(seen.has(c.ingrediente.toLowerCase()), `repeated: ${c.ingrediente}`).toBe(false)
      seen.add(c.ingrediente.toLowerCase())
      for (const t of c.alergenos) expect(ALLERGEN_TAGS, `${c.ingrediente}: ${t}`).toContain(t)
      expect(c.alergenos, `${c.ingrediente}: sort the tags`).toEqual([...c.alergenos].sort())
      for (const t of c.dudas ?? []) expect(ALLERGEN_TAGS, `${c.ingrediente}: ${t}`).toContain(t)
      expect(c.dudas ?? [], `${c.ingrediente}: sort the doubts`).toEqual([...(c.dudas ?? [])].sort())
    }
  })

  it('has the lactose false positives of 2026-11-11 inside', () => {
    const names = new Set(cases.map((c) => c.ingrediente))
    for (const n of ['yogur de soja', 'yogur de coco', 'queso vegano rallado']) expect(names).toContain(n)
  })

  it.each(cases.map((c) => [c.ingrediente, c.alergenos] as const))('%s → %j', (name, expected) => {
    expect(inferAllergenTagsFromName(name)).toEqual(expected)
  })

  // PRO-1407: what depends on the brand is a doubt, never a tag too.
  it.each(cases.map((c) => [c.ingrediente, c.dudas ?? []] as const))('%s → dudas %j', (name, expected) => {
    expect(brandDependentAllergens(name)).toEqual(expected)
  })
})

/**
 * PRO-1476 (hogares de prueba, 2026-12-14): Mimo saved a TikTok katsu whose
 * gluten ingredients all said «sin gluten», and the recipe got `gluten` from
 * step 3's «sin restos de pan normal». What the save computes for a home
 * recipe (`recipePersistence.ts`): the names plus what the steps name unlisted.
 */
describe('PRO-1476: the gluten-free katsu', () => {
  const KATSU = {
    name: 'Pollo katsu sin gluten con salsa tonkatsu',
    ingredients: [
      'Pechuga de pollo',
      'Harina de arroz o de maíz (sin gluten)',
      'Huevo',
      'Panko sin gluten',
      'Aceite de girasol',
      'Ketchup sin gluten',
      'Salsa Worcestershire sin gluten',
      'Tamari sin gluten',
      'Azúcar',
      'Sal',
    ],
    steps: [
      'Abre las pechugas en filetes finos y salpimiéntalos.',
      'Prepara tres platos: harina, huevo batido y panko.',
      'Limpia bien la superficie y los utensilios, sin restos de pan normal. Pasa cada filete por harina, huevo y panko.',
      'Fríe en aceite de girasol a 170 °C, 3 minutos por cada lado.',
      'Mezcla el ketchup, la salsa Worcestershire, el tamari y el azúcar para la salsa tonkatsu.',
    ],
  }

  it('is saved without gluten and its ficha does not show it', () => {
    const mentions = unlistedDietMentions(KATSU.steps, KATSU.ingredients, KATSU.name)
    expect(mentions.filter((m) => m.category === 'gluten')).toEqual([])
    const saved = [...new Set([...effectiveAllergens([], KATSU.ingredients), ...stepMentionAllergens(mentions)])].sort()
    expect(saved).not.toContain('gluten')
    expect(saved).toEqual(['huevo', 'pescado', 'soja'])
    expect(effectiveAllergens(saved, KATSU.ingredients)).not.toContain('gluten')
  })

  it('the menu of a «sin gluten» household takes it; with the tag stored, never', () => {
    const rules = compileRestrictions(['sin gluten'])
    const recipe = {
      name: KATSU.name,
      allergens: ['huevo', 'pescado', 'soja'],
      ingredients: KATSU.ingredients.map((ingredientName) => ({ ingredientName, allergenTags: inferAllergenTagsFromName(ingredientName) })),
      stepMentions: unlistedDietMentions(KATSU.steps, KATSU.ingredients, KATSU.name),
    }
    expect(violatesRestrictions(recipe, rules)).toBe(false)
    expect(violatesRestrictions({ ...recipe, allergens: ['gluten', 'huevo', 'pescado', 'soja'] }, rules)).toBe(true)
  })
})
