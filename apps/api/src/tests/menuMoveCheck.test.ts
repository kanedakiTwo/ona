/**
 * PRO-1031 · Mover platos entre días: what the week says when a meal moves
 * (`moveWarnings`, one case per row of the proposal's table) and the slots
 * that don't take a dish (`moveClosedReason`).
 */
import { describe, expect, it } from 'vitest'
import { moveClosedReason, type DayMenu } from '@ona/shared'
import { moveWarnings, type MoveRecipe } from '../services/menuMoveCheck.js'

const r = (id: string, name: string, ings: string[], extra: Partial<MoveRecipe> = {}): MoveRecipe => ({
  id, name, ingredients: ings.map((ingredientName) => ({ ingredientName })), ...extra,
})
const RECIPES = new Map<string, MoveRecipe>([
  ['pollo1', r('pollo1', 'Pollo al horno', ['pollo', 'patata'])],
  ['pollo2', r('pollo2', 'Fajitas de pollo', ['pechuga de pollo', 'pimiento'])],
  ['lent', r('lent', 'Lentejas estofadas', ['lentejas', 'zanahoria'])],
  ['merl', r('merl', 'Merluza en salsa verde', ['merluza', 'perejil'])],
  ['coc', r('coc', 'Cocido madrileño', ['garbanzos', 'morcillo'], { totalTime: 110 })],
  ['nuez', r('nuez', 'Ensalada de nueces', ['lechuga', 'nueces'], { allergens: ['frutos_secos'] })],
  ['tort', r('tort', 'Tortilla de patatas', ['huevo', 'patata'])],
])
const dish = (id: string, extra: Record<string, unknown> = {}) => ({ kind: 'recipe' as const, recipeId: id, recipeName: RECIPES.get(id)!.name, ...extra })
const week = (slots: Record<string, string | Record<string, unknown>[]>): DayMenu[] => {
  const days: DayMenu[] = Array.from({ length: 7 }, () => ({}))
  for (const [key, v] of Object.entries(slots)) {
    const [d, meal] = key.split('.')
    days[Number(d)][meal] = { dishes: (typeof v === 'string' ? [dish(v)] : v) as any }
  }
  return days
}
const NONE = { restrictions: [] as string[] }
const kinds = (c: { warnings: { kind: string }[] }) => c.warnings.map((w) => w.kind)

