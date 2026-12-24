/**
 * PRO-1537 (hogares de prueba, 2026-12-24): Mimo put a lubina in the menu
 * («Sin sal queda muy rica con ajo laminado, perejil, limón…») and the recipe
 * said «Sal · al gusto». A «sin X» of a dish the turn put in the menu takes X
 * out of the recipe, and the reply says so. Postgres version:
 * `mimoSaidWithout.smoke.ts`.
 */
import { describe, expect, it, vi } from 'vitest'
import { keepSaidWithout, linesWithout, placedRecipes, withoutMentions, type SaidWithoutDeps } from '../services/assistant/saidWithout.js'
import type { SkillResult } from '../services/assistant/types.js'

const LUBINA = [{ name: 'Lubina' }, { name: 'Patata' }, { name: 'Ajo' }, { name: 'Sal' }, { name: 'Aceite de oliva virgen extra' }]

/** What swap_meal returns: the saved menu and the slot it changed. */
function swapped(recipeId: string, recipeName: string): { name: string; result: SkillResult; isError: boolean } {
  const days: any[] = [{}, {}, {}, { dinner: { dishes: [{ kind: 'recipe', recipeId, recipeName }] } }, {}, {}, {}]
  return {
    name: 'swap_meal',
    isError: false,
    result: { data: { id: 'm1', days, change: { weekStart: '2026-12-21', date: '2026-12-25', dayIndex: 3, meal: 'dinner', dish: recipeName } }, summary: `Hecho. He puesto "${recipeName}" en la cena del jueves 25 de diciembre.`, uiHint: 'menu' },
  }
}

function deps(lines: Record<string, { name: string }[]>, summary = 'Hecho en los ingredientes de la copia del hogar: quitado Sal.'): SaidWithoutDeps & { removed: [string, string[]][] } {
  const removed: [string, string[]][] = []
  return {
    removed,
    lines: vi.fn(async (id: string) => lines[id] ?? []),
    remove: vi.fn(async (id: string, names: string[]) => {
      removed.push([id, names])
      return { data: { recipeId: `${id}-copia` }, summary, uiHint: 'recipe' as const }
    }),
  }
}

const ctx = { userId: 'u1', db: null } as any

describe('what the reply says a dish goes without', () => {
  it('«sin sal», «sin sal ni patata», «sin nada de nata», «sin las patatas»', () => {
    expect(withoutMentions('Sin sal queda muy rica con ajo laminado, perejil y limón.').map((m) => m.words[0])).toEqual(['sal'])
    expect(withoutMentions('La lubina va sin sal ni patata, por Antonio.').map((m) => m.words[0])).toEqual(['sal', 'patata'])
    expect(withoutMentions('Crema de calabaza sin nada de nata.').map((m) => m.words[0])).toEqual(['nata'])
    expect(withoutMentions('Va al horno sin las patatas.').map((m) => m.words[0])).toEqual(['patatas'])
  })

  it('a question or an offer is not what the dish is', () => {
    expect(withoutMentions('¿La quieres sin sal?')).toEqual([])
    expect(withoutMentions('Si la prefieres sin sal, te la cambio.')).toEqual([])
    expect(withoutMentions('Puedo hacerla sin patata.')).toEqual([])
    expect(withoutMentions('Sí, va sin sal.').map((m) => m.words[0])).toEqual(['sal'])
    expect(withoutMentions('Te he puesto la lubina. Nada más.')).toEqual([])
  })

  it('the line X means: the same name or one that starts with it, never a word in the middle', () => {
    expect(linesWithout(LUBINA, ['sal'])).toEqual([{ name: 'Sal' }])
    expect(linesWithout(LUBINA, ['patatas', 'ni'])).toEqual([{ name: 'Patata' }])
    expect(linesWithout(LUBINA, ['aceite'])).toEqual([{ name: 'Aceite de oliva virgen extra' }])
    expect(linesWithout([{ name: 'Salsa de soja' }], ['sal'])).toEqual([])
    expect(linesWithout([{ name: 'Caldo de pollo' }], ['pollo'])).toEqual([])
    expect(linesWithout(LUBINA, ['prisas'])).toEqual([])
  })

  it('the recipes the turn put in the menu: swap_meal and add_dish, not a failed or a read-only call', () => {
    const add = { name: 'add_dish', isError: false, result: { data: { recipeId: 'r2', recipeName: 'Ensalada verde', dayIndex: 3, meal: 'dinner' }, summary: 'Hecho', uiHint: 'menu' as const } }
    const read = { name: 'get_recipe_details', isError: false, result: { data: { recipeId: 'r3', recipeName: 'Otra' }, summary: 'ok', uiHint: 'recipe' as const } }
    const refused = { name: 'swap_meal', isError: false, result: { data: { recipeId: 'r4', recipeName: 'Gambas', conflicts: ['marisco'] }, summary: 'No he cambiado nada', uiHint: 'text' as const } }
    expect(placedRecipes([swapped('r1', 'Lubina al horno'), add, read, refused])).toEqual([
      { id: 'r1', name: 'Lubina al horno' },
      { id: 'r2', name: 'Ensalada verde' },
    ])
  })
})

