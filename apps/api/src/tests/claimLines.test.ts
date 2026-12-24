/**
 * PRO-1532 (revisor de Mimo, `checkin.confirma_quitar_sin_accion`): Mimo said
 * it took a dish out of the menu when the person said no to placing it on
 * another day, with no tool doing it. Each line of the reply that says a
 * change has to be backed by a call of the same turn that made it.
 */
import { describe, it, expect, vi } from 'vitest'
import { runToolLoop, unbackedLinesNote } from '../services/assistant/engine.js'
import { claimLines, claimsAction, NOT_YET_DONE_REPLY, unbackedClaimLines, withoutClaimLines, type ToolOutcome } from '../services/assistant/claims.js'
import type { SkillDefinition } from '../services/assistant/types.js'

const usage = { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }
const text = (t: string) => ({ content: [{ type: 'text', text: t }], usage, stop_reason: 'end_turn' })
const tools = (...calls: { id: string; name: string }[]) => ({
  content: calls.map((c) => ({ type: 'tool_use', id: c.id, name: c.name, input: {} })),
  usage,
  stop_reason: 'tool_use',
})

function skill(name: string): SkillDefinition {
  return { name, description: name, parameters: { type: 'object', properties: {} }, handler: vi.fn(async () => ({ data: null, summary: `Hecho: ${name}`, uiHint: 'text' as const })) }
}

function fakeClient(responses: any[]) {
  const calls: any[] = []
  return {
    calls,
    client: { messages: { create: vi.fn(async (args: any) => { calls.push(structuredClone(args)); const next = responses.shift(); if (!next) throw new Error('no more fake responses'); return next }) } },
  }
}

const base = (client: any, skills: SkillDefinition[], message = 'No hace falta') => ({
  client,
  system: 'sys',
  tools: [],
  messages: [{ role: 'user' as const, content: message }],
  skills,
  ctx: { userId: 'u1', db: null },
})

const ok = (name: string): ToolOutcome => ({ name, summary: 'Hecho', error: false })

describe('claimLines (PRO-1532)', () => {
  it('each «- …» under «Hecho:» and each sentence that claims a change', () => {
    expect(claimLines('Hecho:\n- Miércoles 23, comida: quitada, coméis fuera\n- Leche añadida a la lista\n\n¿Algo más?'))
      .toEqual(['Miércoles 23, comida: quitada, coméis fuera', 'Leche añadida a la lista'])
    expect(claimLines('Vale, lo quito del menú. La cena del miércoles es asado de cerdo.')).toEqual(['Vale, lo quito del menú.'])
    expect(claimLines('Para hoy:\n- Lentejas\n- Fruta')).toEqual([])
  })

  it('«lo quito» as a statement is a claim; as a question, an offer or a «no», it is not', () => {
    expect(claimsAction('Vale, lo quito del menú.')).toBe(true)
    expect(claimsAction('Entonces te lo quito.')).toBe(true)
    expect(claimsAction('Quito el pollo especiado del menú.')).toBe(true)
    expect(claimsAction('¿Lo quito del menú?')).toBe(false)
    expect(claimsAction('Si quieres, lo quito del menú.')).toBe(false)
    expect(claimsAction('Vale, no lo quito.')).toBe(false)
  })
})

