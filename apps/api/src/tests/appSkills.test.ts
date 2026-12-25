/**
 * UI-parity skills (appSkills.ts): each maps a chat request onto the same
 * REST calls the web app makes. A fake AppApi records calls and serves canned
 * responses, so these pin the exact endpoint + body per skill.
 */
import { describe, it, expect, vi } from 'vitest'

// PRO-74: add_dish may create a household recipe (DB) — stubbed here.
vi.mock('../services/recipeImport.js', () => ({
  createRecipeFromParts: vi.fn(async (parts: { name: string }) => ({ recipeId: 'r-created', name: parts.name, warnings: [] })),
}))
// PRO-1476: the allergy check reads the DB (tested in assistant-skills.test.ts); none by default.
vi.mock('../services/assistant/restrictionConflicts.js', () => ({ restrictionConflicts: vi.fn(async () => []) }))
import { computeListTotal } from '../services/shoppingList.js'
import { appSkills, bestMatch, shoppingListSummary, weekNeeds, toBuyable, applyTemplateChange, normalize, findSameProduct, namesSameDish } from '../services/assistant/appSkills.js'
import { sumDinersByRecipe, withLeftoverBatches } from '../services/shoppingList.js'
import { MIMO_EVAL_CASES, mimoReplyProblems } from '../services/assistant/mimoEvalCases.js'
import { toolMadeChange } from '../services/assistant/claims.js'
import type { DayMenu, Dish } from '@ona/shared'
import { AppApiError, type AppApi } from '../services/assistant/appApi.js'
import { madridWeekStart } from '../services/madridTime.js'
import { buildSystemParts } from '../services/assistant/systemPrompt.js'
import { fullWeekTypeDays, updateProfileSchema } from '@ona/shared'
import { compileRestrictions, violatesRestrictions } from '../services/dietaryRestrictions.js'

const get = (name: string) => {
  const s = appSkills.find((x) => x.name === name)
  if (!s) throw new Error(`skill ${name} missing`)
  return s
}

const MENU = {
  id: 'm1',
  days: [
    { lunch: { dishes: [{ kind: 'recipe', recipeId: 'r-lent', recipeName: 'Lentejas estofadas' }, { kind: 'recipe', recipeId: 'r-ens', recipeName: 'Ensalada verde' }] } },
    {},
    {},
    { lunch: { dishes: [{ kind: 'recipe', recipeId: 'r-cal', recipeName: 'Crema de calabaza' }] } },
    {},
    { dinner: { dishes: [{ kind: 'recipe', recipeId: 'r-gr', recipeName: 'Ensalada griega' }] } },
    {},
  ],
}

function fakeApi(routes: Record<string, unknown | ((body: any) => unknown)> = {}) {
  const calls: { method: string; path: string; body?: any }[] = []
  const api: AppApi = async (method, path, body) => {
    calls.push({ method, path, body })
    const key = `${method} ${path.split('?')[0]}`
    for (const [pattern, value] of Object.entries(routes)) {
      if (pattern === key || (pattern.endsWith('*') && key.startsWith(pattern.slice(0, -1)))) {
        if (value instanceof Error) throw value
        return (typeof value === 'function' ? (value as any)(body, path) : value) as any
      }
    }
    if (method === 'GET' && path.startsWith('/menu/u1/')) return MENU as any
    return {} as any
  }
  return { api, calls }
}
const ctx = (api: AppApi) => ({ userId: 'u1', db: null, api })
const writes = (calls: { method: string }[]) => calls.filter((c) => c.method !== 'GET')

describe('pure helpers', () => {
  it('bestMatch prefers exact > prefix > contains > token overlap, and rejects junk', () => {
    const items = ['Lentejas estofadas', 'Lentejas con chorizo', 'Crema de calabaza']
    expect(bestMatch(items, 'lentejas estofadas', (x) => x)).toBe('Lentejas estofadas')
    expect(bestMatch(items, 'crema', (x) => x)).toBe('Crema de calabaza')
    expect(bestMatch(items, 'lentejas chorizo', (x) => x)).toBe('Lentejas con chorizo')
    expect(bestMatch(items, 'paella', (x) => x)).toBeNull()
    expect(normalize('  Ensalada  Griega ')).toBe('ensalada griega')
  })

  it('searchWords expands everyday dish words to how recipes are named', async () => {
    const { searchWords } = await import('../services/assistant/appSkills.js')
    const w = searchWords('un filete de carne de vaca')
    expect(w).toEqual(expect.arrayContaining(['filete', 'vaca', 'ternera', 'entrecot']))
    expect(w).not.toContain('de')
  })

  it('toBuyable maps everyday units to what the list accepts', () => {
    expect(toBuyable(2, 'litros')).toEqual({ quantity: 2000, unit: 'ml' })
    expect(toBuyable(1, 'kg')).toEqual({ quantity: 1000, unit: 'g' })
    expect(toBuyable(6)).toEqual({ quantity: 6, unit: 'u' })
    expect(toBuyable(2, 'paquetes')).toEqual({ suffix: '2 paquetes' })
    expect(toBuyable(undefined, 'g')).toEqual({})
  })

  it('applyTemplateChange edits diners per day/meal and dish counts, keeping the rest', () => {
    const t = applyTemplateChange(
      { physical: { age: 42 }, mealTemplate: { lunes: { almuerzo: 2, cena: 2 } } },
      { days: [0, 1], meal: 'lunch', diners: 0, dishes: 2 },
    )
    expect(t.physical).toEqual({ age: 42 })
    expect(t.mealTemplate.lunes).toEqual({ almuerzo: 0, cena: 2 })
    expect(t.mealTemplate.martes).toEqual({ almuerzo: 0 })
    expect(t.mealDishCounts).toEqual({ lunch: 2 })
  })
})

