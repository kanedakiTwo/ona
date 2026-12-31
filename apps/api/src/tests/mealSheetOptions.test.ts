/**
 * La hoja «···» de una comida (PRO-1175; la de un plato, rehecha según el día
 * el 2026-12-11).
 *
 * - Una comida con un plato (`plateSheetOptions`): qué sale un día que viene,
 *   hoy y un día que pasó, con unas sobras, un táper, una comida ya comida,
 *   el lote del domingo. Un único menú, sin «Más» (2026-12-12). Nunca «Ver
 *   receta» ni el veto.
 * - Los textos: el rojo de no comer en casa y el aviso tras cambiar el plato.
 * - «Que elija Mimoia» con un chip de tipo manda ese tipo a la API.
 * - El bloqueo implícito: elegir a mano deja la comida fijada, y fijar nunca
 *   impide cambiarla (`withLock`, `swapLocks`).
 *
 * El recorrido en el navegador está en apps/web/e2e/meal-sheet-options.spec.ts.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { displaceTargets, isMenuSheetAction, swapLocks, withLock, type MealSlot } from '@ona/shared'
import { poolForSwap, poolOfChipType } from '../services/weekType.js'
import {
  isSingleRecipeMeal,
  mealSheetOptions,
  mealSwapFound,
  mealWhen,
  NO_OTHER_FITS,
  notHomeLabel,
  plateSheetOptions,
  regenerateMealBody,
  sameRecipeName,
  swapNoticeLine,
  swappedRecipe,
  vetoNoticeLabel,
} from '../../../web/src/lib/mealSheet'
import { buildQueryString } from '../../../web/src/lib/recipeQuery'
import { lockIn, moveSlotIn, pickRecipeIn, removeDishIn, removeSlotIn } from '../../../web/src/lib/menuOptimistic'

const WEB = join(__dirname, '../../../web/src')
const read = (f: string) => readFileSync(join(WEB, f), 'utf8')

const lentejas = { kind: 'recipe' as const, recipeId: 'r-lentejas', recipeName: 'Lentejas con verduras' }
const one = (over: Partial<MealSlot> = {}, dish: Record<string, unknown> = {}): MealSlot => ({ dishes: [{ ...lentejas, ...dish }], ...over }) as MealSlot
const plate = (slot: MealSlot, when: 'past' | 'today' | 'future', extra: Record<string, unknown> = {}) =>
  plateSheetOptions({ slot, when, canTaper: false, ...extra })

describe('la hoja de un plato, un día que viene', () => {
  it('arriba «Elegir otro» y «Que elija Mimo»; luego Cuántos sois, Ya lo tengo en casa, Añadir otro plato, No nos gusta y el rojo', () => {
    const o = plate(one(), 'future')
    expect(o.top).toEqual(['elegir_otro', 'que_elija_mimo'])
    expect(o.rows).toEqual(['comensales', 'en_casa', 'anadir_plato', 'no_gusta'])
    expect(o.enCasa).toEqual(['sobras_si'])
    expect(o.notHome).toBe(true)
  })

  it('un único menú: sin «Más», ni «Que no cambie», ni la semana tipo, ni el lote, aunque tocaran', () => {
    const o = plate(one(), 'future', { canSaveToWeekType: true, canBatch: true }) as unknown as Record<string, unknown>
    expect(o.more).toBeUndefined()
    expect(o.rows).toEqual(['comensales', 'en_casa', 'anadir_plato', 'no_gusta'])
    const enLote = plate(one({}, { batchDate: '2026-12-13' }), 'future', { canBatch: true })
    expect(enLote.enCasa).not.toContain('lote_no')
  })

  it('nunca «Ver receta» ni el veto (salen de la hoja)', () => {
    for (const when of ['past', 'today', 'future'] as const) {
      const o = plate(one(), when) as unknown as Record<string, string[]>
      for (const list of [o.top, o.rows]) {
        expect(list).not.toContain('ver_receta')
        expect(list).not.toContain('vetar')
      }
    }
  })

  it('el táper de mañana: «Ya lo tengo en casa» ofrece «Quitar táper»; la tanda de unas sobras no es «Lo tengo hecho»', () => {
    const taper = plate(one({ taper: 1 }, { variant: 'leftover', leftoverOf: { day: 0, meal: 'dinner' } }), 'future', { canTaper: true })
    expect(taper.top).toEqual([])
    expect(taper.enCasa).toEqual(['taper_no'])
    expect(taper.rows).toContain('en_casa')
    const tanda = plate(one(), 'future', { feedsLeftovers: true })
    expect(tanda.enCasa).toEqual([])
    expect(tanda.rows).toEqual(['comensales', 'anadir_plato', 'no_gusta'])
  })

  it('un táper de la nevera o del congelador: ni cambiar ni «No nos gusta»; «No lo tengo hecho» lo devuelve a la compra', () => {
    for (const variant of ['fridge', 'freezer', 'cooked']) {
      const o = plate(one({}, { variant }), 'future')
      expect(o.top, variant).toEqual([])
      expect(o.enCasa, variant).toEqual(['sobras_no'])
      expect(o.rows, variant).not.toContain('no_gusta')
    }
  })
})

describe('la hoja de un plato, hoy', () => {
  it('arriba «Empezar a cocinar» y «Ya la hemos hecho»; luego Cambiar, Cuántos sois, Ya lo tengo en casa, Añadir otro plato, No nos gusta y el rojo', () => {
    const o = plate(one(), 'today')
    expect(o.top).toEqual(['cocinar', 'cocinada'])
    expect(o.rows).toEqual(['cambiar', 'comensales', 'en_casa', 'anadir_plato', 'no_gusta'])
    expect(o.notHome).toBe(true)
  })

  it('ya comida: «No la hemos hecho» y sin «Empezar a cocinar»', () => {
    expect(plate(one({ eaten: true }), 'today').top).toEqual(['desmarcar_cocinada'])
  })

  it('unas sobras, un táper o el del lote del domingo: sin «Empezar a cocinar» ni «Cambiar»', () => {
    const sobras = plate(one({}, { variant: 'leftover', leftoverOf: { day: 0, meal: 'dinner' } }), 'today')
    expect(sobras.top).toEqual(['cocinada'])
    expect(sobras.rows).toEqual(['comensales', 'anadir_plato'])
    expect(plate(one({}, { variant: 'freezer' }), 'today').top).toEqual(['cocinada'])
    // Del lote: ya lo cocinó el domingo, pero aún se puede cambiar.
    const lote = plate(one({}, { batchDate: '2026-12-13' }), 'today')
    expect(lote.top).toEqual(['cocinada'])
    expect(lote.rows).toContain('cambiar')
  })
})

describe('la hoja de un plato, un día que pasó', () => {
  it('«¿Qué tal fue?»: «La cocinamos» y «Comimos otra cosa»; debajo, «Repetirla pronto»; nada más', () => {
    for (const slot of [one(), one({ eaten: true })]) {
      const o = plate(slot, 'past')
      expect(o.top).toEqual(['cocinamos', 'otra_cosa'])
      expect(o.rows).toEqual(['repetir'])
      expect(o.notHome).toBe(false)
    }
  })
})

describe('qué hoja abre cada comida', () => {
  it('una receta sola es la hoja de un plato; varios platos, una nota o nada, no', () => {
    expect(isSingleRecipeMeal(one())).toBe(true)
    expect(isSingleRecipeMeal({ dishes: [lentejas, { ...lentejas, recipeId: 'r2' }] } as MealSlot)).toBe(false)
    expect(isSingleRecipeMeal({ dishes: [{ kind: 'note', text: 'Pizza' }] } as MealSlot)).toBe(false)
    expect(isSingleRecipeMeal({ dishes: [] } as MealSlot)).toBe(false)
  })

  it('un hueco vacío (la web le pinta «Sin plato todavía» desde PRO-1177): sin «Fijar»', () => {
    const o = mealSheetOptions({ slot: { dishes: [] } as MealSlot, when: 'future', canTaper: false })
    expect(o.first).toEqual(['anadir_plato', 'mas_opciones', 'quitar_comida'])
    expect(o.more).toEqual(['comensales'])
  })

  it('mealWhen: semana pasada, esta (antes, hoy, después) y futura', () => {
    expect(mealWhen(-1, 6, -1)).toBe('past')
    expect(mealWhen(0, 1, 3)).toBe('past')
    expect(mealWhen(0, 3, 3)).toBe('today')
    expect(mealWhen(0, 4, 3)).toBe('future')
    expect(mealWhen(2, 0, -1)).toBe('future')
  })
})

describe('los textos de la hoja de un plato', () => {
  it('el rojo de no comer en casa, según la comida', () => {
    expect(notHomeLabel('dinner')).toBe('Esta noche no cenamos en casa')
    expect(notHomeLabel('lunch')).toBe('Hoy no comemos en casa')
    expect(notHomeLabel('breakfast')).toBe('Hoy no desayunamos en casa')
    expect(notHomeLabel('snack')).toBe('Hoy no merendamos en casa')
  })

  it('el aviso tras cambiar: «Cambiado: … en lugar de ….» y el veto con el nombre del de antes', () => {
    expect(swapNoticeLine('Crema de calabaza', 'Lentejas con verduras')).toBe('Cambiado: Crema de calabaza en lugar de Lentejas con verduras.')
    expect(vetoNoticeLabel('Lentejas con verduras')).toBe('Que Lentejas con verduras no vuelva esta semana')
  })

  it('PRO-1571: con el mismo nombre, el aviso distingue tu versión de la original y no ofrece el veto', () => {
    const tortilla = 'Tortilla de champiñones y cebolla'
    expect(swapNoticeLine(tortilla, tortilla, true)).toBe(`Cambiado: tu versión de ${tortilla} en lugar de la original.`)
    expect(swapNoticeLine(tortilla, 'tortilla de champinones  y cebolla')).toBe(`Cambiado: tu versión de ${tortilla} en lugar de la original.`)
    expect(swapNoticeLine(tortilla, tortilla, false)).toBe(`Cambiado: la original de ${tortilla} en lugar de tu versión.`)
    expect(sameRecipeName('Tortilla', 'Crema')).toBe(false)
    const sheet = read('components/menu/MealOptions.tsx')
    expect(sheet).toMatch(/handlers\.vetoWeek && !sameDish/)
    expect(sheet).toMatch(/mine: !!picked\.authorId/)
  })

  it('swappedRecipe lee la receta nueva de la respuesta; sin días (sin conexión) o sin receta, nada', () => {
    const week = (slot: MealSlot | undefined) => ({ id: 'm1', days: [{}, { dinner: slot }, {}, {}, {}, {}, {}] })
    expect(swappedRecipe(week(one({}, { recipeId: 'r-crema', recipeName: 'Crema' })), 1, 'dinner')).toEqual({ recipeId: 'r-crema', recipeName: 'Crema' })
    expect(swappedRecipe({ offline: true }, 1, 'dinner')).toBeNull()
    expect(swappedRecipe(week({ dishes: [{ kind: 'note', text: 'Pizza' }] } as MealSlot), 1, 'dinner')).toBeNull()
  })

  it('las opciones nuevas se cuentan en la hoja `comida` (/admin/usage las suma)', () => {
    for (const a of ['cambiar', 'cocinar', 'cocinamos', 'otra_cosa', 'repetir', 'no_gusta', 'deshacer', 'veto_aviso']) {
      expect(isMenuSheetAction('comida', a), a).toBe(true)
    }
    // Lo de siempre sigue contando igual.
    for (const a of ['elegir_receta', 'cambiar_azar', 'ya_hecho', 'mas_opciones', 'quitar_comida', 'cocinada', 'fijar', 'semana_tipo']) {
      expect(isMenuSheetAction('comida', a), a).toBe(true)
    }
  })
})

describe('la hoja en el código', () => {
  const sheet = read('components/menu/MealOptions.tsx')

  it('una comida que no cambia al rehacer la semana no deja nada gris', () => {
    // Las opciones ni reciben el candado; y la hoja no desactiva nada por él.
    expect(sheet).not.toMatch(/disabled=\{locked|lockedHint|Desfíjala/)
  })

  it('«Cambiar al azar», «Tipo de comida», «Ver receta» y el veto de la comida ya no están en la hoja de un plato', () => {
    expect(sheet).not.toMatch(/Cambiar al azar/)
    expect(sheet).not.toMatch(/Tipo de comida/)
    expect(sheet).not.toMatch(/PinTypeSheet|pinnedType/)
    expect(sheet).not.toMatch(/label="No la pongas más esta semana"/)
    expect(sheet).not.toMatch(/handlers\.ban\(/)
    expect(sheet).toMatch(/label="Elegir otro"/)
    expect(sheet).toMatch(/"Que elija Mimo"/)
    expect(sheet).toMatch(/label="Ya lo tengo en casa"/)
    expect(sheet).toMatch(/Cuántos sois/)
    expect(sheet).not.toMatch(/label="Más"/)
    expect(sheet).toMatch(/label="Añadir otro plato"/)
    expect(sheet).toMatch(/label="Empezar a cocinar"/)
    expect(sheet).toMatch(/¿Qué tal fue\?/)
    expect(sheet).toMatch(/label="No nos gusta esta receta"/)
  })

  it('«No nos gusta» guarda el «No es para nosotros» del hogar; «Repetirla pronto», las 5 estrellas', () => {
    expect(sheet).toMatch(/postRepertoireAnswer\(first\.recipeId, "notForUs", "menu"\)/)
    expect(sheet).toMatch(/\/notes`, \{ rating: 5, from: "que_tal" \}/)
  })

  it('tras cambiar el plato, el aviso con «Deshacer» y el veto de la semana', () => {
    expect(sheet).toMatch(/showMenuNotice\(swapNoticeLine\(/)
    expect(sheet).toMatch(/label: "Deshacer"/)
    expect(sheet).toMatch(/handlers\.vetoWeek\?\.\(before\.recipeId\)/)
    const page = readFileSync(join(WEB, 'app/menu/page.tsx'), 'utf8')
    expect(page).toMatch(/vetoWeek: \(recipeId\) =>/)
    expect(page).toMatch(/setLocked: \(locked\) =>/)
  })

  it('«Que elija Mimoia» vive en el buscador, con los chips de tipo', () => {
    const picker = read('components/menu/RecipePickerSheet.tsx')
    expect(picker).toMatch(/Que elija Mimoia/)
    expect(picker).toMatch(/DISH_TYPES\.map/)
    expect(picker).toMatch(/onPickAuto\(dishType\)/)
    expect(sheet).toMatch(/onPickAuto=\{async \(dishType\) =>/)
    expect(sheet).toMatch(/handlers\.regenerate\(dishType\)/)
  })
})
describe('«Que elija Mimo» (antes «Cámbialo por otro»): un toque y Mimoia pone otra', () => {
  const week = (slot: MealSlot | undefined) => ({ id: 'm1', days: [{}, { dinner: slot }, {}, {}, {}, {}, {}] })
  it('cambia si la ruta devuelve otra receta en esa comida', () => {
    expect(mealSwapFound(one(), week(one({}, { recipeId: 'r-crema', recipeName: 'Crema' })), 1, 'dinner')).toBe(true)
  })
  it('nada encaja: la ruta deja la misma receta, y entonces se abre el buscador', () => {
    expect(mealSwapFound(one(), week(one()), 1, 'dinner')).toBe(false)
    expect(mealSwapFound(one(), week(undefined), 1, 'dinner')).toBe(false)
    expect(NO_OTHER_FITS).toBe('No encuentro otro que encaje. Elige tú:')
  })
  it('sin conexión (queda en cola, sin días): no se dice que no hay', () => {
    expect(mealSwapFound(one(), { offline: true }, 1, 'dinner')).toBe(true)
  })
  it('la hoja llama a «Que elija Mimoia» sin chip y cuenta como `cambiar_azar`; sin nada, abre el buscador con el aviso', () => {
    const sheet = read('components/menu/MealOptions.tsx')
    expect(sheet).toMatch(/handlers\.regenerate\(null\)/)
    expect(sheet).toMatch(/handlers\.regenerateDish\(dishAt, null\)/)
    expect(sheet).toMatch(/action="cambiar_azar"/)
    expect(sheet).toMatch(/openPicker\("picker", NO_OTHER_FITS\)/)
    expect(sheet).toMatch(/openPicker\("dishPicker", NO_OTHER_FITS\)/)
  })
})

describe('PRO-1175 · «Que elija Mimoia» con un chip manda el tipo', () => {
  it('con el chip «Cremas y sopas», el PUT lleva dishType', () => {
    expect(regenerateMealBody({ dishType: 'cremas-sopas' })).toEqual({ dishType: 'cremas-sopas' })
  })
  it('sin chip, el PUT va sin cuerpo (Mimoia elige libre); una receta elegida va como siempre', () => {
    expect(regenerateMealBody({})).toBeUndefined()
    expect(regenerateMealBody({ dishType: null })).toBeUndefined()
    expect(regenerateMealBody({ recipeId: 'r1', from: 'receta' })).toEqual({ recipeId: 'r1', from: 'receta' })
    expect(regenerateMealBody({ recipeId: 'r1', dishType: 'pasta' })).toEqual({ recipeId: 'r1' })
  })
  it('el chip filtra la lista del buscador: GET /recipes?fitsMe=1&dishType=…', () => {
    expect(buildQueryString({ perPage: 100, fitsMe: true, dishType: 'legumbres' })).toBe('?perPage=100&fitsMe=1&dishType=legumbres')
  })
  it('Mimoia elige solo recetas de ese tipo, nunca la que ya está; sin ninguna, la ruta da 409', () => {
    const pool = [
      { id: 'lentejas', dishTypes: ['legumbres', 'guisos'] },
      { id: 'falafel', dishTypes: ['legumbres'] },
      { id: 'crema', dishTypes: ['cremas-sopas'] },
      { id: 'sin-tipo', dishTypes: null },
    ]
    expect(poolOfChipType(pool, 'legumbres', 'lentejas').map((r) => r.id)).toEqual(['falafel'])
    expect(poolOfChipType(pool, 'legumbres', null).map((r) => r.id)).toEqual(['lentejas', 'falafel'])
    // Ninguna de ese tipo: vacío (no «cualquier receta», como hace la semana tipo).
    expect(poolOfChipType(pool, 'pizza', null)).toEqual([])
    expect(poolOfChipType(pool, 'cremas-sopas', 'crema')).toEqual([])
  })
  it('«Que elija Mimoia» sin chip, «Cambiar» y Mimo: nunca devuelve el plato que ya está (2026-12-03)', () => {
    const pool = [
      { id: 'lentejas', dishTypes: ['legumbres', 'guisos'] },
      { id: 'falafel', dishTypes: ['legumbres'] },
      { id: 'crema', dishTypes: ['cremas-sopas'] },
    ]
    // Sin tipo: cualquiera menos la que está.
    expect(poolForSwap(pool, null, ['lentejas']).map((r) => r.id)).toEqual(['falafel', 'crema'])
    // Con el tipo de la semana tipo: otra de ese tipo.
    expect(poolForSwap(pool, 'legumbres', ['lentejas']).map((r) => r.id)).toEqual(['falafel'])
    // La única de su tipo: nada (la comida se queda como está, no cambia de tipo).
    expect(poolForSwap(pool, 'cremas-sopas', ['crema'])).toEqual([])
    // Una comida de varios platos (Mimo): ninguno de los que tiene.
    expect(poolForSwap(pool, null, ['lentejas', 'crema']).map((r) => r.id)).toEqual(['falafel'])
  })
  it('la ruta lee el tipo del cuerpo y la lista lo filtra', () => {
    const routes = readFileSync(join(__dirname, '../routes/menus.ts'), 'utf8')
    expect(routes).toMatch(/isDishType\(req\.body\?\.dishType\)/)
    expect(routes).toMatch(/NO_RECIPE_OF_TYPE/)
    const recipes = readFileSync(join(__dirname, '../routes/recipes.ts'), 'utf8')
    expect(recipes).toMatch(/arrayContains\(recipes\.dishTypes, \[dishType\]\)/)
  })
})

describe('PRO-1175 · bloqueo implícito', () => {
  it('withLock pone y quita sin tocar lo demás', () => {
    const l = withLock({ '1': { dinner: true } }, 2, 'lunch', true)
    expect(l).toEqual({ '1': { dinner: true }, '2': { lunch: true } })
    expect(withLock(l, 1, 'dinner', false)).toEqual({ '2': { lunch: true } })
    expect(withLock(null, 0, 'lunch', false)).toEqual({})
  })

  it('swapLocks: al arrastrar, el candado va con la comida', () => {
    expect(swapLocks({ '0': { lunch: true } }, { day: 0, meal: 'lunch' }, { day: 3, meal: 'dinner' })).toEqual({ '3': { dinner: true } })
    expect(swapLocks({ '0': { lunch: true }, '3': { dinner: true } }, { day: 0, meal: 'lunch' }, { day: 3, meal: 'dinner' })).toEqual({
      '0': { lunch: true },
      '3': { dinner: true },
    })
  })

  it('en pantalla: elegir a mano fija; quitar la comida le quita el candado; arrastrar lo lleva', () => {
    const week = { id: 'm1', days: [{ lunch: one() }, { dinner: one() }, {}, {}, {}, {}, {}], locked: {} }
    const picked = lockIn(pickRecipeIn(week, 1, 'dinner', { id: 'r-crema', name: 'Crema de calabaza' }), 1, 'dinner', true)
    expect(picked.locked).toEqual({ '1': { dinner: true } })
    expect(removeSlotIn(picked, 1, 'dinner').locked).toEqual({})
    expect(moveSlotIn(picked, { day: 1, meal: 'dinner' }, { day: 2, meal: 'dinner' }).locked).toEqual({ '2': { dinner: true } })
    // Quitar el último plato también le quita el candado; con platos, se queda.
    expect(removeDishIn(picked, 1, 'dinner', 0).locked).toEqual({})
    const two = lockIn({ ...week, days: [{}, { dinner: { dishes: [lentejas, { kind: 'note', text: 'Pan' }] } }, {}, {}, {}, {}, {}] } as never, 1, 'dinner', true)
    expect(removeDishIn(two, 1, 'dinner', 1).locked).toEqual({ '1': { dinner: true } })
  })

  it('«Cocinar ahora» puede pasar el plato a un día con esa comida fijada; un día sin cocinar, no', () => {
    const days = [{ lunch: { dishes: [lentejas] } }, { lunch: { dishes: [lentejas] } }, {}, {}, {}, {}, {}] as never
    const t = displaceTargets(days, 0, 'lunch', [2])
    expect(t[0]).toMatchObject({ day: 1, disabled: false })
    expect(t[1]).toMatchObject({ day: 2, disabled: true })
  })

  it('las rutas del menú no rechazan una comida fijada (el recorrido real, en mealLockRoute.smoke.ts)', () => {
    const routes = readFileSync(join(__dirname, '../routes/menus.ts'), 'utf8')
    expect(routes).not.toMatch(/Meal slot is locked|Cannot move a locked slot/)
  })
})
