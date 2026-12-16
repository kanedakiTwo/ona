/**
 * La mesa de la Yaya (D-1045): the label buttons of her card
 * (apps/web/src/lib/mesa.ts) and the page's place in the app shell
 * (bare: no tab bar, no sidebar, no Mimo; but only with an account).
 */
import { describe, expect, it } from 'vitest'
import { cycleMeal, mealChipLabel, mesaTags, reviewerHome, timeLine, toggleSeason } from '../../../web/src/lib/mesa'
import { isBareRoute, needsAccount } from '../../../web/src/lib/routeAccess'

describe('los botones de «¿Cuándo?»', () => {
  it('no → sí → si acaso → no', () => {
    const a = cycleMeal({ lunch: 'perfect' }, 'dinner')
    expect(a).toEqual({ lunch: 'perfect', dinner: 'perfect' })
    const b = cycleMeal(a!, 'dinner')
    expect(b).toEqual({ lunch: 'perfect', dinner: 'mid' })
    expect(mealChipLabel('dinner', b!.dinner)).toBe('Cena, si acaso')
    expect(cycleMeal(b!, 'dinner')).toEqual({ lunch: 'perfect' })
  })

  it('never leaves the recipe without any meal', () => {
    expect(cycleMeal({ lunch: 'mid' }, 'lunch')).toBeNull()
  })
})

describe('los botones de temporada', () => {
  it('in or out, never none', () => {
    expect(toggleSeason({ winter: 'perfect' }, 'autumn')).toEqual({ winter: 'perfect', autumn: 'perfect' })
    expect(toggleSeason({ winter: 'perfect' }, 'winter')).toBeNull()
  })
})

describe('el tiempo, en una línea', () => {
  it('says what there is', () => {
    expect(timeLine({ activeTime: 18, totalTime: 50 })).toBe('18 min de trabajo · 50 min en total')
    expect(timeLine({ activeTime: null, totalTime: 50 })).toBe('50 min en total')
    expect(timeLine({ activeTime: null, totalTime: null })).toBeNull()
  })

  it('in hours past the hour, like the recipe page (not «188 en total»)', () => {
    expect(timeLine({ activeTime: 16, totalTime: 188 })).toBe('16 min de trabajo · 3 h 8 min en total')
    expect(timeLine({ activeTime: 30, totalTime: 120 })).toBe('30 min de trabajo · 2 h en total')
  })
})

describe('sus etiquetas', () => {
  it('only the free ones, never the meal or season words in English', () => {
    expect(mesaTags({ tags: ['lunch', 'dinner', 'contundente', 'Winter', 'easy'] })).toEqual(['contundente'])
    expect(mesaTags({ tags: [] })).toEqual([])
  })
})

describe('a dónde llega la revisora', () => {
  it('to her mesa, from the login, the sign-up and the home-screen icon; everyone else, where they went', () => {
    expect(reviewerHome('reviewer')).toBe('/mesa')
    expect(reviewerHome('admin')).toBeNull()
    expect(reviewerHome('user')).toBeNull()
    expect(reviewerHome(undefined)).toBeNull()
  })
})

describe('/mesa en la app', () => {
  it('full screen, but only with an account', () => {
    expect(isBareRoute('/mesa')).toBe(true)
    expect(needsAccount('/mesa')).toBe(true)
  })
})