describe('menu skills', () => {
  it("set_meal_note replaces a slot's dishes with a note (\"el sábado cenamos fuera\")", async () => {
    const f = fakeApi()
    const r = await get('set_meal_note').handler({ dayIndex: 5, meal: 'dinner', text: 'Cenamos fuera' }, ctx(f.api))
    expect(f.calls[0]).toEqual({ method: 'GET', path: `/menu/u1/${madridWeekStart()}`, body: undefined })
    expect(writes(f.calls)).toEqual([
      { method: 'DELETE', path: '/menu/m1/day/5/meal/dinner', body: undefined },
      { method: 'POST', path: '/menu/m1/day/5/meal/dinner/dish', body: { kind: 'note', text: 'Cenamos fuera' } },
    ])
    expect(r.summary).toMatch(/^Hecho: la cena del sábado \d+ de \w+ queda como "Cenamos fuera"/)
  })

  it('set_meal_note on next week reads next Monday and can keep dishes', async () => {
    const f = fakeApi()
    await get('set_meal_note').handler({ dayIndex: 5, meal: 'dinner', text: 'Pizza', keepDishes: true, nextWeek: true }, ctx(f.api))
    expect(f.calls[0].path).toBe(`/menu/u1/${madridWeekStart(new Date(), 1)}`)
    expect(writes(f.calls)).toEqual([{ method: 'POST', path: '/menu/m1/day/5/meal/dinner/dish', body: { kind: 'note', text: 'Pizza' } }])
  })

  it('says there is no menu instead of silently doing nothing', async () => {
    const f = fakeApi({ 'GET /menu/*': new AppApiError(404, 'Menu not found') })
    const r = await get('clear_meal').handler({ dayIndex: 1, meal: 'lunch' }, ctx(f.api))
    expect(r.summary).toMatch(/No hay menú para la semana del lunes \d+ de \w+; no he cambiado nada/)
    expect(writes(f.calls)).toEqual([])
  })

  it('validates day and meal', async () => {
    const f = fakeApi()
    expect((await get('clear_meal').handler({ dayIndex: 9, meal: 'lunch' }, ctx(f.api))).summary).toMatch(/dayIndex/)
    expect((await get('clear_meal').handler({ day: 'el día de la marmota', meal: 'lunch' }, ctx(f.api))).summary).toMatch(/No sé qué día/)
    expect((await get('clear_meal').handler({ dayIndex: 1, meal: 'brunch' }, ctx(f.api))).summary).toMatch(/meal/)
  })

  it('set_day_skipped skips and unskips', async () => {
    const f = fakeApi()
    await get('set_day_skipped').handler({ dayIndex: 6 }, ctx(f.api))
    await get('set_day_skipped').handler({ dayIndex: 6, skipped: false }, ctx(f.api))
    expect(writes(f.calls)).toEqual([
      { method: 'POST', path: '/menu/m1/day/6/skip', body: undefined },
      { method: 'DELETE', path: '/menu/m1/day/6/skip', body: undefined },
    ])
  })

  it('add_dish puts a dish that is not in the catalogue as a note (no blocking "¿la creo?")', async () => {
    const f = fakeApi({ 'GET /recipes': [] })
    const r = await get('add_dish').handler({ dayIndex: 0, meal: 'lunch', recipeName: 'pizza casera' }, ctx(f.api))
    expect(writes(f.calls)).toEqual([{ method: 'POST', path: '/menu/m1/day/0/meal/lunch/dish', body: { kind: 'note', text: 'Pizza casera' } }])
    expect(r.uiHint).toBe('menu')
    expect(r.summary).toContain('como nota')
    expect(r.summary).toContain('newRecipe')
  })

  it('add_dish with newRecipe creates the household recipe and replaces an earlier note of the same dish (PRO-74)', async () => {
    const { createRecipeFromParts } = await import('../services/recipeImport.js')
    vi.mocked(createRecipeFromParts).mockResolvedValueOnce({ recipeId: 'r-pizza', name: 'Pizza casera', warnings: [] })
    const withNote = {
      ...MENU,
      days: MENU.days.map((d, i) =>
        i === 4 ? { dinner: { dishes: [{ kind: 'recipe', recipeId: 'r-ter', recipeName: 'Ternera con pimientos' }, { kind: 'note', text: 'Pizza casera' }] } } : d,
      ),
    }
    const f = fakeApi({ 'GET /recipes': [], 'GET /menu/u1/*': withNote })
    const r = await get('add_dish').handler(
      { dayIndex: 4, meal: 'dinner', recipeName: 'pizza casera', newRecipe: { ingredients: [{ name: 'harina', quantity: 500, unit: 'g' }] } },
      ctx(f.api),
    )
    expect(writes(f.calls)).toEqual([
      { method: 'DELETE', path: '/menu/m1/day/4/meal/dinner/dish/1', body: undefined },
      { method: 'POST', path: '/menu/m1/day/4/meal/dinner/dish', body: { kind: 'recipe', recipeId: 'r-pizza' } },
    ])
    expect(r.summary).toContain('receta del hogar')
  })

  // PRO-1476: as swap_meal, a recipe that breaks an allergy is not added without confirmation.
  it('add_dish never adds a recipe that breaks an allergy until the user confirms, created by Mimo or not', async () => {
    const { restrictionConflicts } = await import('../services/assistant/restrictionConflicts.js')
    vi.mocked(restrictionConflicts).mockResolvedValueOnce(['sin gluten'])
    const f = fakeApi({ 'GET /recipes': [{ id: 'r-katsu', name: 'Pollo katsu' }] })
    const r = await get('add_dish').handler({ dayIndex: 3, meal: 'dinner', recipeName: 'pollo katsu' }, ctx(f.api))
    expect(writes(f.calls)).toEqual([])
    expect(r.uiHint).toBe('text')
    expect(r.summary).toMatch(/No he añadido nada.*sin gluten.*confirmRestriction/)
    expect(restrictionConflicts).toHaveBeenLastCalledWith(expect.anything(), 'r-katsu')

    vi.mocked(restrictionConflicts).mockClear()
    const ok = fakeApi({ 'GET /recipes': [{ id: 'r-katsu', name: 'Pollo katsu' }] })
    await get('add_dish').handler({ dayIndex: 3, meal: 'dinner', recipeId: 'r-katsu', confirmRestriction: true }, ctx(ok.api))
    expect(writes(ok.calls)).toEqual([{ method: 'POST', path: '/menu/m1/day/3/meal/dinner/dish', body: { kind: 'recipe', recipeId: 'r-katsu' } }])
    expect(restrictionConflicts).not.toHaveBeenCalled()

    const { createRecipeFromParts } = await import('../services/recipeImport.js')
    vi.mocked(createRecipeFromParts).mockResolvedValueOnce({ recipeId: 'r-new-katsu', name: 'Pollo katsu', warnings: [] })
    vi.mocked(restrictionConflicts).mockResolvedValueOnce(['sin gluten'])
    const g = fakeApi({ 'GET /recipes': [] })
    const created = await get('add_dish').handler(
      { dayIndex: 3, meal: 'dinner', recipeName: 'pollo katsu', newRecipe: { ingredients: [{ name: 'panko', quantity: 100, unit: 'g' }] } },
      ctx(g.api),
    )
    expect(writes(g.calls)).toEqual([])
    expect(created.summary).toMatch(/receta del hogar.*sin gluten.*r-new-katsu/)
  })

  it('add_dish finds the closest catalogue recipe; random when unnamed', async () => {
    const f = fakeApi({ 'GET /recipes': [{ id: 'r9', name: 'Ensalada de tomate y ventresca' }] })
    const r = await get('add_dish').handler({ dayIndex: 0, meal: 'lunch', recipeName: 'ensalada de tomate' }, ctx(f.api))
    expect(writes(f.calls)).toEqual([{ method: 'POST', path: '/menu/m1/day/0/meal/lunch/dish', body: { kind: 'recipe', recipeId: 'r9' } }])
    expect(r.summary).toContain('Ensalada de tomate y ventresca')
    const g = fakeApi()
    await get('add_dish').handler({ dayIndex: 0, meal: 'lunch' }, ctx(g.api))
    expect(writes(g.calls)).toEqual([{ method: 'POST', path: '/menu/m1/day/0/meal/lunch/dish/random', body: undefined }])
  })

  // PRO-349 (Dani y Sara, 2026-10-22): the route takes the day out of
  // skippedDays; the summary tells Mimo so it can say it.
  it('add_dish and set_meal_note on a «sin cocinar» day say it is active again; on another day, nothing', async () => {
    const skipped = { ...MENU, skippedDays: [5] }
    const f = fakeApi({ 'GET /recipes': [], 'GET /menu/u1/*': skipped })
    const added = await get('add_dish').handler({ dayIndex: 5, meal: 'lunch', recipeName: 'arroz de limpieza' }, ctx(f.api))
    expect(added.summary).toMatch(/El sábado \d+ de \w+ estaba marcado sin cocinar: ya vuelve a estar activo\./)
    const note = await get('set_meal_note').handler({ dayIndex: 5, meal: 'lunch', text: 'Arroz de limpieza' }, ctx(f.api))
    expect(note.summary).toContain('estaba marcado sin cocinar: ya vuelve a estar activo.')
    const other = await get('add_dish').handler({ dayIndex: 2, meal: 'lunch', recipeName: 'arroz de limpieza' }, ctx(f.api))
    expect(other.summary).not.toContain('sin cocinar')
  })

  it('remove_dish deletes by position found by name', async () => {
    const f = fakeApi()
    await get('remove_dish').handler({ dayIndex: 0, meal: 'lunch', dishName: 'ensalada' }, ctx(f.api))
    expect(writes(f.calls)).toEqual([{ method: 'DELETE', path: '/menu/m1/day/0/meal/lunch/dish/1', body: undefined }])
  })

  it('servings, lock and move map to their endpoints', async () => {
    const f = fakeApi()
    await get('set_meal_servings').handler({ dayIndex: 4, meal: 'dinner', servings: 6 }, ctx(f.api))
    await get('lock_meal').handler({ dayIndex: 6, meal: 'lunch' }, ctx(f.api))
    await get('move_meal').handler({ fromDay: 0, fromMeal: 'dinner', toDay: 1, toMeal: 'dinner' }, ctx(f.api))
    expect(writes(f.calls)).toEqual([
      { method: 'PATCH', path: '/menu/m1/day/4/meal/dinner', body: { servings: 6 } },
      { method: 'PUT', path: '/menu/m1/day/6/meal/lunch/lock', body: { locked: true } },
      { method: 'POST', path: '/menu/m1/move-slot', body: { fromDay: 0, fromMeal: 'dinner', toDay: 1, toMeal: 'dinner' } },
    ])
  })

  it('ban_recipe_this_week resolves the recipe from the menu first', async () => {
    // Sunday: Monday's lentils are past, so only the veto is written.
    vi.useFakeTimers({ now: new Date('2026-10-18T10:00:00+02:00'), toFake: ['Date'] })
    try {
      const f = fakeApi()
      const r = await get('ban_recipe_this_week').handler({ recipeName: 'lentejas' }, ctx(f.api))
      expect(writes(f.calls)).toEqual([{ method: 'POST', path: '/menu/m1/ban', body: { recipeId: 'r-lent' } }])
      expect(r.summary).toContain('No estaba en el menu de hoy en adelante')
    } finally {
      vi.useRealTimers()
    }
  })

  // PRO-113 (reviewer, 2026-10-10): «vetado de toda la semana» and the recipe
  // stayed on the menu. Now each appearance from today on is changed.
  describe('ban_recipe_this_week changes the dishes already on the menu', () => {
    const lent = { kind: 'recipe', recipeId: 'r-lent', recipeName: 'Lentejas estofadas' }
    const WEEK = {
      id: 'm1',
      locked: { '5': { lunch: true } },
      days: [
        { lunch: { dishes: [lent] } },                                                   // lunes: ya pasado
        { lunch: { dishes: [{ ...lent, variant: 'freezer' }] } },                         // martes (hoy): táper del congelador
        { dinner: { dishes: [lent, { kind: 'recipe', recipeId: 'r-ens', recipeName: 'Ensalada verde' }] } }, // miércoles
        {},
        { dinner: { servings: 2, dishes: [{ ...lent, variant: 'leftover', leftoverOf: { day: 2, meal: 'dinner', dishPosition: 0 } }] } }, // viernes: sobras del miércoles
        { lunch: { dishes: [lent] } },                                                   // sábado: fijada (se cambia igual, PRO-1175)
        { dinner: { dishes: [lent] } },                                                  // domingo: sin alternativa
      ],
    }
    const run = async () => {
      vi.useFakeTimers({ now: new Date('2026-10-13T10:00:00+02:00'), toFake: ['Date'] })
      try {
        const f = fakeApi({
          'GET /menu/u1/*': WEEK,
          'POST /menu/m1/day/2/meal/dinner/dish/0/regenerate': { dish: { kind: 'recipe', recipeId: 'r-gar', recipeName: 'Garbanzos con espinacas' } },
          'POST /menu/m1/day/5/meal/lunch/dish/0/regenerate': { dish: { kind: 'recipe', recipeId: 'r-alu', recipeName: 'Alubias blancas' } },
          'POST /menu/m1/day/6/meal/dinner/dish/0/regenerate': new AppApiError(409, 'No candidates'),
        })
        const r = await get('ban_recipe_this_week').handler({ recipeName: 'lentejas' }, ctx(f.api))
        return { f, r }
      } finally {
        vi.useRealTimers()
      }
    }

    it('vetoes, then regenerates each cooked appearance from today and moves its tápers to the new dish', async () => {
      const { f } = await run()
      expect(writes(f.calls)).toEqual([
        { method: 'POST', path: '/menu/m1/ban', body: { recipeId: 'r-lent' } },
        { method: 'POST', path: '/menu/m1/day/2/meal/dinner/dish/0/regenerate', body: undefined },
        { method: 'POST', path: '/menu/m1/day/5/meal/lunch/dish/0/regenerate', body: undefined },
        { method: 'POST', path: '/menu/m1/day/6/meal/dinner/dish/0/regenerate', body: undefined },
        { method: 'DELETE', path: '/menu/m1/day/4/meal/dinner', body: undefined },
        { method: 'POST', path: '/menu/m1/day/4/leftover', body: { sourceDay: 2, sourceMeal: 'dinner', targetMeal: 'dinner' } },
        { method: 'PATCH', path: '/menu/m1/day/4/meal/dinner', body: { servings: 2 } },
      ])
    })

    it('says what it put on each day and what it left as it was', async () => {
      const { r } = await run()
      expect(r.uiHint).toBe('menu')
      expect(r.summary).toContain('Hecho: "Lentejas estofadas" no volvera a salir la semana del lunes 12 de octubre y la he cambiado en el menu:')
      expect(r.summary).toContain('- Miércoles 14 de octubre, cena: "Garbanzos con espinacas"')
      expect(r.summary).toContain('- Viernes 16 de octubre, cena: sobras de "Garbanzos con espinacas"')
      expect(r.summary).toContain('Martes 13 de octubre, comida (es un taper del congelador)')
      // A locked meal is changed too (PRO-1175): the lock only keeps it when the week is redone.
      expect(r.summary).toContain('- Sábado 17 de octubre, comida: "Alubias blancas"')
      expect(r.summary).not.toContain('esta fijada')
      expect(r.summary).toContain('Domingo 18 de octubre, cena (no hay otra receta que encaje)')
      expect(r.summary).not.toContain('Lunes 12')
      expect((r.data as any).changes.map((c: any) => [c.date, c.meal, c.recipeName])).toEqual([
        ['2026-10-14', 'dinner', 'Garbanzos con espinacas'],
        ['2026-10-17', 'lunch', 'Alubias blancas'],
        ['2026-10-16', 'dinner', 'Garbanzos con espinacas'],
      ])
    })
  })

  it('«no comemos en casa» empties the meal (clear_meal) instead of leaving a note', () => {
    expect(get('clear_meal').description).toMatch(/no comemos en casa/)
    expect(get('set_meal_note').description).toMatch(/Si no comen en casa .* no la uses: clear_meal quita esa comida y set_day_skipped el dia entero/)
    for (const mode of ['text', 'whatsapp'] as const) {
      const { instructions } = buildSystemParts('ctx', mode)
      expect(instructions).toContain('quitala con clear_meal; si es el dia entero, set_day_skipped. No la dejes como nota.')
      expect(instructions).toMatch(/ban_recipe_this_week: tambien cambia cada vez que ya estaba en el menu/)
    }
    expect(buildSystemParts('ctx', 'whatsapp').instructions).not.toMatch(/set_meal_note \(sabado, cena, "Cenamos fuera"\)/)
  })

  it('set_leftovers clears an occupied target first', async () => {
    const f = fakeApi()
    await get('set_leftovers').handler({ sourceDay: 0, sourceMeal: 'lunch', targetDay: 3, targetMeal: 'lunch' }, ctx(f.api))
    expect(writes(f.calls)).toEqual([
      { method: 'DELETE', path: '/menu/m1/day/3/meal/lunch', body: undefined },
      { method: 'POST', path: '/menu/m1/day/3/leftover', body: { sourceDay: 0, sourceMeal: 'lunch', targetMeal: 'lunch' } },
    ])
  })
})

