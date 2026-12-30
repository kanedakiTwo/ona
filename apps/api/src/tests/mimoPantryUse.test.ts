/**
 * PRO-1550 (Familia Ruiz, 2026-12-26 and 27): «quita los 500 g de tomate de
 * la comida» and «ya hemos comido la boloñesa» took the whole 2,2 kg of
 * tomate triturado and the 5,75 zanahorias out of the house. Mimo's
 * update_pantry remove with an amount takes out only that amount; without
 * one, «se acabó», it still takes the row out. A cooked dish is log_cooked.
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('../services/recipeImport.js', () => ({ createRecipeFromParts: vi.fn() }))
vi.mock('../services/assistant/restrictionConflicts.js', () => ({ restrictionConflicts: vi.fn(async () => []) }))
import { appSkills } from '../services/assistant/appSkills.js'
import type { AppApi } from '../services/assistant/appApi.js'

const tool = (name: string) => appSkills.find((s) => s.name === name)!

function fakeApi(pantry: unknown[]) {
  const calls: { method: string; path: string; body?: unknown }[] = []
  const api: AppApi = async (method, path, body) => {
    calls.push({ method, path, body })
    return (method === 'GET' && path === '/pantry' ? pantry : {}) as any
  }
  return { api, writes: () => calls.filter((c) => c.method !== 'GET') }
}
const ctx = (api: AppApi) => ({ userId: 'u1', db: null, api }) as any

describe('update_pantry remove with an amount (PRO-1550)', () => {
  it('2200 g of tomate triturado minus 500 g leaves 1700 g; the tomatoes are not touched', async () => {
    const f = fakeApi([
      { id: 'p-tt', name: 'Tomate triturado', quantity: 2200, unit: 'g' },
      { id: 'p-t', name: 'Tomate', quantity: 4, unit: 'u' },
    ])
    const r = await tool('update_pantry').handler({ action: 'remove', name: 'tomate triturado', quantity: 500, unit: 'g' }, ctx(f.api))
    expect(f.writes()).toEqual([{ method: 'PATCH', path: '/pantry/p-tt', body: { quantity: 1700 } }])
    expect(r.summary).toContain('quedan 1700 g')
  })

  it('in kg too, and in a batch; all of it or no amount takes the row out', async () => {
    const f = fakeApi([
      { id: 'p-tt', name: 'Tomate triturado', quantity: 2.2, unit: 'kg' },
      { id: 'p-ar', name: 'Arroz', quantity: 400, unit: 'g' },
      { id: 'p-ac', name: 'Aceite', quantity: 1, unit: 'l' },
    ])
    await tool('update_pantry').handler(
      { action: 'remove', items: [{ name: 'tomate triturado', quantity: 500, unit: 'g' }, { name: 'arroz', quantity: 400, unit: 'g' }, { name: 'aceite' }] },
      ctx(f.api),
    )
    expect(f.writes()).toEqual([
      { method: 'PATCH', path: '/pantry/p-tt', body: { quantity: 1.7 } },
      { method: 'DELETE', path: '/pantry/p-ar', body: undefined },
      { method: 'DELETE', path: '/pantry/p-ac', body: undefined },
    ])
  })

  it('an amount that does not compare with the row changes nothing', async () => {
    const f = fakeApi([{ id: 'p-z', name: 'Zanahoria', quantity: 5.75, unit: 'u' }])
    const r = await tool('update_pantry').handler({ action: 'remove', name: 'zanahoria', quantity: 125, unit: 'g' }, ctx(f.api))
    expect(f.writes()).toEqual([])
    expect(r.summary).toContain('no he cambiado nada')
  })

  it('the tools tell Mimo a cooked dish is log_cooked, which takes out only the recipe', () => {
    expect(tool('update_pantry').description).toContain('log_cooked')
    expect(tool('log_cooked').description).toMatch(/solo lo que lleva la receta/)
  })
})
