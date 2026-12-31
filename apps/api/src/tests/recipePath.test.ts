/**
 * Recipe addresses with the dish's name (Miguel, 2026-12-16, from Search
 * Console): `/recipes/lentejas-estofadas-454474e2`. The id's first 8
 * characters find the recipe, so a renamed dish keeps its links.
 */
import { describe, expect, it } from 'vitest'
import { parseRecipeRef, pickRecipeByRef, recipeIdRange, recipePath, recipeSlug } from '@ona/shared'

const ID = '454474e2-9c1d-4f6a-8b2e-1a2b3c4d5e6f'

describe('recipeSlug', () => {
  it('lowercase words without accents, joined by dashes', () => {
    expect(recipeSlug('Lentejas estofadas con chorizo')).toBe('lentejas-estofadas-con-chorizo')
    expect(recipeSlug('Albóndigas en salsa de almendras')).toBe('albondigas-en-salsa-de-almendras')
    expect(recipeSlug('Añojo a la plancha (rápido)')).toBe('anojo-a-la-plancha-rapido')
    expect(recipeSlug('  Crema de calabaza & jengibre!  ')).toBe('crema-de-calabaza-jengibre')
  })

  it('a name with nothing usable is «receta»; a long one is cut at a word', () => {
    expect(recipeSlug('')).toBe('receta')
    expect(recipeSlug('¡¿?!')).toBe('receta')
    const long = recipeSlug('Guiso de garbanzos con espinacas, bacalao desalado, huevo duro y un toque de comino')
    expect(long.length).toBeLessThanOrEqual(60)
    expect(long.endsWith('-')).toBe(false)
    expect(long.startsWith('guiso-de-garbanzos-con-espinacas')).toBe(true)
  })
})

describe('recipePath', () => {
  it('name, then the first 8 characters of the id', () => {
    expect(recipePath({ id: ID, name: 'Chuletón a la brasa' })).toBe('/recipes/chuleton-a-la-brasa-454474e2')
  })
})

describe('parseRecipeRef', () => {
  it('a full id is the id', () => {
    expect(parseRecipeRef(ID)).toEqual({ id: ID })
    expect(parseRecipeRef(ID.toUpperCase())).toEqual({ id: ID })
  })

  it('a name address gives the 8 characters and the name', () => {
    expect(parseRecipeRef('chuleton-a-la-brasa-454474e2')).toEqual({ prefix: '454474e2', slug: 'chuleton-a-la-brasa' })
    expect(parseRecipeRef('454474e2')).toEqual({ prefix: '454474e2', slug: null })
  })

  it('anything else is not a recipe (the 404 of PRO-181, without touching the database)', () => {
    for (const bad of ['no-es-un-id', '123', "abc' or 1=1", '7c9e6679-7425-40de-944b-e07fc1f90ae', 'Chuleton-454474e2', 'chuleton--454474e2', '', undefined]) {
      expect(parseRecipeRef(bad as string)).toBeNull()
    }
  })

  it('round trip: the path of a recipe points back to it', () => {
    const segment = recipePath({ id: ID, name: 'Lentejas estofadas' }).split('/').pop()!
    const ref = parseRecipeRef(segment)
    expect(ref).toEqual({ prefix: '454474e2', slug: 'lentejas-estofadas' })
    expect(pickRecipeByRef([{ id: ID, name: 'Lentejas estofadas' }], ref as { prefix: string; slug: string })).toEqual({ id: ID, name: 'Lentejas estofadas' })
  })
})

describe('pickRecipeByRef', () => {
  const a = { id: ID, name: 'Lentejas estofadas' }
  const b = { id: '454474e2-0000-4000-8000-000000000000', name: 'Pisto manchego' }

  it('the only recipe with those 8 characters, even if the name in the address is old', () => {
    expect(pickRecipeByRef([a], { prefix: '454474e2', slug: 'lentejas-viejas' })).toBe(a)
  })

  it('two with the same 8 characters: the name decides; without a name, none', () => {
    expect(pickRecipeByRef([a, b], { prefix: '454474e2', slug: 'pisto-manchego' })).toBe(b)
    expect(pickRecipeByRef([a, b], { prefix: '454474e2', slug: null })).toBeNull()
    expect(pickRecipeByRef([a, b], { prefix: '454474e2', slug: 'otra-cosa' })).toBeNull()
  })

  it('no candidates, no recipe', () => {
    expect(pickRecipeByRef([], { prefix: '454474e2', slug: 'lentejas-estofadas' })).toBeNull()
  })
})

describe('recipeIdRange', () => {
  it('covers every id that starts with the 8 characters, and only those', () => {
    const [lo, hi] = recipeIdRange('454474e2')
    expect(lo <= ID && ID <= hi).toBe(true)
    expect(lo <= '454474e3-0000-0000-0000-000000000000').toBe(true)
    expect('454474e3-0000-0000-0000-000000000000' <= hi).toBe(false)
    expect('454474e1-ffff-ffff-ffff-ffffffffffff' >= lo).toBe(false)
  })
})
