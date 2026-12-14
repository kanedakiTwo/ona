/**
 * PRO-1448 (Dani y Sara, 2026-12-11 → 2026-12-14): Mimo said it didn't have
 * the protein of each táper of the arroz ×8 when the ficha showed «PROTEÍNAS
 * 42.1 g», and gave 264 kcal of a salteado whose ficha says «Aún no podemos
 * calcular la nutrición de esta receta». get_recipe_details now carries the
 * ficha's «Nutrición por ración», or that it has none (exam case p-1448).
 */
import { describe, expect, it } from 'vitest'
import { recipeDetailsSummary, recipeNutritionLine } from '../services/assistant/skills.js'
import { MIMO_EXAM_EXTRA_CASES } from '../services/assistant/mimoExamExtraCases.js'

const ARROZ = { kcal: 935.4, proteinG: 42.08, carbsG: 118.4, fatG: 27.3, fiberG: 12, saltG: 2.1 }

describe('recipeNutritionLine', () => {
  it('gives the figures per serving as the ficha shows them', () => {
    const line = recipeNutritionLine({ perServing: ARROZ, incomplete: false })
    expect(line).toMatch(/^Nutrición por ración/)
    expect(line).toContain('935 kcal')
    expect(line).toContain('proteínas 42.1 g')
    expect(line).toContain('carbohidratos 118.4 g')
    expect(line).toContain('grasa 27.3 g')
    expect(line).toContain('fibra 12.0 g')
    expect(line).toContain('sal 2.1 g')
    expect(line).toMatch(/táper/)
  })

  it('with the ficha in «Aún no podemos calcular», no figures and says so', () => {
    for (const n of [
      { perServing: ARROZ, incomplete: true },
      { perServing: null, incomplete: false },
    ]) {
      const line = recipeNutritionLine(n)
      expect(line).toContain('Aún no podemos calcular la nutrición de esta receta')
      expect(line).toMatch(/no des ni estimes/)
      expect(line).not.toMatch(/\d/)
    }
  })
})

describe('recipeDetailsSummary carries the nutrition', () => {
  const base = { name: 'Arroz con pollo y garbanzos (sin gluten)', totalTime: 60, servings: 4, scaledTo: 8, ingredients: ['arroz: 800g'] }

  it('before the steps, so a long recipe never cuts it', () => {
    const steps = Array.from({ length: 30 }, (_, i) => `Paso largo ${i} `.repeat(30))
    const out = recipeDetailsSummary({ ...base, steps, nutrition: { perServing: ARROZ, incomplete: false } })
    expect(out.length).toBeLessThanOrEqual(4000)
    expect(out).toContain('proteínas 42.1 g')
    expect(out.indexOf('Nutrición por ración')).toBeLessThan(out.indexOf('Pasos:'))
  })

  it('scaled to the menu, still per serving', () => {
    const out = recipeDetailsSummary({ ...base, steps: [], nutrition: { perServing: ARROZ, incomplete: false } })
    expect(out).toMatch(/no cambia con las raciones del menú/)
  })

  it('not read → no line', () => {
    expect(recipeDetailsSummary({ ...base, steps: [] })).not.toMatch(/Nutrición/)
  })
})

describe('examen fijo', () => {
  it('p-1448: the protein of each táper, from get_recipe_details', () => {
    const c = MIMO_EXAM_EXTRA_CASES.find((x) => x.id === 'p-1448')
    expect(c).toBeDefined()
    expect(c!.herramientas).toEqual(['get_recipe_details'])
    expect(c!.situacion).toContain('proteínas 42.1 g')
    expect(c!.situacion).toContain('Aún no podemos calcular la nutrición de esta receta')
  })
})