describe('Mimo proposes and puts a dish «sin sal»: the recipe in the menu has no salt', () => {
  const reply = 'Te he puesto lubina al horno para la cena del 25. Sin sal queda muy rica con ajo laminado, perejil y limón.'

  it('takes the salt out of the recipe the menu has, and says it', async () => {
    const d = deps({ r1: LUBINA })
    const r = await keepSaidWithout(reply, [swapped('r1', 'Lubina al horno')], ctx, d)
    expect(d.removed).toEqual([['r1', ['Sal']]])
    expect(r.fixed).toBe(true)
    expect(r.text.startsWith(reply)).toBe(true)
    expect(r.text).toContain('Ojo: la receta de «Lubina al horno» llevaba sal; se lo he quitado en vuestra versión')
  })

  it('«sin sal y sin patata»: both go', async () => {
    const d = deps({ r1: LUBINA })
    await keepSaidWithout('La lubina de mañana va sin sal y sin patata.', [swapped('r1', 'Lubina al horno')], ctx, d)
    expect(d.removed).toEqual([['r1', ['Sal', 'Patata']]])
  })

  it('a recipe that already has no salt is left as it is', async () => {
    const d = deps({ r1: LUBINA.filter((l) => l.name !== 'Sal') })
    const r = await keepSaidWithout(reply, [swapped('r1', 'Lubina al horno')], ctx, d)
    expect(d.removed).toEqual([])
    expect(r).toEqual({ text: reply, fixed: false })
  })

  it('nothing put in the menu, or no «sin»: no lookup at all', async () => {
    const d = deps({ r1: LUBINA })
    expect(await keepSaidWithout(reply, [], ctx, d)).toEqual({ text: reply, fixed: false })
    expect(await keepSaidWithout('Te he puesto lubina al horno.', [swapped('r1', 'Lubina al horno')], ctx, d)).toEqual({ text: 'Te he puesto lubina al horno.', fixed: false })
    expect(d.lines).not.toHaveBeenCalled()
  })

  it('with two dishes, only the one the sentence names', async () => {
    const add = { name: 'add_dish', isError: false, result: { data: { recipeId: 'r2', recipeName: 'Ensalada de patata', dayIndex: 3, meal: 'dinner' }, summary: 'Hecho', uiHint: 'menu' as const } }
    const d = deps({ r1: LUBINA, r2: [{ name: 'Patata' }, { name: 'Sal' }] })
    await keepSaidWithout('He puesto la lubina y una ensalada. La lubina va sin sal.', [swapped('r1', 'Lubina al horno'), add], ctx, d)
    expect(d.removed).toEqual([['r1', ['Sal']]])
  })

  it('when it can\'t take it out, the reply says the recipe still has it', async () => {
    const d = deps({ r1: LUBINA }, 'No he cambiado nada en "Lubina al horno".')
    const r = await keepSaidWithout(reply, [swapped('r1', 'Lubina al horno')], ctx, d)
    expect(r.text).toContain('lleva sal y no he podido quitárselo')
  })
})
