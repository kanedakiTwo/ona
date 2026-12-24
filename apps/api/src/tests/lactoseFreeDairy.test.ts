/**
 * PRO-1538 — lo «sin lactosa» no se etiqueta con lactosa (hogares de prueba,
 * el recién llegado, 2026-12-24). Adrián, intolerante a la lactosa, pidió a
 * Mimo una lasaña con bechamel hecha con «Leche sin lactosa» y «Queso rallado
 * sin lactosa», y la ficha decía «Gluten · Lactosa». Un lácteo sin lactosa es
 * `leche` (la alergia a la leche, PRO-312), no `lactosa`.
 */
import { describe, it, expect } from 'vitest'
import { effectiveAllergens, inferAllergenTagsFromName, recipeAllergenDoubts } from '../services/nutrition/allergens.js'
import { compileRestrictions, violatesRestrictions } from '../services/dietaryRestrictions.js'

const LASANA = ['Láminas de lasaña', 'Carne picada mixta', 'Tomate triturado', 'Cebolla', 'Harina de trigo', 'Leche sin lactosa', 'Queso rallado sin lactosa', 'Aceite de oliva virgen extra']

/** Stored as Mimo saved it before PRO-1538: both dairy rows tagged `lactosa`. */
const STORED_TAGS: Record<string, string[]> = {
  'Láminas de lasaña': ['gluten'],
  'Harina de trigo': ['gluten'],
  'Leche sin lactosa': ['lactosa'],
  'Queso rallado sin lactosa': ['lactosa'],
}

function lasana(stored: string[] = ['gluten', 'lactosa']) {
  return {
    name: 'Lasaña con bechamel',
    allergens: stored,
    ingredients: LASANA.map((ingredientName) => ({ ingredientName, allergenTags: STORED_TAGS[ingredientName] ?? [] })),
  }
}

describe('PRO-1538 — lácteos sin lactosa', () => {
  it.each(['Leche sin lactosa', 'Queso rallado sin lactosa', 'nata sin lactosa', 'yogur natural sin lactosa', 'mantequilla sin lactosa'])(
    '«%s» no da lactosa y sigue dando leche',
    (name) => {
      expect(inferAllergenTagsFromName(name)).not.toContain('lactosa')
      expect(inferAllergenTagsFromName(name)).toContain('leche')
    },
  )

  it('lo de siempre sigue dando lactosa', () => {
    for (const name of ['Leche entera', 'Queso rallado', 'bechamel', 'nata para cocinar']) expect(inferAllergenTagsFromName(name), name).toContain('lactosa')
    expect(inferAllergenTagsFromName('leche de coco sin lactosa')).toEqual([])
  })

  it('«sin lactosa» no deja pasar la leche ni el queso sin lactosa', () => {
    const milk = compileRestrictions(['leche (alergia)'])
    for (const name of ['Leche sin lactosa', 'Queso rallado sin lactosa']) {
      const recipe = { ingredients: [{ ingredientName: name, allergenTags: [] }] }
      expect(violatesRestrictions(recipe, milk), name).toBe(true)
      expect(violatesRestrictions(recipe, compileRestrictions(['sin lácteos'])), name).toBe(true)
      expect(violatesRestrictions(recipe, compileRestrictions(['vegano'])), name).toBe(true)
      expect(violatesRestrictions(recipe, compileRestrictions(['sin lactosa'])), name).toBe(false)
    }
  })

  it('la ficha de la lasaña sale sin «Lactosa» y con «Leche», también con lo guardado antes', () => {
    const names = LASANA
    const tags = names.map((n) => STORED_TAGS[n] ?? [])
    expect(effectiveAllergens(['gluten', 'lactosa'], names, tags)).toEqual(['gluten', 'leche'])
    expect(effectiveAllergens(['gluten', 'leche'], names, tags)).toEqual(['gluten', 'leche'])
    expect(recipeAllergenDoubts(['gluten', 'lactosa'], names, tags)).toEqual([])
  })

  it('el menú: la lasaña vale para «sin lactosa» y no para la alergia a la leche', () => {
    expect(violatesRestrictions(lasana(), compileRestrictions(['sin lactosa']))).toBe(false)
    expect(violatesRestrictions(lasana(), compileRestrictions(['leche (alergia)']))).toBe(true)
    expect(violatesRestrictions(lasana(['gluten', 'leche']), compileRestrictions(['aplv']))).toBe(true)
  })

  it('una lactosa guardada que no viene del lácteo sin lactosa se queda', () => {
    const names = [...LASANA, 'Salsa de la casa']
    const tags = names.map((n) => (n === 'Salsa de la casa' ? ['lactosa'] : STORED_TAGS[n] ?? []))
    expect(effectiveAllergens(['gluten', 'lactosa'], names, tags)).toContain('lactosa')
    // Without the rows' stored tags the ficha can't tell who put it there.
    expect(effectiveAllergens(['gluten', 'lactosa'], LASANA)).toContain('lactosa')
    // Nor with a real dairy next to it.
    expect(effectiveAllergens(['gluten', 'lactosa'], [...LASANA, 'Nata'], [...LASANA.map((n) => STORED_TAGS[n] ?? []), ['lactosa']])).toContain('lactosa')
    const withSalsa = lasana()
    withSalsa.ingredients.push({ ingredientName: 'Salsa de la casa', allergenTags: ['lactosa'] })
    expect(violatesRestrictions(withSalsa, compileRestrictions(['sin lactosa']))).toBe(true)
  })
})
