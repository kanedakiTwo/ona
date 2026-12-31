/**
 * PRO-1548 (hogares de prueba, el recién llegado, 2026-12-26): Noelia wrote
 * «sin cerdo» in «Otra…» of the sign-up and her first menu brought
 * «Espaguetis a la boloñesa» with «Carne picada mixta · 200 g» twice.
 * Mixed minced meat is beef and pork; only halal counted it as pork.
 */
import { describe, expect, it } from 'vitest'
import { compileRestrictions, violatesRestrictions } from '../services/dietaryRestrictions.js'
import { buildRandomMenu, defaultTemplate } from '../services/menuGenerator.js'
import type { RecipeWithCourse } from '../services/matchableRecipes.js'
import { otherDiet, restrictionsToSave } from '../../../web/src/lib/noComemos'

const BOLONESA = 'Espaguetis a la boloñesa'

function recipe(i: number, name: string, ingredients: string[]): RecipeWithCourse {
  return {
    id: `r${i}`,
    name,
    meals: ['lunch', 'dinner'],
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    frequency: null,
    tags: [],
    allergens: [],
    course: null,
    ingredients: ingredients.map((n, j) => ({ ingredientId: `i${i}-${j}`, ingredientName: n, quantity: 100, unit: 'g', allergenTags: [] })),
  } as unknown as RecipeWithCourse
}

const PORKY: Array<[string, string[]]> = [
  [BOLONESA, ['espaguetis', 'carne picada mixta', 'tomate triturado', 'cebolla', 'zanahoria']],
  ['Lentejas con chorizo', ['lentejas', 'chorizo oreado', 'patata']],
  ['Cintas a la carbonara', ['tallarines al huevo', 'panceta', 'yema de huevo']],
  ['Huevos rotos con jamón', ['patata', 'huevo', 'jamón serrano']],
]
const FINE: Array<[string, string[]]> = [
  ['Pollo al horno', ['pollo', 'patata', 'ajo']],
  ['Merluza en salsa verde', ['merluza', 'perejil', 'ajo']],
  ['Lentejas estofadas', ['lentejas', 'patata', 'zanahoria']],
  ['Albóndigas de ternera', ['carne picada de ternera', 'huevo', 'tomate triturado']],
  ['Tortilla de patatas', ['huevo', 'patata', 'cebolla']],
  ['Crema de calabacín', ['calabacín', 'puerro', 'patata']],
  ['Garbanzos con espinacas', ['garbanzos cocidos', 'espinacas', 'ajo']],
  ['Salmón a la plancha', ['salmón', 'limón']],
]
const pool = [...PORKY, ...FINE].map(([n, ings], i) => recipe(i, n, ings))

const served = (restrictions: string[], dislikes: string[] = []) => {
  const names: string[] = []
  for (let i = 0; i < 5; i++) {
    const { days } = buildRandomMenu(defaultTemplate(), pool, 'winter', restrictions, new Set(), {}, undefined, undefined, undefined, dislikes)
    names.push(...days.flatMap((d) => Object.values(d).flatMap((slot) => (slot?.dishes ?? []).flatMap((x) => (x.kind === 'recipe' ? [x.recipeName] : [])))))
  }
  return names
}

describe('«sin cerdo» and mixed minced meat (PRO-1548)', () => {
  it('«sin cerdo» written in «Otra…» is saved as the restriction «sin cerdo» (with the health permission)', () => {
    const typed = otherDiet('Sin cerdo')
    expect(typed).toEqual({ kind: 'own', text: 'sin cerdo' })
    expect(restrictionsToSave({ diets: ['sin cerdo'], allergies: [], dislikes: [] }, { health: true, religion: false })).toEqual(['sin cerdo'])
  })

  it.each(['carne picada mixta', 'Carne picada mixta', 'picada mixta de cerdo y ternera', 'carne picada de cerdo y ternera'])('«sin cerdo» blocks «%s»', (ing) => {
    const r = { allergens: [], ingredients: [{ ingredientName: ing, allergenTags: [] }] }
    expect(violatesRestrictions(r, compileRestrictions(['sin cerdo']))).toBe(true)
    expect(violatesRestrictions(r, compileRestrictions([], ['cerdo']))).toBe(true)
  })

  it('«sin cerdo» keeps minced beef and chicken', () => {
    for (const ing of ['carne picada de ternera', 'carne picada de pollo']) {
      const r = { allergens: [], ingredients: [{ ingredientName: ing, allergenTags: [] }] }
      expect(violatesRestrictions(r, compileRestrictions(['sin cerdo'])), ing).toBe(false)
    }
  })

  it('the generator serves no boloñesa with mixed mince, chorizo, panceta nor jamón to a «sin cerdo» house', () => {
    const names = served(['sin cerdo'])
    expect(names.length).toBeGreaterThan(0)
    for (const [n] of PORKY) expect(names, n).not.toContain(n)
    expect(names).toContain('Albóndigas de ternera')
  })

  it('the same with «cerdo» only as a dislike (as Perfil shows it)', () => {
    const names = served([], ['cerdo'])
    for (const [n] of PORKY) expect(names, n).not.toContain(n)
  })

  it('without restrictions the boloñesa is still on the menu', () => {
    const only = pool.filter((r) => r.name === BOLONESA)
    const { days } = buildRandomMenu(defaultTemplate(), only, 'winter', [], new Set(), {})
    const names = days.flatMap((d) => Object.values(d).flatMap((slot) => (slot?.dishes ?? []).flatMap((x) => (x.kind === 'recipe' ? [x.recipeName] : []))))
    expect(names).toContain(BOLONESA)
  })
})
