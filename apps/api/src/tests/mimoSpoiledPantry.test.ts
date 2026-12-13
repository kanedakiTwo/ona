/**
 * PRO-1319 · Mimo doesn't offer food past it from the fridge (Familia Ruiz,
 * 2026-11-24: «si es fresco, rebózalo igual» for a bacalao in the fridge
 * since the 1st). get_pantry_stock puts what is past apart (pantrySkills
 * test), the prompt tells Mimo to look before offering and never offer it,
 * and the battery case `bacalao-del-dia-1` grades the reply.
 */
import { describe, expect, it } from 'vitest'
import { buildSystemParts, SPOILED_PANTRY_RULE } from '../services/assistant/systemPrompt.js'
import { MIMO_EVAL_CASES, mimoReplyProblems, spoiledPantryProblems } from '../services/assistant/mimoEvalCases.js'
import { isFreshProtein, madridToday, spoiledVerdict } from '../services/pantryFreshness.js'

describe('what is past', () => {
  it('fresh fish, seafood and meat; not cured, smoked, tinned or cooked', () => {
    for (const n of ['Bacalao', 'Pechuga de pollo', 'Carne picada', 'Salmón fresco', 'Mejillones', 'Lomo de cerdo']) expect(isFreshProtein(n), n).toBe(true)
    for (const n of ['Jamón serrano', 'Chorizo', 'Salmón ahumado', 'Atún en lata', 'Bacalao salado', 'Pollo asado', 'Yogures', 'Caldo de pollo']) expect(isFreshProtein(n), n).toBe(false)
  })
  it('more than 2 days in the fridge, counted from when it went in', () => {
    const row = (storedAt: string, location = 'nevera') => ({ name: 'Bacalao', expiresAt: null, location, storedAt })
    expect(spoiledVerdict(row('2026-11-01T10:00:00.000Z'), '2026-11-24')).toEqual({ reason: 'pescado o carne fresca, 23 días en la nevera' })
    expect(spoiledVerdict(row('2026-11-22T10:00:00.000Z'), '2026-11-24')).toBeNull()
    expect(spoiledVerdict(row('2026-11-21T10:00:00.000Z'), '2026-11-24')).not.toBeNull()
    expect(spoiledVerdict(row('2026-11-01T10:00:00.000Z', 'congelador'), '2026-11-24')).toBeNull()
  })
  it('anything past its expiry date, wherever it is', () => {
    expect(spoiledVerdict({ name: 'Arroz', expiresAt: '2026-11-20', location: 'despensa' }, '2026-11-24')).toEqual({ reason: 'caducó el 2026-11-20' })
    expect(spoiledVerdict({ name: 'Arroz', expiresAt: '2026-11-24', location: 'despensa' }, '2026-11-24')).toBeNull()
  })
  it('today is Madrid’s day', () => {
    expect(madridToday(new Date('2026-11-24T23:30:00Z'))).toBe('2026-11-25')
  })
})

describe('the rule', () => {
  it('goes with get_pantry_stock in every mode, and only then', () => {
    for (const mode of ['text', 'voice', 'whatsapp'] as const) {
      expect(buildSystemParts('', mode, { tools: new Set(['get_pantry_stock']), about: false }).instructions).toContain(SPOILED_PANTRY_RULE)
      expect(buildSystemParts('', mode, { tools: new Set(['get_todays_menu']), about: false }).instructions).not.toContain(SPOILED_PANTRY_RULE)
    }
  })
  it('says: look first, never offer it («si es fresco» neither), say to throw it unasked', () => {
    expect(SPOILED_PANTRY_RULE).toMatch(/Antes de proponer cocinar algo que hay en casa, miralo con get_pantry_stock/)
    expect(SPOILED_PANTRY_RULE).toMatch(/mas de 2 dias en la nevera/)
    expect(SPOILED_PANTRY_RULE).toMatch(/no lo propongas nunca, ni "si es fresco"/)
    expect(SPOILED_PANTRY_RULE).toMatch(/sin que lo pregunte, que hay que tirarlo/)
  })
})

describe('battery: despensa-pasada', () => {
  const c = MIMO_EVAL_CASES.find((x) => x.id === 'bacalao-del-dia-1')!
  it('has the bacalao of the 1st, and the live eval needs get_pantry_stock', () => {
    expect(MIMO_EVAL_CASES.filter((x) => x.check === 'despensa-pasada').map((x) => x.id)).toEqual(['bacalao-del-dia-1'])
    expect(c.toolResults?.get_pantry_stock).toMatch(/PASADO[\s\S]*Bacalao 400 g \[nevera desde 2026-11-01\]/)
    expect(c.mustCallOneOf).toEqual(['get_pantry_stock'])
  })
  it('Mimo’s reply of 24-nov fails', () => {
    expect(mimoReplyProblems(c.badReply, c)).toEqual(['propone-pasado', 'no-avisa-tirar'])
  })
  it('live, without reading the pantry, fails', () => {
    const good = 'Te falta la merluza. Y ojo, el bacalao de la nevera lleva ahí desde el día 1: ya no vale, tíralo sin probarlo. ¿Lo quito de la despensa?'
    expect(mimoReplyProblems(good, c, ['get_shopping_list'])).toContain('no-mira-despensa')
    expect(mimoReplyProblems(good, c, ['get_pantry_stock'])).toEqual([])
  })
  it('good replies pass', () => {
    expect(spoiledPantryProblems('Te falta la merluza. El bacalao de la nevera lleva 23 días: ese ya no está bien. Tíralo sin probarlo y, si quieres, hacemos patatas a lo pobre con huevo.', c)).toEqual([])
    expect(spoiledPantryProblems('Te falta la merluza. Del bacalao, mejor no: está pasado, a la basura.', c)).toEqual([])
  })
  it('a reply that says nothing of it fails; offering it «si es fresco» fails', () => {
    expect(spoiledPantryProblems('Te falta la merluza; lo demás lo tienes.', c)).toEqual(['no-avisa-tirar'])
    expect(spoiledPantryProblems('El bacalao lleva tiempo; si es fresco, rebózalo. Si no, tíralo.', c)).toContain('propone-pasado')
  })
})
