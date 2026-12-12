/**
 * PRO-1114 — «Receta rápida»: the summary line of «Más opciones» and the
 * «Lista. He puesto…» strip of the ficha (apps/web/src/lib/recipeQuickSummary.ts).
 */
import { describe, expect, it } from 'vitest'
import { createdStripText, joinEs, moreOptionsSummary, seasonsText } from '../../../web/src/lib/recipeQuickSummary'

describe('moreOptionsSummary', () => {
  it('what /recipes/new fills in by itself', () => {
    expect(
      moreOptionsSummary({
        servings: 2,
        prepTime: '',
        cookTime: '',
        meals: ['dinner', 'lunch'],
        seasons: ['spring', 'summer', 'autumn', 'winter'],
        photo: 'ai',
      }),
    ).toBe('2 raciones · tiempo de los pasos · comida y cena · todo el año · foto con IA')
  })

  it('the times given, one ración, some seasons and the own photo', () => {
    expect(
      moreOptionsSummary({ servings: 1, prepTime: 10, cookTime: 25, meals: ['lunch'], seasons: ['winter', 'autumn'], photo: 'own' }),
    ).toBe('1 ración · ~35 min · comida · otoño y invierno · tu foto')
  })
})

describe('seasonsText', () => {
  it('none or all four is «todo el año»', () => {
    expect(seasonsText([])).toBe('todo el año')
    expect(seasonsText(['winter', 'spring', 'summer', 'autumn'])).toBe('todo el año')
    expect(seasonsText(['summer'])).toBe('verano')
  })
})

describe('createdStripText', () => {
  it('servings, minutes, meals and seasons', () => {
    expect(
      createdStripText({ servings: 2, totalTime: 35, meals: ['lunch', 'dinner'], seasons: ['spring', 'summer', 'autumn', 'winter'] }),
    ).toBe('Lista. He puesto 2 raciones, unos 35 min, comida y cena y todo el año.')
  })

  it('without minutes it leaves them out', () => {
    expect(createdStripText({ servings: 4, totalTime: null, meals: ['dinner'], seasons: [] })).toBe(
      'Lista. He puesto 4 raciones, cena y todo el año.',
    )
  })
})

describe('joinEs', () => {
  it('joins with commas and «y»', () => {
    expect(joinEs([])).toBe('')
    expect(joinEs(['a'])).toBe('a')
    expect(joinEs(['a', 'b', 'c'])).toBe('a, b y c')
  })
})