describe('shopping, pantry, staples', () => {
  const LIST = { id: 'L1', items: [{ id: 'i1', name: 'Leche entera' }, { id: 'i2', name: 'Pan de barra' }] }

  it('add_shopping_items posts each item with normalized units', async () => {
    const f = fakeApi({ 'GET /shopping-list': { id: 'L1', items: [{ id: 'i2', name: 'Pan de barra' }] } })
    const r = await get('add_shopping_items').handler({ items: [{ name: 'leche', quantity: 2, unit: 'litros' }, { name: 'servilletas', quantity: 2, unit: 'paquetes' }] }, ctx(f.api))
    expect(writes(f.calls)).toEqual([
      { method: 'POST', path: '/shopping-list/L1/items', body: { name: 'leche', quantity: 2000, unit: 'ml' } },
      // PRO-175: «2 paquetes» goes as the amount, not into the name.
      { method: 'POST', path: '/shopping-list/L1/items', body: { name: 'servilletas', amountText: '2 paquetes' } },
    ])
    expect(r.uiHint).toBe('shopping_list')
  })

  // Voice (WhatsApp audio, later Alexa): people re-dictate what's already there.
  it('add_shopping_items does not duplicate a pending item and puts bought / at-home ones back', async () => {
    const list = {
      id: 'L1',
      items: [
        { id: 'i1', name: 'Leche entera', checked: false, inStock: false },
        { id: 'i2', name: 'Huevo', checked: true, inStock: false },
        { id: 'i3', name: 'Aceite de oliva', checked: false, inStock: true },
      ],
    }
    const f = fakeApi({ 'GET /shopping-list': list })
    const r = await get('add_shopping_items').handler(
      { items: [{ name: 'leche' }, { name: 'huevos', quantity: 12 }, { name: 'aceite' }, { name: 'leche de coco' }, { name: 'leche de coco' }] },
      ctx(f.api),
    )
    expect(writes(f.calls)).toEqual([
      { method: 'PUT', path: '/shopping-list/L1/item/i2/check', body: undefined },
      { method: 'PUT', path: '/shopping-list/L1/item/i3/stock', body: undefined },
      { method: 'POST', path: '/shopping-list/L1/items', body: { name: 'leche de coco' } },
    ])
    expect(r.summary).toBe(
      'Hecho: añadido a la lista: leche de coco. Vuelve a estar pendiente (estaba comprado, en casa o quitado): Huevo, Aceite de oliva. Ya estaba en la lista: Leche entera, leche de coco.',
    )
  })

  it('add_shopping_items with everything already pending changes nothing and says so', async () => {
    const f = fakeApi({ 'GET /shopping-list': LIST })
    const r = await get('add_shopping_items').handler({ items: [{ name: 'el pan' }] }, ctx(f.api))
    expect(writes(f.calls)).toEqual([])
    expect(r.summary).toBe('No he cambiado nada, ya estaba en la lista: Pan de barra.')
  })

  it('findSameProduct: same words or one name starting with the other, never a loose overlap', () => {
    const items = [{ id: 'a', name: 'Tomate frito' }, { id: 'b', name: 'Tomate' }, { id: 'c', name: 'Leche entera' }, { id: 'd', name: 'Limon' }]
    expect(findSameProduct(items, 'tomates')?.id).toBe('b')
    expect(findSameProduct(items, 'leche')?.id).toBe('c')
    expect(findSameProduct(items, 'limones')?.id).toBe('d')
    expect(findSameProduct(items, 'leche de coco')).toBeNull()
    expect(findSameProduct(items, 'agua con limon')).toBeNull()
    // More specific than what's on the list → a different product.
    expect(findSameProduct([{ id: 'l', name: 'leche' }], 'leche de coco')).toBeNull()
    expect(findSameProduct([{ id: 'l', name: 'Aceite' }], 'aceite de oliva')).toBeNull()
  })

  it('get_shopping_list names what is still missing (manual items included), by aisle, and counts the rest', async () => {
    const f = fakeApi({
      'GET /shopping-list': {
        id: 'L1',
        items: [
          { id: 'i1', name: 'Papel de cocina', quantity: 1, unit: 'u', aisle: 'otros', checked: false, inStock: false, kind: 'manual' },
          { id: 'i2', name: 'Tomate', quantity: 1000, unit: 'g', aisle: 'produce', checked: false, inStock: false },
          { id: 'i3', name: 'Huevo', quantity: 12, unit: 'u', aisle: 'proteinas', checked: true, inStock: false },
          { id: 'i4', name: 'Sal', quantity: 1, unit: 'u', aisle: 'despensa', checked: false, inStock: true },
          { id: 'i5', name: 'Champinones', quantity: 250, unit: 'g', aisle: 'produce', checked: false, inStock: false },
        ],
      },
    })
    const r = await get('get_shopping_list').handler({}, ctx(f.api))
    expect(r.summary).toBe('Te faltan 3 cosas: Tomate (1 kg), Champiñones (250 g), Papel de cocina. Ya comprado (1): Huevo. En casa (1): Sal.')
    expect(r.uiHint).toBe('shopping_list')
    // PRO-380: handing out the whole list counts as `shopping_list_shared`.
    expect(writes(f.calls)).toEqual([{ method: 'POST', path: '/usage/list-shared', body: { channel: 'web' } }])
  })

  it('get_shopping_list: all done, and empty list (nothing handed out, nothing counted)', async () => {
    const done = fakeApi({ 'GET /shopping-list': { id: 'L1', items: [{ id: 'i1', name: 'Pan', checked: true }] } })
    expect((await get('get_shopping_list').handler({}, ctx(done.api))).summary).toBe('Ya lo tienes todo. Ya comprado (1): Pan.')
    const empty = fakeApi({ 'GET /shopping-list': { id: 'L1', items: [] } })
    expect((await get('get_shopping_list').handler({}, ctx(empty.api))).summary).toContain('está vacía')
    expect([...writes(done.calls), ...writes(empty.calls)]).toEqual([])
  })

  it('remove_shopping_items deletes matches and reports the rest', async () => {
    const f = fakeApi({ 'GET /shopping-list': LIST })
    const r = await get('remove_shopping_items').handler({ names: ['leche', 'caviar'] }, ctx(f.api))
    expect(writes(f.calls)).toEqual([{ method: 'DELETE', path: '/shopping-list/L1/item/i1', body: undefined }])
    expect(r.summary).toContain('No estaban en la lista: caviar')
  })

  // PRO-1050: «quita el caldo de pollo sin sal, el pollo NO» se llevaba el pollo (Marta y Jorge, 2026-10-25 → 11-17).
  it('remove_shopping_items quita la línea pedida por su id, nunca la que solo es parte del nombre', async () => {
    const list = {
      id: 'L1',
      items: [
        { id: 'menu:ing-pollo:g', ingredientId: 'ing-pollo', name: 'Pollo', quantity: 300, unit: 'g', kind: 'menu' },
        { id: 'menu:ing-caldo:ml', ingredientId: 'ing-caldo', name: 'Caldo de pollo', quantity: 75, unit: 'ml', kind: 'menu' },
        { id: 'm-css', name: 'Caldo de pollo sin sal', kind: 'manual' },
        { id: 'menu:ing-tom:g', ingredientId: 'ing-tom', name: 'Tomate', quantity: 500, unit: 'g', kind: 'menu' },
        { id: 'menu:ing-cherry:g', ingredientId: 'ing-cherry', name: 'Tomate cherry', quantity: 250, unit: 'g', kind: 'menu' },
      ],
    }
    const one = async (names: string[]) => {
      const f = fakeApi({ 'GET /shopping-list': list })
      const r = await get('remove_shopping_items').handler({ names }, ctx(f.api))
      return { w: writes(f.calls).map((c) => `${c.method} ${c.path}`), summary: r.summary }
    }
    expect((await one(['caldo de pollo sin sal'])).w).toEqual(['DELETE /shopping-list/L1/item/m-css'])
    expect((await one(['caldo de pollo'])).w).toEqual(['PUT /shopping-list/L1/item/menu:ing-caldo:ml/edit'])
    expect((await one(['pollo'])).w).toEqual(['PUT /shopping-list/L1/item/menu:ing-pollo:g/edit'])
    expect((await one(['los tomates cherry'])).w).toEqual(['PUT /shopping-list/L1/item/menu:ing-cherry:g/edit'])
    expect((await one(['cherry'])).w).toEqual(['PUT /shopping-list/L1/item/menu:ing-cherry:g/edit'])
    // Sin el caldo en la lista, «caldo de pescado» no se lleva nada.
    const none = await one(['caldo de pescado'])
    expect(none.w).toEqual([])
    expect(none.summary).toContain('No estaban en la lista: caldo de pescado')
    // «caldo» vale para tres líneas: pregunta cuál, no quita ninguna.
    const which = await one(['caldo'])
    expect(which.w).toEqual([])
    expect(which.summary).toContain('Hay varias líneas con "caldo": Caldo de pollo, Caldo de pollo sin sal')
  })

  it('change_shopping_item_amount no cambia el pollo cuando se pide el caldo de pollo (PRO-1050)', async () => {
    const list = {
      id: 'L1',
      items: [
        { id: 'p', name: 'Pollo', quantity: 300, unit: 'g', kind: 'manual' },
        { id: 'c', name: 'Caldo de pollo sin sal', quantity: 1, unit: 'u', kind: 'manual' },
      ],
    }
    const f = fakeApi({ 'GET /shopping-list': list })
    await get('change_shopping_item_amount').handler({ name: 'caldo de pollo sin sal', quantity: 2 }, ctx(f.api))
    expect(writes(f.calls).map((c) => c.path)).toEqual(['/shopping-list/L1/item/c'])
  })

  // PRO-175: Mimo «No he podido quitarlos de la lista. La herramienta ha dado un error» on menu lines.
  it('remove_shopping_items leaves a menu line out of this shopping instead of deleting it', async () => {
    const list = {
      id: 'L1',
      items: [
        { id: 'menu:ing-pat:g', ingredientId: 'ing-pat', name: 'Patata', quantity: 1000, unit: 'g', kind: 'menu' },
        { id: 'menu:ing-hj:u', ingredientId: 'ing-hj', name: 'Hueso de jamón', quantity: 1, unit: 'u' },
        { id: 'st1', ingredientId: null, name: 'Pan', kind: 'staple' },
      ],
    }
    const f = fakeApi({ 'GET /shopping-list': list })
    const r = await get('remove_shopping_items').handler({ names: ['patata', 'hueso de jamon', 'pan'] }, ctx(f.api))
    expect(writes(f.calls)).toEqual([
      { method: 'PUT', path: '/shopping-list/L1/item/menu:ing-pat:g/edit', body: { skipped: true } },
      { method: 'PUT', path: '/shopping-list/L1/item/menu:ing-hj:u/edit', body: { skipped: true } },
    ])
    expect(r.summary).toContain('Quitado de la lista: Patata, Hueso de jamón')
    expect(r.summary).toContain('básicos')
  })

  it('add_shopping_items puts back a line left out', async () => {
    const list = { id: 'L1', items: [{ id: 'menu:ing-pat:g', ingredientId: 'ing-pat', name: 'Patata', quantity: 1000, unit: 'g', skipped: true }] }
    const f = fakeApi({ 'GET /shopping-list': list })
    const r = await get('add_shopping_items').handler({ items: [{ name: 'patatas' }] }, ctx(f.api))
    expect(writes(f.calls)).toEqual([{ method: 'PUT', path: '/shopping-list/L1/item/menu:ing-pat:g/edit', body: { skipped: false } }])
    expect(r.summary).toContain('vuelve a estar pendiente')
  })

  // PRO-1502 (Familia Ruiz, 2026-12-15 → 12-25): the figure counted the hake and the thighs already at home.
  describe('the figure of the shopping leaves out what is at home (PRO-1502)', () => {
    const TODAY = '2026-12-24' // Thursday: this week from the 21st, the next one from the 28th
    const list: any[] = [
      // Two ingredients of the menu at home: the hake whole, the thighs in part.
      { id: 'm', ingredientId: 'ing-m', name: 'Merluza', quantity: 600, unit: 'g', aisle: 'proteinas', inStock: true, pricePerUnit: 0.014, weeks: { '2026-12-28': 600 } },
      { id: 'p', ingredientId: 'ing-p', name: 'Muslos de pollo', quantity: 1000, unit: 'g', aisle: 'proteinas', haveQuantity: 800, haveSource: 'inStock', pricePerUnit: 0.006, weeks: { '2026-12-28': 1000 } },
      { id: 'h', ingredientId: 'ing-h', name: 'Huevo', quantity: 38, unit: 'u', aisle: 'proteinas', haveQuantity: 17, haveSource: 'inStock', pricePerUnit: 0.25, weeks: { '2026-12-21': 10, '2026-12-28': 28 } },
      { id: 't', ingredientId: 'ing-t', name: 'Tomate', quantity: 1000, unit: 'g', aisle: 'produce', pricePerUnit: 0.0025, weeks: { '2026-12-28': 1000 } },
      { id: 'c', ingredientId: 'ing-c', name: 'Cebolla', quantity: 3, unit: 'u', aisle: 'produce', weeks: { '2026-12-28': 3 } },
    ]

    it('the € is the list total: what is at home does not count', () => {
      const s = shoppingListSummary(list, TODAY)
      // Thighs 200 g × 0,006 + eggs 21 × 0,25 + tomato 1000 g × 0,0025: 1,20 + 5,25 + 2,50.
      expect(computeListTotal(list).totalEur).toBeCloseTo(8.95, 5)
      expect(s).toContain('Lo que tiene precio en la lista suma 8,95 € (4 con precio, 1 sin precio; lo que ya hay en casa no cuenta).')
      expect(s).toContain('Muslos de pollo (faltan 200 g; ya tienes 800 g)')
      expect(s).toContain('En casa (1): Merluza.')
      expect(s).not.toContain('Merluza (')
    })

    it('a line of both weeks says what is still to buy each week, the stock covering the first one first', () => {
      expect(weekNeeds(list[2])).toEqual({ '2026-12-28': 21 })
      expect(weekNeeds({ weeks: { a: 19, b: 25 }, haveQuantity: 10 })).toEqual({ a: 9, b: 25 })
      const s = shoppingListSummary(list, TODAY)
      expect(s).toContain('Huevo (faltan 21 unidades; ya tienes 17 unidades)')
      expect(s).not.toContain('Para las dos semanas')
      expect(s).not.toContain('28 unidades')
    })

    it('with week, the amount of that week less what is at home; a week already covered says so', () => {
      const next = shoppingListSummary(list, TODAY, 'que_viene')
      expect(next).toContain('Huevo (21 unidades; la línea de /shopping junta las dos semanas')
      expect(next).not.toContain('Huevo (28 unidades')
      expect(next).toContain('suma 8,95 €')
      const now = shoppingListSummary(list, TODAY, 'esta')
      expect(now).toBe('No te falta nada para esta semana. Lo de esa semana ya lo tienes en casa: Huevo. En casa (1): Merluza.')
    })

    it('no price on the list: no € said', () => {
      expect(shoppingListSummary(list.map(({ pricePerUnit: _p, ...i }) => i), TODAY)).not.toContain('€')
    })
  })

  // PRO-1039: what the test households saw on /shopping and Mimo didn't.
  describe('get_shopping_list says the list as /shopping shows it (PRO-1039)', () => {
    const TODAY = '2026-11-18' // Wednesday: this week from the 16th, the next one from the 23rd
    const list: any[] = [
      { id: 'h', ingredientId: 'ing-h', name: 'Huevo', quantity: 44, unit: 'u', aisle: 'proteinas', weeks: { '2026-11-16': 19, '2026-11-23': 25 } },
      { id: 'p', ingredientId: 'ing-p', name: 'Pimiento rojo', quantity: 2, unit: 'u', aisle: 'produce', weeks: { '2026-11-23': 2 } },
      { id: 'c', ingredientId: 'ing-c', name: 'Tomate cherry', quantity: 250, unit: 'g', aisle: 'produce', weeks: { '2026-11-16': 250 } },
      { id: 'v', ingredientId: 'ing-v', name: 'Calabacin', quantity: 400, unit: 'g', aisle: 'produce', checked: true, weeks: { '2026-11-16': 400 } },
      { id: 's', ingredientId: 'ing-s', name: 'Sal', quantity: 1, unit: 'u', aisle: 'despensa', inStock: true, weeks: { '2026-11-16': 1 } },
      { id: 'b', ingredientId: null, name: 'Pan de barra', quantity: 1, unit: 'u', aisle: 'otros', kind: 'manual' },
    ]

    it('each line under its week; a line of both weeks says what each asks', () => {
      expect(shoppingListSummary(list, TODAY)).toBe(
        'Te faltan 4 cosas. Esta semana: Tomate cherry (1 tarrina, 250 g). La que viene: Pimiento rojo (2 unidades). ' +
          'Para las dos semanas: Huevo (44 unidades) [19 unidades esta semana, 25 unidades la que viene]. A mano o básicos (sin semana): Pan de barra. Ya comprado (1): Calabacín. En casa (1): Sal.',
      )
    })

    it('with week, only that week and its amount (the manual lines too)', () => {
      const next = shoppingListSummary(list, TODAY, 'que_viene')
      expect(next).toMatch(/^Te faltan 3 cosas para la que viene\. La que viene: /)
      expect(next).toContain('Huevo (25 unidades; la línea de /shopping junta las dos semanas: Huevo (44 unidades))')
      expect(next).toContain('Pimiento rojo (2 unidades)')
      expect(next).toContain('A mano o básicos (sin semana): Pan de barra')
      expect(next).not.toContain('Tomate cherry (')
      expect(shoppingListSummary(list.slice(1, 2), TODAY, 'esta')).toBe('No te falta nada para esta semana.')
    })

    it('never cuts the list: 73 lines, the manual ones at the end, all named', () => {
      const many = [
        ...Array.from({ length: 70 }, (_, i) => ({ id: `m${i}`, ingredientId: `i${i}`, name: `Producto ${i}`, quantity: 1, unit: 'u', aisle: 'produce' })),
        { id: 'x1', ingredientId: null, name: 'Caldo sin sal', kind: 'manual', aisle: 'otros' },
        { id: 'x2', ingredientId: null, name: 'Pan sin sal', kind: 'manual', aisle: 'otros' },
        { id: 'x3', ingredientId: null, name: 'Queso en lonchas', kind: 'manual', aisle: 'otros' },
      ] as any[]
      const s = shoppingListSummary(many, TODAY)
      expect(s).toMatch(/^Te faltan 73 cosas/)
      expect(s).toContain('Producto 69')
      expect(s).toContain('Caldo sin sal, Pan sin sal, Queso en lonchas')
      expect(s).not.toMatch(/ más/)
    })

    it('the tool reads it with today in Madrid', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-11-18T10:00:00Z'))
      const r = await get('get_shopping_list').handler({ week: 'que_viene' }, ctx(fakeApi({ 'GET /shopping-list': { id: 'L1', items: list } }).api)).finally(() => vi.useRealTimers())
      expect(r.summary).toMatch(/^Te faltan 3 cosas para la que viene/)
    })

    it('«quita los tomates cherry» is Tomate cherry, not Tomate (Ruiz, 2026-10-31)', () => {
      const rows = [{ name: 'Tomate' }, { name: 'Tomate cherry' }]
      expect(bestMatch(rows, 'tomates cherry', (r) => r.name)?.name).toBe('Tomate cherry')
      expect(bestMatch(rows, 'tomate', (r) => r.name)?.name).toBe('Tomate')
    })
  })

  it('get_shopping_list leaves out what was removed from this shopping and says so', async () => {
    const list = {
      id: 'L1',
      items: [
        { id: 'a', ingredientId: 'ing-pat', name: 'Patata', quantity: 1000, unit: 'g', skipped: true },
        { id: 'b', ingredientId: 'ing-ceb', name: 'Cebolla', quantity: 2, unit: 'u' },
        { id: 'c', ingredientId: null, name: 'Pañales talla 4', quantity: 2, unit: 'u', kind: 'manual', amountText: '2 paquetes' },
      ],
    }
    const r = await get('get_shopping_list').handler({}, ctx(fakeApi({ 'GET /shopping-list': list }).api))
    expect(r.summary).toContain('Te faltan 2 cosas')
    expect(r.summary).toContain('Pañales talla 4 (2 paquetes)')
    expect(r.summary).toContain('Quitado de esta compra: Patata')
  })

  it('change_shopping_item_amount: menu lines in their unit, manual lines in any words', async () => {
    const list = {
      id: 'L1',
      items: [
        { id: 'menu:ing-pat:g', ingredientId: 'ing-pat', name: 'Patata', quantity: 1000, unit: 'g', kind: 'menu' },
        { id: 'm1', ingredientId: null, name: 'Yogures', quantity: 1, unit: 'u', kind: 'manual' },
      ],
    }
    const f = fakeApi({ 'GET /shopping-list': list })
    const ok = await get('change_shopping_item_amount').handler({ name: 'patatas', quantity: 2, unit: 'kilos' }, ctx(f.api))
    await get('change_shopping_item_amount').handler({ name: 'yogures', quantity: 2, unit: 'paquetes' }, ctx(f.api))
    const ask = await get('change_shopping_item_amount').handler({ name: 'patata', quantity: 2, unit: 'bolsas' }, ctx(f.api))
    await get('change_shopping_item_amount').handler({ name: 'patata' }, ctx(f.api))
    expect(writes(f.calls)).toEqual([
      { method: 'PUT', path: '/shopping-list/L1/item/menu:ing-pat:g/edit', body: { quantity: 2000 } },
      { method: 'PATCH', path: '/shopping-list/L1/item/m1', body: { amountText: '2 paquetes' } },
      { method: 'PUT', path: '/shopping-list/L1/item/menu:ing-pat:g/edit', body: { quantity: null } },
    ])
    expect(ok.summary).toMatch(/^Hecho: Patata/)
    expect(ask.summary).toContain('la cantidad va en g')
  })

  it('update_pantry adds to an existing row in the same unit, creates new ones, removes', async () => {
    const pantry = [{ id: 'p1', name: 'Arroz', quantity: 500, unit: 'g' }]
    const f = fakeApi({ 'GET /pantry': pantry })
    await get('update_pantry').handler({ action: 'add', name: 'arroz', quantity: 1, unit: 'kg' }, ctx(f.api))
    await get('update_pantry').handler({ action: 'add', name: 'garbanzos', quantity: 400, unit: 'g', expiresAt: '2026-12-01' }, ctx(f.api))
    await get('update_pantry').handler({ action: 'remove', name: 'arroz' }, ctx(f.api))
    expect(writes(f.calls)).toEqual([
      { method: 'PATCH', path: '/pantry/p1', body: { quantity: 1500, unit: 'g' } },
      { method: 'POST', path: '/pantry', body: { name: 'garbanzos', quantity: 400, unit: 'g', expiresAt: '2026-12-01' } },
      { method: 'DELETE', path: '/pantry/p1', body: undefined },
    ])
  })

  // PRO-1294: a household dictated its pantry and Mimo called update_pantry 70 times (206 s, 0,53 €).
  it('update_pantry takes 40 products in one call; the one it cannot place is a doubt, not an error', async () => {
    const names = Array.from({ length: 38 }, (_, i) => `producto ${String.fromCharCode(97 + (i % 26))}${i}`)
    const f = fakeApi({
      'GET /pantry': [{ id: 'p1', name: 'Arroz', quantity: 500, unit: 'g' }],
      'POST /pantry': (body: any) => {
        if (body.name === 'cosa rara') throw new Error('400 Datos invalidos')
        return { id: `n-${body.name}`, name: body.name, quantity: body.quantity ?? 0, unit: body.unit ?? 'u' }
      },
    })
    const items = [{ name: 'arroz', quantity: 1, unit: 'kg' }, ...names.map((name) => ({ name })), { name: 'cosa rara' }]
    expect(items).toHaveLength(40)
    const r = await get('update_pantry').handler({ action: 'add', location: 'nevera', items }, ctx(f.api))
    expect(f.calls.filter((c) => c.method === 'GET')).toHaveLength(1)
    expect(writes(f.calls)).toHaveLength(40)
    expect(writes(f.calls)[0]).toEqual({ method: 'PATCH', path: '/pantry/p1', body: { quantity: 1500, unit: 'g', location: 'nevera' } })
    expect(writes(f.calls)[1].body).toEqual({ name: names[0], location: 'nevera' })
    expect(r.data).toEqual({ added: 39, removed: 0, doubts: ['cosa rara'] })
    expect(r.summary).toMatch(/^Hecho: 39 productos apuntados en la despensa \(39 en la nevera\)\./)
    expect(r.summary).toContain('Dudas: no he reconocido "cosa rara"')
    expect(r.summary).not.toMatch(/error|400|invalid/i)
    expect(toolMadeChange('update_pantry', r.summary, false)).toBe(true)
  })

  it('update_pantry in a batch: a repeated product goes to one row; a remove of what is not there and noise are doubts', async () => {
    const f = fakeApi({ 'GET /pantry': [], 'POST /pantry': (body: any) => ({ id: 'n1', name: body.name, quantity: 0, unit: 'u' }) })
    const r = await get('update_pantry').handler(
      { action: 'add', items: [{ name: 'leche' }, { name: 'Leche' }, { name: 'azafrán', action: 'remove' }, { name: '…' }, { name: 'huevos', location: 'congelador' }] },
      ctx(f.api),
    )
    expect(writes(f.calls).map((c) => `${c.method} ${c.path}`)).toEqual(['POST /pantry', 'POST /pantry'])
    expect(r.summary).toContain('3 productos apuntados en la despensa (1 en el congelador)')
    expect(r.summary).toContain('no he reconocido "azafrán" y "…"')
    const none = await get('update_pantry').handler({ action: 'remove', items: [{ name: 'azafrán' }] }, ctx(fakeApi({ 'GET /pantry': [] }).api))
    expect(toolMadeChange('update_pantry', none.summary, false)).toBe(false)
  })

  it('manage_staples adds, pauses and removes', async () => {
    const f = fakeApi({ 'GET /staples': [{ id: 's1', name: 'Pan', active: true }] })
    await get('manage_staples').handler({ action: 'add', name: 'Café' }, ctx(f.api))
    await get('manage_staples').handler({ action: 'pause', name: 'pan' }, ctx(f.api))
    await get('manage_staples').handler({ action: 'remove', name: 'pan' }, ctx(f.api))
    expect(writes(f.calls)).toEqual([
      { method: 'POST', path: '/staples', body: { name: 'Café' } },
      { method: 'PATCH', path: '/staples/s1', body: { active: false } },
      { method: 'DELETE', path: '/staples/s1', body: undefined },
    ])
  })
})

