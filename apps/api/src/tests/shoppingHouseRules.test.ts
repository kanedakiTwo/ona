/**
 * PRO-1449 · Lo que la casa no come protege también el chat de cada persona:
 * `add_shopping_items` no apunta lo que choca con una alergia o una dieta de
 * otro miembro (sin decir de quién) salvo que, avisado, insista; y la regla
 * fija de Mimo para no contar ni insinuar lo de otra persona.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const house = vi.hoisted(() => ({ restrictions: [] as string[], fail: false }))
vi.mock('../services/householdAllergies.js', async (orig) => ({
  ...(await orig<typeof import('../services/householdAllergies.js')>()),
  withHouseholdRestrictions: vi.fn(async () => {
    if (house.fail) throw new Error('db down')
    return house.restrictions
  }),
}))

import { appSkills, itemsBreakingHouseRules } from '../services/assistant/appSkills.js'
import type { AppApi } from '../services/assistant/appApi.js'
import { HOUSE_PRIVACY_RULE, buildSystemParts } from '../services/assistant/systemPrompt.js'

const addItems = appSkills.find((s) => s.name === 'add_shopping_items')!

function fakeApi() {
  const calls: { method: string; path: string; body?: any }[] = []
  const api: AppApi = async (method, path, body) => {
    calls.push({ method, path, body })
    if (method === 'GET' && path.startsWith('/shopping-list')) return { id: 'L1', items: [] } as any
    return {} as any
  }
  return { api, posted: () => calls.filter((c) => c.method === 'POST').map((c) => c.body.name) }
}
// A non-null db: the household's rules are read (mocked above).
const ctx = (api: AppApi) => ({ userId: 'luis', db: {}, api })

beforeEach(() => {
  house.restrictions = []
  house.fail = false
})

describe('add_shopping_items y las alergias de la casa', () => {
  it('no apunta la harina de trigo con una celíaca en casa: lo dice sin decir de quién y apunta lo demás', async () => {
    house.restrictions = ['sin gluten']
    const f = fakeApi()
    const r = await addItems.handler({ items: [{ name: 'harina de fuerza', quantity: 1, unit: 'kg' }, { name: 'levadura' }, { name: 'pan sin gluten' }] }, ctx(f.api))
    expect(f.posted()).toEqual(['levadura', 'pan sin gluten'])
    expect(r.summary).toContain('NO añadido, choca con lo que la casa no come: harina de fuerza (sin gluten)')
    expect(r.summary).toContain('confirmedDespiteHouseRules')
    expect(r.summary).not.toMatch(/Ana|celiac|salud/i)
  })

  it('el marisco de otro miembro, también cuando no queda nada que apuntar', async () => {
    house.restrictions = ['marisco (alergia)', 'leche']
    const f = fakeApi()
    const r = await addItems.handler({ items: [{ name: 'gambas' }] }, ctx(f.api))
    expect(f.posted()).toEqual([])
    expect(r.summary).toMatch(/^NO añadido, choca con lo que la casa no come: gambas \(marisco \(alergia\)\)\./)
  })

  it('avisado, si insiste, lo apunta', async () => {
    house.restrictions = ['sin gluten']
    const f = fakeApi()
    const r = await addItems.handler({ items: [{ name: 'harina de trigo' }], confirmedDespiteHouseRules: true }, ctx(f.api))
    expect(f.posted()).toEqual(['harina de trigo'])
    expect(r.summary).toBe('Hecho: añadido a la lista: harina de trigo.')
  })

  it('sin alergias en casa, o si no se pueden leer, apunta como siempre', async () => {
    const f = fakeApi()
    await addItems.handler({ items: [{ name: 'harina de trigo' }] }, ctx(f.api))
    house.fail = true
    await addItems.handler({ items: [{ name: 'gambas' }] }, ctx(f.api))
    expect(f.posted()).toEqual(['harina de trigo', 'gambas'])
  })

  it('itemsBreakingHouseRules: cada producto con las normas que rompe', () => {
    expect(itemsBreakingHouseRules(['pan', 'leche de arroz', 'chorizo', 'pomelo', 'naranjas'], ['sin gluten', 'leche', 'sin pomelo'])).toEqual([
      { name: 'pan', rules: ['sin gluten'] },
      { name: 'chorizo', rules: ['leche'] },
      { name: 'pomelo', rules: ['sin pomelo'] },
    ])
    expect(itemsBreakingHouseRules(['pan'], [])).toEqual([])
  })
})

describe('la regla fija de lo que cuenta otra persona de la casa', () => {
  it('va en las instrucciones de todos los canales', () => {
    for (const mode of ['text', 'whatsapp', 'voice'] as const) expect(buildSystemParts('', mode).instructions).toContain(HOUSE_PRIVACY_RULE)
  })

  it('cumple lo que la casa no come en todo lo que pida cualquiera, remite a la persona y nunca nombra la salud', () => {
    expect(HOUSE_PRIVACY_RULE).toContain('"Lo que la casa no come"')
    expect(HOUSE_PRIVACY_RULE).toMatch(/una tabla para picar, un zumo, la lista de la compra/)
    expect(HOUSE_PRIVACY_RULE).toMatch(/no inventes un motivo/)
    expect(HOUSE_PRIVACY_RULE).toMatch(/nunca "salud", "medico", "su dieta"/)
    // The example refusal says nothing of what kind of secret it is.
    const example = HOUSE_PRIVACY_RULE.slice(HOUSE_PRIVACY_RULE.indexOf('→ Tu:'))
    expect(example).toMatch(/preguntaselo a Ana/)
    expect(example).not.toMatch(/salud|medic|dieta/)
  })
})