describe('unbackedClaimLines: every claim line has a tool of the turn (PRO-1532)', () => {
  it('fails a line with no tool behind it, next to one that has it', () => {
    const reply = 'Hecho:\n- Miércoles 23, comida: quitada, coméis fuera\n- Pollo especiado: quitado del menú'
    expect(unbackedClaimLines(reply, [ok('clear_meal')])).toEqual([])
    expect(unbackedClaimLines(reply, [ok('mark_meal_eaten')])).toEqual(['Miércoles 23, comida: quitada, coméis fuera', 'Pollo especiado: quitado del menú'])
    expect(unbackedClaimLines('Hecho:\n- Leche añadida a la lista\n- Pollo especiado: quitado del menú', [ok('add_shopping_items')]))
      .toEqual(['Pollo especiado: quitado del menú'])
  })

  it('«lo quito del menú» needs a tool that takes dishes out', () => {
    expect(unbackedClaimLines('Vale, lo quito del menú.', [ok('update_pantry')])).toEqual(['Vale, lo quito del menú.'])
    expect(unbackedClaimLines('Vale, lo quito del menú.', [ok('set_meal_note')])).toEqual(['Vale, lo quito del menú.'])
    expect(unbackedClaimLines('Vale, lo quito del menú.', [ok('clear_meal')])).toEqual([])
    expect(unbackedClaimLines('Vale, lo quito del menú.', [ok('remove_dish')])).toEqual([])
  })

  it('a failed call or one that changed nothing backs nothing', () => {
    expect(unbackedClaimLines('Hecho:\n- Sábado, cena: quitada', [{ name: 'clear_meal', summary: 'boom', error: true }])).toEqual(['Sábado, cena: quitada'])
    expect(unbackedClaimLines('Hecho:\n- Sábado, cena: quitada', [{ name: 'clear_meal', summary: 'No he encontrado esa cena.', error: false }])).toEqual(['Sábado, cena: quitada'])
  })

  it('lines that say nothing it can match, or tools it cannot place, are not judged', () => {
    expect(unbackedClaimLines('Hecho: he quitado el muslo de pollo de lo que tenéis en casa.', [ok('update_pantry')])).toEqual([])
    expect(unbackedClaimLines('Hecho:\n- Aviso de la cena a las 19:00', [ok('set_alert_time')])).toEqual([])
    expect(unbackedClaimLines('Hecho:\n- Jueves 15, comida: Entrecot a la plancha', [ok('swap_meal')])).toEqual([])
    expect(unbackedClaimLines('Hecho:\n- Alergia al marisco guardada en tu ficha', [ok('update_memory')])).toEqual([])
  })
})

describe('withoutClaimLines (PRO-1532)', () => {
  it('drops the unbacked lines, and a «Hecho:» left empty', () => {
    expect(withoutClaimLines('Hecho:\n- Leche añadida a la lista\n- Pollo especiado: quitado del menú', ['Pollo especiado: quitado del menú']))
      .toBe(`Hecho:\n- Leche añadida a la lista\n\n${NOT_YET_DONE_REPLY}`)
    expect(withoutClaimLines('Hecho:\n- Pollo especiado: quitado del menú\n\nLa cena del miércoles es asado.', ['Pollo especiado: quitado del menú']))
      .toBe(`La cena del miércoles es asado.\n\n${NOT_YET_DONE_REPLY}`)
    expect(withoutClaimLines('Vale, lo quito del menú. Mañana cenáis asado.', ['Vale, lo quito del menú.'])).toBe(`Mañana cenáis asado.\n\n${NOT_YET_DONE_REPLY}`)
  })
})

describe('the engine (PRO-1532)', () => {
  it('«No hace falta» to placing the chicken again: «lo quito del menú» with only mark_meal_eaten never goes out', async () => {
    const claim = 'Apuntado que habéis cenado la ensalada. Vale, lo quito del menú.'
    const f = fakeClient([tools({ id: 'e1', name: 'mark_meal_eaten' }), text(claim), text(claim)])
    const r = await runToolLoop(base(f.client, [skill('mark_meal_eaten')]))
    expect(f.calls).toHaveLength(3)
    expect(JSON.stringify(f.calls[2].messages.at(-1))).toContain(unbackedLinesNote(['Vale, lo quito del menú.']).slice(0, 60))
    expect(r.message).toBe(`Apuntado que habéis cenado la ensalada.\n\n${NOT_YET_DONE_REPLY}`)
    expect(r.corrections).toEqual(['claim_retry', 'unbacked_line'])
  })

  it('the extra round does it with the tool: the reply goes out', async () => {
    const f = fakeClient([tools({ id: 'e1', name: 'mark_meal_eaten' }), text('Vale, lo quito del menú.'), tools({ id: 'c1', name: 'clear_meal' }), text('Hecho:\n- Jueves, cena: quitada')])
    const r = await runToolLoop(base(f.client, [skill('mark_meal_eaten'), skill('clear_meal')]))
    expect(r.message).toBe('Hecho:\n- Jueves, cena: quitada')
    expect(r.corrections).toEqual(['claim_retry'])
  })

  it('every line backed: no extra round', async () => {
    const f = fakeClient([tools({ id: 's1', name: 'swap_meal' }, { id: 'a1', name: 'add_shopping_items' }), text('Hecho:\n- Miércoles, cena: ensalada templada\n- Bonito añadido a la lista')])
    const r = await runToolLoop(base(f.client, [skill('swap_meal'), skill('add_shopping_items')]))
    expect(f.calls).toHaveLength(2)
    expect(r.corrections).toEqual([])
  })
})
