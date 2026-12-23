/**
 * PRO-1524 (Óscar, flexitariano, 2026-12-23): «La única carne de la semana es
 * el pavo en salsa con champiñones del viernes», with costillas de cerdo,
 * panceta and morcilla in Thursday's arroz al horno. Which dishes carry meat,
 * fish or an ingredient comes from the ingredients of every recipe of the
 * menu (find_in_week_menu), never from the dish names.
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('../services/scopeResolver.js', () => ({
  resolveScope: vi.fn(async (userId: string) => ({ kind: 'user', value: userId })),
  scopeWhere: vi.fn(() => ({})),
  getPrimaryHouseholdId: vi.fn(async () => null),
}))
vi.mock('../services/menuNames.js', () => ({ fillRecipeNames: vi.fn(async (days: unknown) => days) }))

import { buildSystemParts, MENU_FOOD_RULE } from '../services/assistant/systemPrompt.js'
import { findInWeekMenuSkill, foodHitOf, foodRules } from '../services/assistant/menuFoodSkills.js'
import { skills } from '../services/assistant/skills.js'
import { READ_ONLY_TOOLS } from '../services/assistant/claims.js'
import { CORE_TOOLS } from '../services/assistant/toolGroups.js'

/** Same mock db as assistant-skills.test.ts: each awaited query takes the next response. */
function makeDb(...responses: any[]) {
  const queue = [...responses]
  const node: any = new Proxy({}, {
    get(_, prop) {
      if (prop === 'then') return (resolve: any, reject?: any) => (queue.length ? Promise.resolve(queue.shift()).then(resolve, reject) : Promise.reject(new Error('mockDb: queue empty')))
      return () => node
    },
  })
  return node
}

const ing = (ingredientName: string, extra: { allergenTags?: string[]; containsTags?: string[] } = {}) => ({ ingredientName, ...extra })
const recipe = (name: string, names: string[], stepTexts: string[] = []) => ({ name, ingredients: names.map((n) => ing(n)), stepTexts })

describe('foodHitOf: what carries the food, ingredient by ingredient', () => {
  it('the arroz al horno of the 24th: costillas, panceta and morcilla are meat', () => {
    const r = recipe('Arroz al horno', ['Arroz bomba', 'Costillas de cerdo', 'Panceta', 'Morcilla de cebolla', 'Garbanzos cocidos', 'Tomate', 'Ajo'])
    expect(foodHitOf(r, foodRules('carne'))?.what).toEqual(['Costillas de cerdo', 'Panceta', 'Morcilla de cebolla'])
    expect(foodHitOf(r, foodRules('cerdo'))?.what).toEqual(['Costillas de cerdo', 'Panceta', 'Morcilla de cebolla'])
    expect(foodHitOf(r, foodRules('pescado'))).toBeNull()
  })

  it('a vegetable dish with «garbanzos cocidos» or «avena» is not meat', () => {
    expect(foodHitOf(recipe('Potaje', ['Garbanzos cocidos', 'Espinacas', 'Huevo']), foodRules('carne'))).toBeNull()
    expect(foodHitOf(recipe('Porridge', ['Copos de avena', 'Leche']), foodRules('carne'))).toBeNull()
  })

  it('every fish counts as «pescado», and what a compound ingredient contains too', () => {
    expect(foodHitOf(recipe('Arroz con bacalao', ['Arroz', 'Bacalao desalado']), foodRules('pescado'))?.what).toEqual(['Bacalao desalado'])
    const croquetas = { name: 'Croquetas caseras', ingredients: [ing('Bechamel'), ing('Relleno de croqueta', { containsTags: ['pollo'] })], stepTexts: [] }
    expect(foodHitOf(croquetas, foodRules('carne'))?.what).toEqual(['Relleno de croqueta'])
  })

  it('what the steps name and the ingredients don\'t counts', () => {
    const r = recipe('Crema de calabaza', ['Calabaza', 'Cebolla'], ['Cuece la calabaza en caldo de pollo.'])
    expect(foodHitOf(r, foodRules('carne'))?.what[0]).toMatch(/lo nombran los pasos/)
  })

  it('an ingredient: «calabacín» with or without accent', () => {
    expect(foodHitOf(recipe('Pisto', ['Calabacín', 'Pimiento rojo']), foodRules('calabacin'))?.what).toEqual(['Calabacín'])
  })
})