describe('recipes, profile, household', () => {
  it('log_cooked uses the menu slot when day+meal are given', async () => {
    const f = fakeApi({ 'POST /cook-logs': { pantry: { updatedRowIds: ['a', 'b'] } } })
    const r = await get('log_cooked').handler({ dayIndex: 3, meal: 'lunch' }, ctx(f.api))
    expect(writes(f.calls)).toEqual([{ method: 'POST', path: '/cook-logs', body: { recipeId: 'r-cal', menuId: 'm1', dayIndex: 3, meal: 'lunch' } }])
    expect(r.summary).toContain('despensa actualizada: 2')
  })

  it('update_recipe_notes prefers the recipe in this week\'s menu ("las lentejas")', async () => {
    const f = fakeApi({
      'GET /recipes': [{ id: 'r-curry', name: 'Curry de berenjena y lentejas' }],
      'GET /recipes/r-lent/notes': null,
    })
    await get('update_recipe_notes').handler({ recipeName: 'las lentejas', rating: 5 }, ctx(f.api))
    expect(writes(f.calls)).toEqual([{ method: 'PUT', path: '/recipes/r-lent/notes', body: { rating: 5 } }])
  })

  it('update_recipe_notes appends notes and clamps the rating', async () => {
    const f = fakeApi({
      'GET /recipes': [{ id: 'r-lent', name: 'Lentejas estofadas' }],
      'GET /recipes/r-lent/notes': { notes: 'Mejor con chorizo', customTags: ['rápido'] },
    })
    await get('update_recipe_notes').handler({ recipeName: 'lentejas', rating: 7, notes: 'Un toque de comino', tags: ['invierno'] }, ctx(f.api))
    expect(writes(f.calls)).toEqual([
      { method: 'PUT', path: '/recipes/r-lent/notes', body: { rating: 5, notes: 'Mejor con chorizo\nUn toque de comino', customTags: ['rápido', 'invierno'] } },
    ])
  })

  it('update_recipe_notes sets / clears "siempre la cocino para al menos N"', async () => {
    const f = fakeApi({
      'GET /recipes': [{ id: 'r-lent', name: 'Lentejas estofadas' }],
      'GET /recipes/r-lent/notes': null,
    })
    const r = await get('update_recipe_notes').handler({ recipeName: 'lentejas', minServings: 6 }, ctx(f.api))
    expect(writes(f.calls)).toEqual([{ method: 'PUT', path: '/recipes/r-lent/notes', body: { minServings: 6 } }])
    expect(r.summary).toContain('al menos 6')
    const g = fakeApi({ 'GET /recipes': [{ id: 'r-lent', name: 'Lentejas estofadas' }], 'GET /recipes/r-lent/notes': null })
    await get('update_recipe_notes').handler({ recipeName: 'lentejas', minServings: 0 }, ctx(g.api))
    expect(writes(g.calls)).toEqual([{ method: 'PUT', path: '/recipes/r-lent/notes', body: { minServings: null } }])
  })

  // PRO-299 · Carmen y Antonio: «guardada en sus Lentejas guisadas» and it
  // landed on the catalogue's lentils (the ones in the menu).
  it('update_recipe_notes: the household copy wins over the catalogue recipe in the menu, and the summary names it', async () => {
    const f = fakeApi({
      'GET /user/u1/recipes': { own: [{ id: 'mine-lent', name: 'Lentejas guisadas', copiedFromRecipeId: 'r-lent' }], favorites: [] },
      'GET /recipes/mine-lent/notes': null,
    })
    const r = await get('update_recipe_notes').handler({ recipeName: 'las lentejas', notes: 'Sin chorizo, con más zanahoria' }, ctx(f.api))
    expect(writes(f.calls)).toEqual([{ method: 'PUT', path: '/recipes/mine-lent/notes', body: { notes: 'Sin chorizo, con más zanahoria' } }])
    expect(r.summary).toContain('guardado en "Lentejas guisadas" (su receta)')
    expect(r.data).toMatchObject({ recipeId: 'mine-lent', recipeName: 'Lentejas guisadas', owner: 'household' })
  })

  it('update_recipe_notes: named like the catalogue recipe, the note still goes to their copy of it', async () => {
    const f = fakeApi({
      'GET /user/u1/recipes': { own: [{ id: 'mine-x', name: 'Potaje de la abuela', copiedFromRecipeId: 'r-lent' }], favorites: [] },
      'GET /recipes/mine-x/notes': null,
    })
    await get('update_recipe_notes').handler({ recipeName: 'lentejas estofadas', rating: 4 }, ctx(f.api))
    expect(writes(f.calls)).toEqual([{ method: 'PUT', path: '/recipes/mine-x/notes', body: { rating: 4 } }])
  })

  it('update_recipe_notes: two recipes with the same name, none theirs → asks, saves nothing; then saves where chosen', async () => {
    const routes = {
      'GET /user/u1/recipes': { own: [], favorites: [] },
      'GET /recipes': [
        { id: 'r-lent', name: 'Lentejas estofadas', authorId: null },
        { id: 'r-lent2', name: 'Lentejas Estofadas', authorId: 'u2' },
      ],
      'GET /recipes/r-lent2': { id: 'r-lent2', name: 'Lentejas Estofadas', authorId: 'u2' },
      'GET /recipes/r-lent2/notes': null,
    }
    const f = fakeApi(routes)
    const ask = await get('update_recipe_notes').handler({ recipeName: 'lentejas estofadas', notes: 'Con comino' }, ctx(f.api))
    expect(writes(f.calls)).toEqual([])
    expect(ask.summary).toMatch(/No he guardado nada: hay 2 recetas/)
    expect(ask.summary).toContain('recipeId r-lent2')
    expect(ask.summary).toContain('receta del catalogo de Mimoia')

    const g = fakeApi(routes)
    const r = await get('update_recipe_notes').handler({ recipeName: 'lentejas estofadas', recipeId: 'r-lent2', notes: 'Con comino' }, ctx(g.api))
    expect(writes(g.calls)).toEqual([{ method: 'PUT', path: '/recipes/r-lent2/notes', body: { notes: 'Con comino' } }])
    expect(r.summary).toContain('"Lentejas Estofadas" (receta de otra persona)')
  })

  it('update_recipe_notes: a catalogue recipe is said to be the catalogue’s, and the prompt makes Mimo repeat that name', async () => {
    const f = fakeApi({ 'GET /recipes': [{ id: 'r-curry', name: 'Curry de berenjena y lentejas' }], 'GET /recipes/r-lent/notes': null })
    const r = await get('update_recipe_notes').handler({ recipeName: 'las lentejas', rating: 5 }, ctx(f.api))
    expect(r.summary).toContain('guardado en "Lentejas estofadas" (receta del catalogo de Mimoia)')
    const { buildSystemPrompt } = await import('../services/assistant/systemPrompt.js')
    for (const mode of ['text', 'whatsapp'] as const) {
      expect(buildSystemPrompt('', mode)).toContain('nombra la receta exactamente como la devuelve la herramienta')
    }
  })

  it('delete_recipe only touches recipes the user owns', async () => {
    const f = fakeApi({ 'GET /user/u1/recipes': { own: [{ id: 'mine1', name: 'Fabada de mi madre' }], favorites: [] } })
    expect((await get('delete_recipe').handler({ recipeName: 'paella' }, ctx(f.api))).summary).toMatch(/no he borrado nada/)
    await get('delete_recipe').handler({ recipeName: 'fabada' }, ctx(f.api))
    expect(writes(f.calls)).toEqual([{ method: 'DELETE', path: '/recipes/mine1', body: undefined }])
  })

  it('manage_cookbook add_recipe creates the cookbook if it does not exist', async () => {
    const f = fakeApi({
      'GET /cookbooks': [],
      'POST /cookbooks': { id: 'cb1', name: 'Recetas de mamá' },
      'GET /recipes': [{ id: 'r-lent', name: 'Lentejas estofadas' }],
    })
    await get('manage_cookbook').handler({ action: 'add_recipe', cookbookName: 'Recetas de mamá', recipeName: 'lentejas' }, ctx(f.api))
    expect(writes(f.calls)).toEqual([
      { method: 'POST', path: '/cookbooks', body: { name: 'Recetas de mamá' } },
      { method: 'POST', path: '/cookbooks/cb1/recipes/r-lent', body: undefined },
    ])
  })

  it('update_profile merges restriction changes with the current profile', async () => {
    const f = fakeApi({
      'GET /user/u1': { restrictions: ['sin gluten', 'sin vacuno'] },
      'GET /user/u1/health-consent': { active: true },
    })
    await get('update_profile').handler({ removeRestrictions: ['vacuno'], addRestrictions: ['sin lactosa'], priority: 'quick' }, ctx(f.api))
    expect(writes(f.calls)).toEqual([{ method: 'PUT', path: '/user/u1', body: { priority: 'quick', restrictions: ['sin gluten', 'sin lactosa'] } }])
  })

  it('PRO-144: «cocinamos siempre sin alcohol» → the «sin alcohol» restriction, which the menu reads (not a note)', async () => {
    const tool = get('update_profile')
    expect(tool.description).toMatch(/sin alcohol/)
    expect(tool.description).toMatch(/no en notes/)
    const f = fakeApi({
      'GET /user/u1': { restrictions: ['sin gluten'] },
      'GET /user/u1/health-consent': { active: true },
    })
    await tool.handler({ addRestrictions: ['sin alcohol'] }, ctx(f.api))
    const put = writes(f.calls)
    expect(put).toEqual([{ method: 'PUT', path: '/user/u1', body: { restrictions: ['sin gluten', 'sin alcohol'] } }])
    // The body is valid for PUT /user and the generator turns it into the alcohol rule.
    expect(updateProfileSchema.safeParse(put[0].body).success).toBe(true)
    const rules = compileRestrictions(put[0].body.restrictions)
    expect(rules.alcohol).toBe(true)
    expect(violatesRestrictions({ name: 'Riñones al jerez', ingredients: [{ ingredientName: 'riñones' }] }, rules)).toBe(true)
  })

  it('update_profile: «halal» under a v1 consent waits for the current text; the rest is saved (Legal, E-19)', async () => {
    const v1 = fakeApi({
      'GET /user/u1': { restrictions: ['sin gluten'] },
      'GET /user/u1/health-consent': { active: true, version: 'salud-v1-2026-10' },
    })
    const r = await get('update_profile').handler({ addRestrictions: ['halal', 'sin lactosa'] }, ctx(v1.api))
    expect(writes(v1.calls)).toEqual([{ method: 'PUT', path: '/user/u1', body: { restrictions: ['sin gluten', 'sin lactosa'] } }])
    expect(r.summary).toMatch(/texto nuevo del consentimiento/)

    const v2 = fakeApi({
      'GET /user/u1': { restrictions: ['sin gluten'] },
      'GET /user/u1/health-consent': { active: true, version: 'salud-v2-2026-10' },
    })
    await get('update_profile').handler({ addRestrictions: ['halal'] }, ctx(v2.api))
    expect(writes(v2.calls)).toEqual([{ method: 'PUT', path: '/user/u1', body: { restrictions: ['sin gluten', 'halal'] } }])
  })

  it('update_profile never writes health data without the art. 9 consent (PRO-21)', async () => {
    const f = fakeApi({ 'GET /user/u1/health-consent': { active: false } })
    const onlyHealth = await get('update_profile').handler({ addRestrictions: ['sin lactosa'], age: 40 }, ctx(f.api))
    expect(writes(f.calls)).toEqual([])
    expect(onlyHealth.summary).toMatch(/consentimiento/)

    await get('update_profile').handler({ priority: 'cheap', weight: 70 }, ctx(f.api))
    expect(writes(f.calls)).toEqual([{ method: 'PUT', path: '/user/u1', body: { priority: 'cheap' } }])
  })

  it('update_weekly_template writes only the slots that change in the household\'s «semana tipo» (D-182)', async () => {
    const days = fullWeekTypeDays()
    days[5].dinner = { diners: 2, options: [{ kind: 'type', type: 'pizza' }] }
    const f = fakeApi({ 'GET /households/me/week-type': { days } })
    await get('update_weekly_template').handler({ days: [5], meal: 'dinner', diners: 0 }, ctx(f.api))
    // Saturday's dinner is off; its pizza stays for when it comes back; nothing else is written.
    expect(writes(f.calls)).toEqual([{ method: 'PUT', path: '/households/me/week-type/5/dinner', body: { off: true, options: [{ kind: 'type', type: 'pizza' }] } }])
  })

  it('update_weekly_template counts the household’s real diners: «somos dos» in a house of 4 writes those slots', async () => {
    const f = fakeApi({ 'GET /households/me/week-type': { days: fullWeekTypeDays() }, 'GET /user/u1': { adults: 4, kidsCount: 0 } })
    await get('update_weekly_template').handler({ days: [0, 1], meal: 'dinner', diners: 2 }, ctx(f.api))
    expect(writes(f.calls)).toEqual([
      { method: 'PUT', path: '/households/me/week-type/0/dinner', body: { diners: 2 } },
      { method: 'PUT', path: '/households/me/week-type/1/dinner', body: { diners: 2 } },
    ])
  })

  it('invite_to_household returns the written message with the link, counted as sent by Mimo (PRO-260)', async () => {
    const f = fakeApi({ 'POST /households/me/invites': { token: 'abc123' } })
    const r = await get('invite_to_household').handler({}, ctx(f.api))
    expect(r.summary).toMatch(/\/invites\/abc123/)
    expect(r.summary).toContain('Te invito a nuestra casa en Mimoia')
    expect(r.summary).toContain('caduca en 30 dias')
    expect(r.summary).toContain('https://wa.me/?text=')
    expect(writes(f.calls)).toEqual([
      { method: 'POST', path: '/households/me/invites', body: { role: 'member', source: 'mimo', shared: true } },
    ])
  })

  // PRO-163 (D-051): the same «Invitar a otro hogar» as the button.
  it('share_invite_link gives the personal link with the approved message and counts the share', async () => {
    const f = fakeApi({ 'GET /referrals/me': { code: 'abcd2345', link: 'https://mimoia.com/?invita=abcd2345' } })
    const r = await get('share_invite_link').handler({}, ctx(f.api))
    expect(r.summary).toContain(
      'Yo uso Mimoia para el menú de la semana: le escribes por WhatsApp y te lo hace, con la lista de la compra. Pruébalo con mi enlace: https://mimoia.com/?invita=abcd2345',
    )
    expect(writes(f.calls)).toEqual([{ method: 'POST', path: '/usage/invite-shared', body: { channel: 'web' } }])
  })
})