describe('moveWarnings (PRO-1031)', () => {
  it('nothing to say when the week still fits', () => {
    const days = week({ '0.lunch': 'pollo1', '1.lunch': 'merl', '3.dinner': 'tort' })
    expect(moveWarnings(days, { day: 0, meal: 'lunch' }, { day: 2, meal: 'lunch' }, RECIPES, NONE)).toEqual({ warnings: [], confirm: null })
  })

  it('misma proteína: chicken onto a dinner whose lunch is chicken, and the move is not refused', () => {
    const days = week({ '0.lunch': 'pollo1', '3.lunch': 'pollo2', '3.dinner': 'tort' })
    const c = moveWarnings(days, { day: 0, meal: 'lunch' }, { day: 3, meal: 'dinner' }, RECIPES, NONE)
    expect(c.warnings[0]).toMatchObject({ kind: 'proteina_mismo_dia', text: 'El jueves ya hay pollo en la comida.', day: 3, meal: 'dinner' })
    expect(c.confirm).toBeNull()
  })

  it('swap: the meal that comes back is checked too', () => {
    // Monday's dinner (lentils) swaps with Thursday's (tortilla); Thursday's lunch is lentils too.
    const days = week({ '0.dinner': 'lent', '3.lunch': 'lent', '3.dinner': 'tort' })
    const c = moveWarnings(days, { day: 0, meal: 'dinner' }, { day: 3, meal: 'dinner' }, RECIPES, NONE)
    expect(kinds(c)).toContain('proteina_mismo_dia')
  })

  it('plato repetido: the same dish elsewhere in the week, not its leftovers', () => {
    const days = week({ '0.lunch': 'lent', '2.lunch': 'lent', '4.dinner': 'tort' })
    const c = moveWarnings(days, { day: 2, meal: 'lunch' }, { day: 3, meal: 'lunch' }, RECIPES, NONE)
    expect(c.warnings[0]).toMatchObject({ kind: 'plato_repetido', text: '«Lentejas estofadas» ya sale el lunes.' })

    const withLeftovers = week({ '0.lunch': 'lent', '1.dinner': [dish('lent', { variant: 'leftover', leftoverOf: { day: 0, meal: 'lunch' } })] })
    expect(moveWarnings(withLeftovers, { day: 1, meal: 'dinner' }, { day: 2, meal: 'dinner' }, RECIPES, NONE).warnings).toEqual([])
  })

  it('receta larga: only when the household gave its times and the day has little', () => {
    const days = week({ '5.lunch': 'coc' })
    const budgets = { 0: { mode: 'total' as const, minutes: 30 }, 1: { mode: 'total' as const, minutes: 30 } }
    const c = moveWarnings(days, { day: 5, meal: 'lunch' }, { day: 1, meal: 'lunch' }, RECIPES, { restrictions: [], timeBudgetByDay: budgets })
    expect(c.warnings[0]).toMatchObject({ kind: 'largo_con_tiempo', text: 'Son 110 min y el martes tenéis poco tiempo.' })
    // Without times said, nothing (the default «weekend» is the planner's, not the household's).
    expect(moveWarnings(days, { day: 5, meal: 'lunch' }, { day: 1, meal: 'lunch' }, RECIPES, NONE).warnings).toEqual([])
    // Already on a rushed day: not new, not said.
    const rushed = week({ '0.lunch': 'coc' })
    expect(moveWarnings(rushed, { day: 0, meal: 'lunch' }, { day: 1, meal: 'lunch' }, RECIPES, { restrictions: [], timeBudgetByDay: budgets }).warnings).toEqual([])
  })

  it('sobras antes de su plato: moving the dish after its leftovers', () => {
    const days = week({
      '0.lunch': 'coc',
      '1.lunch': [dish('coc', { variant: 'leftover', leftoverOf: { day: 0, meal: 'lunch', position: 0 } })],
    })
    const c = moveWarnings(days, { day: 0, meal: 'lunch' }, { day: 3, meal: 'lunch' }, RECIPES, NONE)
    expect(c.warnings[0]).toMatchObject({ kind: 'sobras_antes', text: 'Las sobras de «Cocido madrileño» quedan antes de cocinarlo.', day: 1, meal: 'lunch' })
  })

  it('alergia: asks a confirmation and goes first', () => {
    const days = week({ '0.lunch': 'pollo1', '2.lunch': 'nuez', '2.dinner': 'merl' })
    const c = moveWarnings(days, { day: 2, meal: 'lunch' }, { day: 0, meal: 'dinner' }, RECIPES, { restrictions: ['frutos secos'] })
    expect(c.confirm).toMatchObject({ kind: 'alergia', text: '«Ensalada de nueces» no encaja con «frutos secos», que tenéis apuntado en casa.' })
    expect(c.warnings[0].kind).toBe('alergia')
  })
})

describe('moveClosedReason (PRO-1031)', () => {
  const fixed = { dishes: [{ kind: 'note', text: 'Fijo: yogur con cereales', fixed: { items: [{ name: 'yogur', quantity: 1, unit: 'u' }] } }] }
  const days = week({ '0.lunch': 'pollo1' })
  days[1].breakfast = fixed as any

  it('a skipped day and a comida fija do not take the dish; anything else does', () => {
    expect(moveClosedReason(days, [4], { day: 0, meal: 'lunch' }, { day: 4, meal: 'lunch' })).toBe('saltado')
    expect(moveClosedReason(days, [], { day: 0, meal: 'lunch' }, { day: 1, meal: 'breakfast' })).toBe('fija')
    expect(moveClosedReason(days, [], { day: 1, meal: 'breakfast' }, { day: 2, meal: 'breakfast' })).toBe('fija')
    expect(moveClosedReason(days, [4], { day: 0, meal: 'lunch' }, { day: 3, meal: 'dinner' })).toBeNull()
  })
})
