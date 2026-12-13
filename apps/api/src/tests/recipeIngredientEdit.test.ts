/**
 * PRO-1415: which line of a recipe the household means, and the units Mimo
 * gives (`change_recipe_ingredients`). The whole path, against Postgres, is
 * `recipeIngredientEdit.smoke.ts`.
 */
import { describe, expect, it } from 'vitest'
import { matchRecipeLine, recipeQuantity } from '../services/assistant/recipeIngredientEdit.js'
import { skills } from '../services/assistant/skills.js'
import { TOOL_GROUPS } from '../services/assistant/toolGroups.js'
import { savedItemsOf } from '../services/assistant/mimoSavedState.js'

const lines = [
  { name: 'Patata' },
  { name: 'Aceite de oliva virgen extra' },
  { name: 'Caldo de pollo' },
  { name: 'Huevo' },
  { name: 'Alcachofa' },
]

describe('matchRecipeLine', () => {
  it('finds the line by name, without accents, case or plural', () => {
    expect(matchRecipeLine(lines, 'patatas')).toEqual({ line: { name: 'Patata' } })
    expect(matchRecipeLine(lines, 'HUEVOS')).toEqual({ line: { name: 'Huevo' } })
    expect(matchRecipeLine(lines, 'alcachofas')).toEqual({ line: { name: 'Alcachofa' } })
  })

  it('one name starting with the other is the same line', () => {
    expect(matchRecipeLine(lines, 'aceite')).toEqual({ line: { name: 'Aceite de oliva virgen extra' } })
    expect(matchRecipeLine(lines, 'patatas nuevas')).toEqual({ line: { name: 'Patata' } })
  })

  it('a word in the middle is not the line: pechuga de pollo is new', () => {
    expect(matchRecipeLine(lines, 'pechuga de pollo')).toBeNull()
    expect(matchRecipeLine(lines, 'pollo')).toBeNull()
  })

  it('two candidates and no exact one: ambiguous', () => {
    const two = [{ name: 'Aceite de oliva' }, { name: 'Aceite de girasol' }]
    expect(matchRecipeLine(two, 'aceite')).toEqual({ ambiguous: two })
    expect(matchRecipeLine(two, 'aceite de girasol')).toEqual({ line: two[1] })
  })
})

describe('recipeQuantity', () => {
  it('kilos and litres to the recipe units', () => {
    expect(recipeQuantity(1, 'kg')).toEqual({ quantity: 1000, unit: 'g' })
    expect(recipeQuantity(0.5, 'l')).toEqual({ quantity: 500, unit: 'ml' })
    expect(recipeQuantity(2, 'unidades')).toEqual({ quantity: 2, unit: 'u' })
  })

  it('no unit: the line one', () => {
    expect(recipeQuantity(2, undefined, 'u')).toEqual({ quantity: 2, unit: 'u' })
    expect(recipeQuantity(300, '')).toEqual({ quantity: 300, unit: 'g' })
  })
})

describe('change_recipe_ingredients is one of Mimo\'s tools', () => {
  it('is registered and in the recipes group', () => {
    expect(skills.some((s) => s.name === 'change_recipe_ingredients')).toBe(true)
    expect(TOOL_GROUPS.recetas.tools).toContain('change_recipe_ingredients')
  })

  it('what it adds counts as saved in the recipe (allergy check of the turn)', () => {
    const items = savedItemsOf([
      {
        name: 'change_recipe_ingredients',
        input: JSON.stringify({ recipeName: 'Curry de setas', changes: [{ ingredient: 'pechuga de pollo', quantity: 300 }, { ingredient: 'vino', remove: true }] }),
        summary: 'Hecho en los ingredientes de la copia del hogar de "Curry de setas": añadido Pechuga de pollo: 300 g.',
      } as any,
    ])
    expect(items).toEqual([{ donde: 'receta', herramienta: 'change_recipe_ingredients', nombre: 'Curry de setas', ingredientes: ['pechuga de pollo'] }])
  })
})
