/**
 * Simulación del alta (2026-12-01, hogar 11): «leche de coco» counted as milk
 * for a vegan household, which took out «Curry de garbanzos y espinacas»,
 * the very dish they said, from an already short vegan catalogue. Plant
 * drinks are not milk for vegans nor dairy for a milk allergy; real milk,
 * cheese or butter in the same recipe still are.
 */
import { describe, it, expect } from 'vitest'
import { compileRestrictions, violatesRestrictions } from '../services/dietaryRestrictions.js'

const recipe = (...names: string[]) => ({ name: 'Curry de garbanzos y espinacas', ingredients: names.map((ingredientName) => ({ ingredientName, allergenTags: [] })) })

describe('plant milks are not milk (hogar 11, «leche de coco»)', () => {
  const vegan = compileRestrictions(['vegano'])
  const milkAllergy = compileRestrictions(['leche'])

  it.each(['leche de coco', 'Leche de coco', 'leche de avena', 'leche de soja', 'leche de almendras', 'leche de arroz', 'yogur de soja', 'nata de coco'])(
    '%s fits a vegan household and a milk allergy',
    (name) => {
      const r = recipe('garbanzos cocidos', 'espinacas', name)
      expect(violatesRestrictions(r, vegan)).toBe(false)
      expect(violatesRestrictions(r, milkAllergy)).toBe(false)
    },
  )

  it('real dairy next to a plant milk still breaks both', () => {
    for (const dairy of ['leche', 'leche entera', 'mantequilla', 'queso rallado', 'nata']) {
      const r = recipe('leche de coco', dairy)
      expect(violatesRestrictions(r, vegan), dairy).toBe(true)
      expect(violatesRestrictions(r, milkAllergy), dairy).toBe(true)
    }
  })

  it('the allergens of the plant milk still count (almonds, soy, oats)', () => {
    expect(violatesRestrictions(recipe('leche de almendras'), compileRestrictions(['frutos secos']))).toBe(true)
    expect(violatesRestrictions(recipe('leche de soja'), compileRestrictions(['soja']))).toBe(true)
    expect(violatesRestrictions(recipe('leche de avena'), compileRestrictions(['sin gluten']))).toBe(true)
  })
})
