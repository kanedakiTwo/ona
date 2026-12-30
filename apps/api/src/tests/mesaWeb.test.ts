/**
 * La mesa de la Yaya (D-1045): the label buttons of her card
 * (apps/web/src/lib/mesa.ts) and the page's place in the app shell
 * (bare: no tab bar, no sidebar, no Mimo; but only with an account).
 */
import { describe, expect, it } from 'vitest'
import { cycleMeal, joinDictado, landingAfterLogin, mealChipLabel, mesaCopy, mesaPosition, mesaTags, reviewerHome, revisionOnLaunch, showsRevisionTab, timeLine, toggleReason, toggleSeason } from '../../../web/src/lib/mesa'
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
    // 17-dic: /revision, the name she reads, is the same page.
    expect(isBareRoute('/revision')).toBe(true)
    expect(needsAccount('/revision')).toBe(true)
  })
})

describe('tras su primera sesión en el iPad (17-dic)', () => {
  it('the icon opens /menu and asks her to log in with next=/menu: she lands in her review; any other next is kept', () => {
    expect(landingAfterLogin('/menu', 'reviewer')).toBe('/mesa')
    expect(landingAfterLogin('/menu?semana=2', 'reviewer')).toBe('/mesa')
    expect(landingAfterLogin(null, 'reviewer')).toBe('/mesa')
    expect(landingAfterLogin('/recipes/abc', 'reviewer')).toBe('/recipes/abc')
    expect(landingAfterLogin('/menu', 'user')).toBe('/menu')
    expect(landingAfterLogin(null, 'user')).toBe('/menu')
    expect(landingAfterLogin('/shopping', 'admin')).toBe('/shopping')
  })

  it('the first /menu of each launch goes to her review; after that, «Menú» stays on the menu', () => {
    expect(revisionOnLaunch('reviewer', false)).toBe(true)
    expect(revisionOnLaunch('reviewer', true)).toBe(false)
    expect(revisionOnLaunch('user', false)).toBe(false)
    expect(revisionOnLaunch('admin', false)).toBe(false)
  })

  it('«Revisión» in the menu only for the revisora', () => {
    expect(showsRevisionTab('reviewer')).toBe(true)
    expect(showsRevisionTab('admin')).toBe(false)
    expect(showsRevisionTab('user')).toBe(false)
    expect(showsRevisionTab(undefined)).toBe(false)
  })

  it('«¿Por qué no?» takes several reasons, kept in the order of the list', () => {
    expect(toggleReason([], 'repetida')).toEqual(['repetida'])
    expect(toggleReason(['repetida'], 'complicada')).toEqual(['complicada', 'repetida'])
    expect(toggleReason(['complicada', 'repetida'], 'complicada')).toEqual(['repetida'])
  })

  it('what she dictates goes after what she wrote', () => {
    expect(joinDictado('', '  menos sal ')).toBe('menos sal')
    expect(joinDictado('Le falta ajo.', 'Y menos sal')).toBe('Le falta ajo. Y menos sal')
    expect(joinDictado('algo', '   ')).toBe('algo')
  })
})

describe('D-1065 · lo que dicen la tarjeta y los botones', () => {
  it('a new one is published by «Sí, vale»; one already published stays with «Está bien»', () => {
    expect(mesaCopy('nueva')).toMatchObject({ yes: 'Sí, vale', no: 'No', badge: 'Nueva · todavía no la ve nadie' })
    expect(mesaCopy('publicada')).toMatchObject({ yes: 'Está bien', no: 'Hay que mirarla', badge: 'Ya publicada · la ven las casas', dialogTitle: '¿Qué le pasa?' })
    expect(mesaCopy('nueva').yesDone('Pisto', true)).toBe('«Pisto» saldrá en cuanto tenga su foto.')
    expect(mesaCopy('publicada').yesDone('Pisto')).toBe('«Pisto» se queda como está. Gracias.')
  })

  it('where she is: in the sitting and, while some are left, in the catalogue', () => {
    expect(mesaPosition(3, 10, { hechas: 120, total: 516 })).toBe('Receta 3 de 10 · llevas 120 de 516 del catálogo')
    expect(mesaPosition(1, 6, { hechas: 516, total: 516 })).toBe('Receta 1 de 6')
    expect(mesaPosition(1, 6, undefined)).toBe('Receta 1 de 6')
  })
})
