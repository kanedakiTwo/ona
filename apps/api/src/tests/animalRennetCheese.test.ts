/**
 * PRO-1072 — cured cheeses with animal rennet in a vegetarian household.
 *
 * Laura (vegetariana estricta, hogares de prueba 2026-10-28) got «Espaguetis
 * con tomate y albahaca» with 60 g of parmesano and no notice on the recipe.
 * The cheese stays (vegetariano is no meat and no fish), but the recipe says
 * «Mira el sello del queso parmesano: suele llevar cuajo animal».
 */
import { describe, expect, it } from 'vitest'
import { compileRestrictions, violatesRestrictions } from '../services/dietaryRestrictions.js'
import {
  checkRennetNotice,
  isAnimalRennetCheese,
  isVegetarianHousehold,
  lineNeedsRennetNotice,
  rennetNotices,
} from '../services/animalRennetCheese.js'

const ESPAGUETIS = [
  { name: 'Espaguetis', note: null },
  { name: 'Tomate triturado', note: null },
  { name: 'Albahaca fresca', note: null },
  { name: 'Queso parmesano', note: 'rallado' },
  { name: 'Aceite de oliva virgen extra', note: null },
]

describe('Laura’s espaguetis con parmesano', () => {
  it('stay on a vegetarian menu', () => {
    const recipe = { name: 'Espaguetis con tomate y albahaca', allergens: [], ingredients: ESPAGUETIS.map((l) => ({ ingredientName: l.name, allergenTags: [] })) }
    expect(violatesRestrictions(recipe, compileRestrictions(['vegetariano']))).toBe(false)
  })

  it('carry the rennet notice in a vegetarian household, and none elsewhere', () => {
    expect(rennetNotices(ESPAGUETIS, true)).toEqual(['Mira el sello del queso parmesano: suele llevar cuajo animal'])
    expect(rennetNotices(ESPAGUETIS, false)).toEqual([])
  })
})

describe('isAnimalRennetCheese', () => {
  it('finds the cheeses whose denomination asks for animal rennet', () => {
    for (const n of ['Queso parmesano', 'Parmesano rallado', 'Parmigiano Reggiano', 'Grana Padano', 'Pecorino romano', 'Queso Idiazábal']) {
      expect(isAnimalRennetCheese(n), n).toBe(true)
    }
  })

  it('leaves other cheeses and the ones that say they are vegetarian', () => {
    for (const n of ['Queso mozzarella', 'Queso feta', 'Queso curado con cuajo vegetal', 'Parmesano vegano', 'Queso rallado', 'Espinacas', '']) {
      expect(isAnimalRennetCheese(n), n).toBe(false)
    }
  })
})

describe('isVegetarianHousehold', () => {
  it('reads the vegetarian diet however it was saved', () => {
    expect(isVegetarianHousehold(['vegetariano'])).toBe(true)
    expect(isVegetarianHousehold(['Vegetariana'])).toBe(true)
    expect(isVegetarianHousehold(['soy vegetariana'])).toBe(true)
    expect(isVegetarianHousehold(['dieta ovolactovegetariana'])).toBe(true)
  })

  it('is false for other diets (vegano drops the cheese already)', () => {
    expect(isVegetarianHousehold([])).toBe(false)
    expect(isVegetarianHousehold(['sin gluten', 'pescetariano'])).toBe(false)
    expect(isVegetarianHousehold(['vegano'])).toBe(false)
  })
})

describe('rennetNotices', () => {
  it('one notice per cheese, in order and without repeats', () => {
    const lines = ['Queso parmesano', 'Espinacas', 'Pecorino romano', 'queso parmesano']
    expect(rennetNotices(lines, true)).toEqual([
      'Mira el sello del queso parmesano: suele llevar cuajo animal',
      'Mira el sello del queso pecorino romano: suele llevar cuajo animal',
    ])
  })

  it('names the cheese with «queso» once', () => {
    expect(checkRennetNotice('Grana Padano')).toBe('Mira el sello del queso grana padano: suele llevar cuajo animal')
    expect(checkRennetNotice('Queso Parmesano')).toBe('Mira el sello del queso parmesano: suele llevar cuajo animal')
  })

  it('lineNeedsRennetNotice reads a line by its name', () => {
    expect(lineNeedsRennetNotice({ name: 'Queso parmesano', note: 'o grana padano' })).toBe(true)
    expect(lineNeedsRennetNotice({ name: 'Nata para cocinar', note: null })).toBe(false)
  })
})