describe('find_in_week_menu: a week of 14 dishes', () => {
  const dish = (id: string, name: string, variant?: string) => ({ kind: 'recipe', recipeId: id, recipeName: name, ...(variant ? { variant } : {}) })
  const week: Array<[string, string, string[]]> = [
    ['r-1', 'Lentejas con verduras', ['Lentejas', 'Zanahoria', 'Cebolla']],
    ['r-2', 'Tortilla de patatas', ['Huevo', 'Patata', 'Cebolla']],
    ['r-3', 'Pasta con tomate', ['Espaguetis', 'Tomate triturado', 'Albahaca']],
    ['r-4', 'Crema de calabacín', ['Calabacín', 'Puerro', 'Patata']],
    ['r-5', 'Arroz con bacalao', ['Arroz', 'Bacalao desalado', 'Pimiento']],
    ['r-6', 'Ensalada de garbanzos', ['Garbanzos cocidos', 'Tomate', 'Pepino']],
    ['r-7', 'Arroz al horno', ['Arroz bomba', 'Costillas de cerdo', 'Panceta', 'Morcilla de cebolla', 'Garbanzos cocidos', 'Tomate']],
    ['r-8', 'Revuelto de setas', ['Huevo', 'Champiñones', 'Ajo']],
    ['r-9', 'Pavo en salsa con champiñones', ['Pechuga de pavo', 'Champiñones', 'Nata para cocinar']],
    ['r-10', 'Salmón al horno', ['Salmón', 'Limón', 'Patata']],
    ['r-11', 'Pisto con huevo', ['Calabacín', 'Pimiento rojo', 'Huevo']],
    ['r-12', 'Hummus con crudités', ['Garbanzos cocidos', 'Tahini', 'Zanahoria']],
    ['r-13', 'Gazpacho', ['Tomate', 'Pepino', 'Pimiento verde']],
    ['r-14', 'Berenjenas rellenas', ['Berenjena', 'Cebolla', 'Queso rallado']],
  ]
  const days = Array.from({ length: 7 }, (_, i) => ({
    lunch: { dishes: [dish(week[i * 2][0], week[i * 2][1])] },
    dinner: { dishes: [dish(week[i * 2 + 1][0], week[i * 2 + 1][1])] },
  }))
  const db = () =>
    makeDb(
      [{ id: 'm-1', days, skippedDays: [] }],
      week.map(([id, name]) => ({ id, name, allergens: [] })),
      week.flatMap(([recipeId, , names]) => names.map((ingredientName) => ({ recipeId, ingredientName, allergenTags: [], containsTags: [] }))),
      [],
    )

  it('names the arroz al horno with its costillas, panceta and morcilla, and the pavo, at the first call', async () => {
    const r = await findInWeekMenuSkill.handler({ foods: ['carne'], day: '2026-12-21' }, { userId: 'u-1', db: db() })
    expect(r.data.checked).toBe(14)
    expect(r.data.found.carne.map((d: any) => d.label)).toEqual(['Arroz al horno', 'Pavo en salsa con champiñones'])
    expect(r.summary).toContain('de los 14 platos con receta de la semana del lunes 21 de diciembre')
    expect(r.summary).toContain('«carne»: lo llevan 2 de 14 platos')
    expect(r.summary).toContain('- jueves 24 de diciembre, comida: Arroz al horno: Costillas de cerdo, Panceta, Morcilla de cebolla')
    expect(r.summary).toContain('- viernes 25 de diciembre, comida: Pavo en salsa con champiñones: Pechuga de pavo')
    expect(r.summary).toMatch(/no digas "el unico"/)
  })

  it('carne and pescado in one call; a leftover and a note are said as such', async () => {
    const withExtras = days.map((d, i) => (i === 5 ? { ...d, dinner: { dishes: [dish('r-7', 'Arroz al horno', 'leftover'), { kind: 'note', text: 'Pizza fuera' }] } } : d))
    const r = await findInWeekMenuSkill.handler(
      { foods: ['carne', 'pescado'], day: '2026-12-21' },
      {
        userId: 'u-1',
        db: makeDb(
          [{ id: 'm-1', days: withExtras, skippedDays: [] }],
          week.map(([id, name]) => ({ id, name, allergens: [] })),
          week.flatMap(([recipeId, , names]) => names.map((ingredientName) => ({ recipeId, ingredientName, allergenTags: [], containsTags: [] }))),
          [],
        ),
      },
    )
    expect(r.data.found.carne.map((d: any) => d.label)).toEqual(['Arroz al horno', 'Pavo en salsa con champiñones', 'Arroz al horno (sobras)'])
    expect(r.data.found.pescado.map((d: any) => d.label)).toEqual(['Arroz con bacalao', 'Salmón al horno'])
    expect(r.summary).toContain('No los he podido mirar (son notas, sin receta): sábado 26 de diciembre, cena: Pizza fuera')
  })

  it('says so when there is no menu that week', async () => {
    const r = await findInWeekMenuSkill.handler({ foods: ['carne'], day: '2026-12-21' }, { userId: 'u-1', db: makeDb([]) })
    expect(r.summary).toBe('No hay menu para la semana del lunes 21 de diciembre: no hay platos que mirar.')
  })

  it('asks what to look for without a food', async () => {
    const r = await findInWeekMenuSkill.handler({ foods: [] }, { userId: 'u-1', db: makeDb() })
    expect(r.summary).toMatch(/Dime que alimento/)
  })
})

describe('Mimo looks it up, every turn', () => {
  it('is a read-only tool of the core', () => {
    expect(skills.map((s) => s.name)).toContain('find_in_week_menu')
    expect(READ_ONLY_TOOLS.has('find_in_week_menu')).toBe(true)
    expect(CORE_TOOLS).toContain('find_in_week_menu')
  })

  for (const mode of ['text', 'voice', 'whatsapp'] as const) {
    it(`${mode}: the rule is in the cached instructions`, () => {
      const { instructions } = buildSystemParts('ctx', mode)
      expect(instructions).toContain(MENU_FOOD_RULE)
    })
  }

  it('never from the dish names nor «la única carne»', () => {
    expect(MENU_FOOD_RULE).toMatch(/find_in_week_menu/)
    expect(MENU_FOOD_RULE).toMatch(/por el nombre de los platos/)
    expect(MENU_FOOD_RULE).toMatch(/la unica carne es/)
    expect(MENU_FOOD_RULE).toMatch(/Nombra todos los platos que lo llevan/)
  })
})