// PRO-276 (revisor de Mimo, 2026-10-18): «tengo crema de puerros hecha,
// ponla el jueves» put «Crema de puerros con jamón» from the catalogue and the
// list asked for puerros, patata and jamón.
describe('add_freezer_dish with place «hecho» (PRO-276)', () => {
  const jamon = { id: 'r-cpj', name: 'Crema de puerros con jamón' }
  /** The week after the tool's writes: the dish it posted on the given day and meal. */
  const weekWith = (day: number, meal: string, dish: Dish): DayMenu[] => {
    const days: DayMenu[] = Array.from({ length: 7 }, () => ({}))
    days[day] = { [meal]: { dishes: [dish] } }
    return days
  }

  it('«tengo crema de puerros hecha, ponla el jueves»: a «Hecho en casa» note, never the one with jamón, and nothing on the list', async () => {
    const f = fakeApi({ 'GET /recipes': [jamon] })
    const r = await get('add_freezer_dish').handler({ day: 'jueves', meal: 'dinner', recipeName: 'crema de puerros', place: 'hecho' }, ctx(f.api))
    const posted = writes(f.calls).at(-1)!
    expect(posted).toMatchObject({ method: 'POST', body: { kind: 'note', text: 'Hecho en casa: Crema de puerros' } })
    expect(posted.path).toMatch(/\/day\/3\/meal\/dinner\/dish$/)
    expect(writes(f.calls).some((c) => (c as any).body?.recipeId === 'r-cpj')).toBe(false)
    expect(r.summary).toContain('Hecho en casa: Crema de puerros')
    expect(r.summary).toContain('no suma nada a la compra')
    // The list: a note asks for nothing (no puerro, patata or jamón).
    expect(sumDinersByRecipe(withLeftoverBatches(weekWith(3, 'dinner', (posted as any).body)), 2).size).toBe(0)
  })

  it('a recipe with the same name is linked as «Sobras de otro día» (cooked), which buys nothing', async () => {
    const f = fakeApi({ 'GET /recipes': [jamon, { id: 'r-cp', name: 'Crema de puerros' }] })
    const r = await get('add_freezer_dish').handler({ day: 'jueves', meal: 'dinner', recipeName: 'crema de puerros', place: 'hecho' }, ctx(f.api))
    const posted = writes(f.calls).at(-1)!
    expect(posted.body).toEqual({ kind: 'recipe', recipeId: 'r-cp', variant: 'cooked' })
    expect(r.summary).toContain('"Crema de puerros", ya hecho')
    expect(sumDinersByRecipe(withLeftoverBatches(weekWith(3, 'dinner', { ...posted.body, recipeName: 'Crema de puerros' })), 2).get('r-cp')).toBeUndefined()
  })

  it('a recipe id the model passes counts only when its name is the same dish', async () => {
    const f = fakeApi({ 'GET /recipes/r-cpj': jamon, 'GET /recipes': [jamon] })
    await get('add_freezer_dish').handler({ dayIndex: 3, meal: 'dinner', recipeName: 'crema de puerros', recipeId: 'r-cpj', place: 'hecho' }, ctx(f.api))
    expect(writes(f.calls).at(-1)!.body).toEqual({ kind: 'note', text: 'Hecho en casa: Crema de puerros' })
  })

  it('«crema de puerros hecha» is searched and noted as «crema de puerros»', async () => {
    const f = fakeApi({ 'GET /recipes': [jamon] })
    await get('add_freezer_dish').handler({ dayIndex: 3, meal: 'dinner', recipeName: 'crema de puerros hecha', place: 'hecho' }, ctx(f.api))
    expect(f.calls.find((c) => c.path.startsWith('/recipes?'))!.path).toContain(encodeURIComponent('crema de puerros') + '&')
    expect(writes(f.calls).at(-1)!.body).toEqual({ kind: 'note', text: 'Hecho en casa: Crema de puerros' })
  })

  it('namesSameDish: no words of more in the recipe', () => {
    expect(namesSameDish('crema de puerros', 'Crema de puerros')).toBe(true)
    expect(namesSameDish('crema de puerros', 'Crema de puerros con jamón')).toBe(false)
    expect(namesSameDish('las lentejas', 'Lentejas')).toBe(true)
    expect(namesSameDish('lentejas', 'Lentejas estofadas')).toBe(false)
    expect(namesSameDish('albóndigas en salsa de tomate', 'Albondigas en salsa')).toBe(true)
    expect(namesSameDish('croqueta', 'Croquetas')).toBe(true)
    expect(namesSameDish('', 'Crema')).toBe(false)
  })

  it('the prompt sends «lo tengo hecho» / «me sobró» to add_freezer_dish with place «hecho»', () => {
    const { instructions } = buildSystemParts('ctx', 'whatsapp')
    expect(instructions).toMatch(/ya lo tiene hecho o que le sobro[^\n]*add_freezer_dish con place "hecho"/)
    expect(get('add_freezer_dish').parameters.properties.place.enum).toContain('hecho')
  })

  it('eval case: the reply that bought the jamón fails; the one with the note passes', () => {
    const c = MIMO_EVAL_CASES.find((x) => x.id === 'crema-puerros-hecha')!
    expect(c.check).toBe('plato-hecho')
    expect(mimoReplyProblems(c.badReply, c)).toEqual(expect.arrayContaining(['frase-prohibida']))
    expect(mimoReplyProblems('Hecho:\n- Jueves 22, cena: crema de puerros hecha en casa; no suma nada a la compra.', c, ['add_freezer_dish'])).toEqual([])
    expect(mimoReplyProblems('Hecho:\n- Jueves 22, cena: crema de puerros.', c, ['swap_meal'])).toEqual(['no-mira-menu', 'compra-lo-hecho'])
  })
})

describe('add_freezer_dish (PRO-82)', () => {
  it('«esta noche comemos táper de lentejas» → the dinner becomes the lentejas recipe «Del congelador»', async () => {
    const f = fakeApi({ 'GET /recipes': [{ id: 'r-lg', name: 'Lentejas guisadas' }] })
    const r = await get('add_freezer_dish').handler({ dayIndex: 5, meal: 'dinner', recipeName: 'lentejas' }, ctx(f.api))
    expect(writes(f.calls)).toEqual([
      { method: 'DELETE', path: '/menu/m1/day/5/meal/dinner', body: undefined },
      { method: 'POST', path: '/menu/m1/day/5/meal/dinner/dish', body: { kind: 'recipe', recipeId: 'r-lg', variant: 'freezer' } },
    ])
    expect(r.uiHint).toBe('menu')
    expect(r.summary).toContain('Lentejas guisadas')
    expect(r.summary).toContain('no suma nada a la lista de la compra')
  })

  it('«lo tenemos en la nevera» → place nevera saves a «Táper de la nevera» (PRO-240)', async () => {
    const f = fakeApi({ 'GET /recipes': [{ id: 'r-lg', name: 'Lentejas guisadas' }] })
    const r = await get('add_freezer_dish').handler({ dayIndex: 0, meal: 'lunch', recipeName: 'lentejas', place: 'nevera' }, ctx(f.api))
    expect(writes(f.calls).at(-1)).toEqual({
      method: 'POST', path: '/menu/m1/day/0/meal/lunch/dish', body: { kind: 'recipe', recipeId: 'r-lg', variant: 'fridge' },
    })
    expect(r.summary).toContain('taper de la nevera')
    expect(r.summary).not.toContain('congelador')
  })

  it('an empty meal is not cleared first; unknown dishes go as a «Táper: …» note', async () => {
    const f = fakeApi({ 'GET /recipes': [] })
    await get('add_freezer_dish').handler({ dayIndex: 1, meal: 'dinner', recipeName: 'cocido de la abuela' }, ctx(f.api))
    expect(writes(f.calls)).toEqual([
      { method: 'POST', path: '/menu/m1/day/1/meal/dinner/dish', body: { kind: 'note', text: 'Táper: Cocido de la abuela' } },
    ])
  })
})

describe('itemLabel with a line partly bought (PRO-199)', () => {
  it('says only what is missing', async () => {
    const { itemLabel } = await import('../services/assistant/appSkills.js')
    expect(itemLabel({ id: 'a', name: 'ajo', quantity: 40, unit: 'g', haveQuantity: 25 })).toBe('ajo (faltan 15 g; ya tienes 25 g)')
  })
})

describe('«Mis recetas» lists every own recipe (PRO-299)', () => {
  it('the page asks the API for them (?mine=1) instead of filtering the first 100 catalogue cards', async () => {
    const { buildQueryString } = await import('../../../web/src/lib/recipeQuery')
    expect(buildQueryString({ perPage: 100, mine: true })).toBe('?perPage=100&mine=1')
    expect(buildQueryString({ perPage: 100 })).toBe('?perPage=100')
  })
})
