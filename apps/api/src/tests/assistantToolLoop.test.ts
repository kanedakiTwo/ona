/**
 * runToolLoop — the engine's model ↔ tools loop, driven by a fake client.
 * Pins: multi-round tool use, parallel tool_use blocks answered in ONE user
 * message, error results flagged, the forced text round, and which skill's
 * uiHint/data the web card renders.
 */
import { describe, it, expect, vi } from 'vitest'
import { CLAUDE_MODEL } from '../config/models.js'
import { runToolLoop, MAX_TOOL_ROUNDS, ASSISTANT_MODEL, TRUNCATED_NOTE, UNBACKED_CLAIM_NOTE, QUESTION_CLAIM_NOTE, claimsAction, partialClaimNote, withLastMessageCached } from '../services/assistant/engine.js'
import { asksOnlyToKnow, claimTargets, couldNotReply, lastUserText, NOT_DONE_REPLY, NOT_YET_DONE_REPLY, partlyDoneNote, PARTLY_DONE_NOTE, toolMadeChange, unconfirmedCalls, offTargetClaims, whatFailed, withoutOffTargetClaims, withoutUnbackedClaims } from '../services/assistant/claims.js'
import type { SkillDefinition } from '../services/assistant/types.js'

const usage = { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }
const text = (t: string) => ({ content: [{ type: 'text', text: t }], usage, stop_reason: 'end_turn' })
const tools = (...calls: { id: string; name: string; input?: unknown }[]) => ({
  content: calls.map((c) => ({ type: 'tool_use', id: c.id, name: c.name, input: c.input ?? {} })),
  usage,
  stop_reason: 'tool_use',
})

function skill(name: string, uiHint: any, data: unknown = { name }): SkillDefinition {
  return {
    name,
    description: name,
    parameters: { type: 'object', properties: {} },
    handler: vi.fn(async () => ({ data, summary: `${name} ok`, uiHint })),
  }
}

function fakeClient(responses: any[]) {
  const calls: any[] = []
  return {
    calls,
    client: {
      messages: {
        create: vi.fn(async (args: any, options?: any) => {
          calls.push({ ...structuredClone(args), __options: options })
          const next = responses.shift()
          if (!next) throw new Error('no more fake responses')
          return next
        }),
      },
    },
  }
}

const base = (client: any, skills: SkillDefinition[]) => ({
  client,
  system: 'sys',
  tools: [],
  messages: [{ role: 'user' as const, content: 'hola' }],
  skills,
  ctx: { userId: 'u1', db: null },
})

describe('runToolLoop', () => {
  it('returns plain text when the model uses no tools', async () => {
    const f = fakeClient([text('¡Hola!')])
    const r = await runToolLoop(base(f.client, []))
    expect(r).toMatchObject({ message: '¡Hola!', actionTaken: false })
    expect(r.usage.inputTokens + r.usage.outputTokens).toBeGreaterThan(0)
  })

  it('chains tool rounds: generate the menu, then read the shopping list', async () => {
    const gen = skill('generate_weekly_menu', 'menu')
    const list = skill('get_shopping_list', 'shopping_list')
    const f = fakeClient([
      tools({ id: 't1', name: 'generate_weekly_menu' }),
      tools({ id: 't2', name: 'get_shopping_list' }),
      text('Menú listo y aquí tienes la lista.'),
    ])
    const r = await runToolLoop(base(f.client, [gen, list]))
    expect(gen.handler).toHaveBeenCalledOnce()
    expect(list.handler).toHaveBeenCalledOnce()
    expect(r).toMatchObject({ message: 'Menú listo y aquí tienes la lista.', skillUsed: 'get_shopping_list', uiHint: 'shopping_list', actionTaken: true })
    // Third call carries both rounds of history.
    expect(f.calls[2].messages).toHaveLength(5)
  })

  it('answers parallel tool_use blocks in a single user message', async () => {
    const a = skill('get_todays_menu', 'menu')
    const b = skill('get_pantry_stock', 'text')
    const f = fakeClient([tools({ id: 'a', name: 'get_todays_menu' }, { id: 'b', name: 'get_pantry_stock' }), text('ok')])
    await runToolLoop(base(f.client, [a, b]))
    const followUp = f.calls[1].messages
    const last = followUp[followUp.length - 1]
    expect(last.role).toBe('user')
    expect(last.content.map((c: any) => [c.type, c.tool_use_id])).toEqual([
      ['tool_result', 'a'],
      ['tool_result', 'b'],
    ])
  })

  it('flags unknown tools and throwing skills as is_error and lets the model recover', async () => {
    const boom: SkillDefinition = { ...skill('swap_meal', 'menu'), handler: vi.fn(async () => { throw new Error('sin menú') }) }
    const f = fakeClient([tools({ id: 'x', name: 'nope' }, { id: 'y', name: 'swap_meal' }), text('No tienes menú esta semana.')])
    const r = await runToolLoop(base(f.client, [boom]))
    const results = f.calls[1].messages.at(-1).content
    expect(results.every((c: any) => c.is_error === true)).toBe(true)
    expect(results[1].content).toContain('sin menú')
    expect(r.message).toBe('No tienes menú esta semana.')
  })

  it('forces a text answer after MAX_TOOL_ROUNDS', async () => {
    const s = skill('search_recipes', 'recipe')
    const responses = Array.from({ length: MAX_TOOL_ROUNDS }, (_, i) => tools({ id: `t${i}`, name: 'search_recipes' }))
    const f = fakeClient([...responses, text('Esto es lo que he encontrado.')])
    const r = await runToolLoop(base(f.client, [s]))
    expect(s.handler).toHaveBeenCalledTimes(MAX_TOOL_ROUNDS)
    expect(f.calls.at(-1).tool_choice).toEqual({ type: 'none' })
    expect(f.calls.slice(0, -1).every((c: any) => c.tool_choice === undefined)).toBe(true)
    expect(r.message).toBe('Esto es lo que he encontrado.')
  })

  it('prefers the last visual skill for the web card and says "Hecho." when the model says nothing', async () => {
    const menu = skill('get_todays_menu', 'menu', { day: 0 })
    const nut = skill('nutrition_advice', 'text')
    const f = fakeClient([tools({ id: '1', name: 'get_todays_menu' }), tools({ id: '2', name: 'nutrition_advice' }), { content: [], usage }])
    const r = await runToolLoop(base(f.client, [menu, nut]))
    // An empty final text never leaks a tool summary (they carry notes meant for the model).
    expect(r).toMatchObject({ skillUsed: 'get_todays_menu', uiHint: 'menu', data: { day: 0 }, message: 'Hecho.' })
  })
})

describe('onToolStart hook', () => {
  it('fires with the tool names of each round before they run, and survives a throwing callback', async () => {
    const order: string[] = []
    const gen: SkillDefinition = {
      ...skill('generate_weekly_menu', 'menu'),
      handler: vi.fn(async () => {
        order.push('run:generate_weekly_menu')
        return { data: null, summary: 'ok', uiHint: 'menu' as const }
      }),
    }
    const f = fakeClient([tools({ id: '1', name: 'generate_weekly_menu' }), text('Hecho.')])
    await runToolLoop({
      ...base(f.client, [gen]),
      onToolStart: (names) => {
        order.push(`start:${names.join(',')}`)
        throw new Error('boom')
      },
    })
    expect(order).toEqual(['start:generate_weekly_menu', 'run:generate_weekly_menu'])
  })
})

describe('primary skill for the card / app link', () => {
  it('prefers menu/list/recipe over confirmation and text, latest among equals', async () => {
    const swap = skill('swap_meal', 'menu', { day: 3 })
    const mem = skill('update_memory', 'confirmation')
    const f = fakeClient([tools({ id: 'a', name: 'swap_meal' }, { id: 'b', name: 'update_memory' }), text('Hecho.')])
    const r = await runToolLoop(base(f.client, [swap, mem]))
    expect(r).toMatchObject({ skillUsed: 'swap_meal', uiHint: 'menu', data: { day: 3 } })
  })
})

describe('model request (2026-10-12: Sonnet 5.5)', () => {
  it('asks Opus 5.5 (PRO-232) with effort, refusal fallback and a cache breakpoint on the last message', async () => {
    const f = fakeClient([text('hola')])
    await runToolLoop(base(f.client, []))
    const call = f.calls[0]
    expect(call.model).toBe(ASSISTANT_MODEL)
    expect(ASSISTANT_MODEL).toBe(CLAUDE_MODEL)
    expect(call.max_tokens).toBeGreaterThanOrEqual(4096)
    expect(call.output_config).toEqual({ effort: 'medium' })
    expect(call.fallbacks).toBe('default')
    expect(call.__options.headers['anthropic-beta']).toBe('server-side-fallback-2026-07-01')
    expect(call.temperature).toBeUndefined()
    expect(call.messages.at(-1).content.at(-1)).toMatchObject({ type: 'text', text: 'hola', cache_control: { type: 'ephemeral' } })
  })

  it('runs another model or effort when asked (scripts/compareMimoModels.ts), the product model at medium otherwise', async () => {
    const f = fakeClient([text('hola')])
    await runToolLoop({ ...base(f.client, []), model: 'claude-haiku-5-5', effort: 'high' })
    expect(f.calls[0].model).toBe('claude-haiku-5-5')
    expect(f.calls[0].output_config).toEqual({ effort: 'high' })
  })

  it('withLastMessageCached marks only the newest block and never mutates history', () => {
    const history: any[] = [
      { role: 'user', content: 'uno' },
      { role: 'assistant', content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'tool_use', id: 'x', name: 'n', input: {} }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'x', content: 'ok' }] },
    ]
    const out = withLastMessageCached(history)
    expect(out[2].content[0].cache_control).toEqual({ type: 'ephemeral' })
    expect(history[2].content[0].cache_control).toBeUndefined()
    expect(out[0]).toBe(history[0])
  })
})

describe('claimsAction', () => {
  it('still recognises Spanish "I did it" claims', () => {
    expect(claimsAction('Perfecto, listo. Cambiado: hoy cenas pollo con calabacín.')).toBe(true)
    expect(claimsAction('Ya he añadido la leche.')).toBe(true)
    expect(claimsAction('¿Listo para cocinar? Te paso los pasos.')).toBe(false)
    expect(claimsAction('Te sugiero unas lentejas con verduras.')).toBe(false)
  })

  it('recognises "ya está apuntado" and "ya salían como" (PRO-239)', () => {
    expect(claimsAction('Ya está apuntado como cocinado: lentejas, ternera con pimientos y crema.')).toBe(true)
    expect(claimsAction('Los pañales ya salían como "pañales talla 4" con cantidad 2 paquetes, no en el nombre.')).toBe(true)
    expect(claimsAction('Ya lo he corregido.')).toBe(true)
    expect(claimsAction('Ya he corregido el nombre del táper.')).toBe(true)
    expect(claimsAction('¿Quieres que lo apunte como cocinado?')).toBe(false)
  })
})

describe('which tool calls back a «Hecho» (PRO-349)', () => {
  it('a summary opening with «Hecho» is a change even if it says «No hay una receta…» later', () => {
    expect(toolMadeChange('add_freezer_dish', 'Hecho: la cena del jueves queda como "Hecho en casa: Crema de puerros"; no suma nada a la compra. No hay una receta que se llame igual, asi que va como nota.', false)).toBe(true)
  })

  it('«No encontre…» and «no estaba en la despensa» are no change', () => {
    expect(toolMadeChange('update_recipe_notes', 'No encontre "butter chicken"; no he anotado nada.', false)).toBe(false)
    expect(toolMadeChange('update_pantry', '"brócoli" no estaba en la despensa.', false)).toBe(false)
  })

  it('unconfirmedCalls: changing tools that failed, unless the same tool did it later; reads never count', () => {
    const calls = [
      { name: 'get_todays_menu', summary: 'No hay comidas planificadas', error: false },
      { name: 'swap_meal', summary: 'No he encontrado la receta', error: false },
      { name: 'swap_meal', summary: 'Hecho. He puesto "Arroz"', error: false },
      { name: 'update_pantry', summary: 'boom', error: true },
    ]
    expect(unconfirmedCalls(calls).map((c) => c.name)).toEqual(['update_pantry'])
  })
})

describe('claims without a changing tool get one more round (PRO-239)', () => {
  it('a claim with no tool at all: one more round with the note; a second claim is flagged', async () => {
    const f = fakeClient([text('Perfecto, he cambiado la cena de hoy.'), text('Hecho: cambiada.')])
    const r = await runToolLoop(base(f.client, []))
    expect(f.calls).toHaveLength(2)
    expect(JSON.stringify(f.calls[1].messages.at(-1))).toContain(UNBACKED_CLAIM_NOTE.slice(0, 40))
    expect(r.message).toBe(NOT_YET_DONE_REPLY)
    expect(r.corrections).toEqual(['claim_retry', 'unverified_claim'])
  })

  it('Dani y Sara: «ya está apuntado como cocinado» after only get_shopping_list → does it with the tool', async () => {
    const list = skill('get_shopping_list', 'shopping_list')
    const eaten = skill('mark_meal_eaten', 'confirmation')
    const f = fakeClient([
      tools({ id: 'l1', name: 'get_shopping_list' }),
      text('Ya está apuntado como cocinado: lentejas, ternera con pimientos y crema de zanahoria.'),
      tools({ id: 'm1', name: 'mark_meal_eaten', input: { day: 'domingo' } }),
      text('Hecho: lentejas, ternera y crema apuntadas como cocinadas.'),
    ])
    const r = await runToolLoop(base(f.client, [list, eaten]))
    expect(eaten.handler).toHaveBeenCalledOnce()
    expect(f.calls).toHaveLength(4)
    // The note rides after the claimed reply, never in the answer.
    const second = f.calls[2].messages
    expect(JSON.stringify(second.at(-1))).toContain(UNBACKED_CLAIM_NOTE.slice(0, 40))
    expect(JSON.stringify(second.at(-2))).toContain('Ya está apuntado como cocinado')
    expect(r.message).toBe('Hecho: lentejas, ternera y crema apuntadas como cocinadas.')
    expect(r.corrections).toEqual(['claim_retry'])
    expect(r.toolsUsed).toEqual(['get_shopping_list', 'mark_meal_eaten'])
  })

  it('Marta y Jorge: «los pañales ya salían como…» after only reading → honest answer goes out', async () => {
    const list = skill('get_shopping_list', 'shopping_list')
    const f = fakeClient([
      tools({ id: 'l1', name: 'get_shopping_list' }),
      text('Los pañales ya salían como "pañales talla 4" con cantidad 2 paquetes, no en el nombre.'),
      text('En la lista pone «Pañales talla 4 (2 paquete) · 1 u». ¿Lo dejo como «Pañales talla 4 · 2 u»?'),
    ])
    const r = await runToolLoop(base(f.client, [list]))
    expect(f.calls).toHaveLength(3)
    expect(r.message).toContain('¿Lo dejo como')
    expect(r.corrections).toEqual(['claim_retry'])
  })

  it('no extra round when a changing tool ran', async () => {
    const eaten = skill('mark_meal_eaten', 'confirmation')
    const f = fakeClient([tools({ id: 'm1', name: 'mark_meal_eaten' }), text('Hecho: apuntado como cocinado.')])
    const r = await runToolLoop(base(f.client, [eaten]))
    expect(f.calls).toHaveLength(2)
    expect(r.corrections).toEqual([])
  })

  it('a changing tool that failed does not back the claim', async () => {
    const broken: SkillDefinition = { ...skill('mark_meal_eaten', 'confirmation'), handler: vi.fn(async () => { throw new Error('boom') }) }
    const f = fakeClient([
      tools({ id: 'm1', name: 'mark_meal_eaten' }),
      text('Hecho: apuntado.'),
      text('No he podido apuntarlo; ¿lo intento otra vez?'),
    ])
    const r = await runToolLoop(base(f.client, [broken]))
    expect(f.calls).toHaveLength(3)
    expect(r.message).toContain('No he podido')
  })

  // PRO-349 (Laura, 2026-10-22): «quita el cilantro del butter chicken» got
  // «Hecho» while the recipe stayed as it was: another tool of the turn had
  // changed something, so the claim passed.
  it('something changed but another changing tool did not: one more round naming what failed', async () => {
    const mem = skill('update_memory', 'confirmation')
    const edit: SkillDefinition = {
      ...skill('edit_recipe', 'text'),
      handler: vi.fn(async () => ({ data: null, summary: 'No he cambiado nada: "Butter chicken" es una receta del catálogo de Mimoia, no tuya.', uiHint: 'text' as const })),
    }
    const f = fakeClient([
      tools({ id: 'a', name: 'update_memory' }, { id: 'b', name: 'edit_recipe' }),
      text('Hecho: he quitado el cilantro del butter chicken.'),
      text('He apuntado que no os gusta el cilantro. El butter chicken es del catálogo y no lo he cambiado: ¿lo copio a tus recetas y se lo quito?'),
    ])
    const r = await runToolLoop(base(f.client, [mem, edit]))
    expect(f.calls).toHaveLength(3)
    const note = JSON.stringify(f.calls[2].messages.at(-1))
    expect(note).toContain(partialClaimNote(['x']).slice(0, 60))
    expect(note).toContain('Butter chicken')
    expect(r.message).toContain('no lo he cambiado')
    // The second reply says what wasn't done: an honest partial answer, not flagged.
    expect(r.corrections).toEqual(['claim_retry'])
  })

  it('a second half-true «Hecho» is flagged partial_claim', async () => {
    const mem = skill('update_memory', 'confirmation')
    const edit: SkillDefinition = { ...skill('edit_recipe', 'text'), handler: vi.fn(async () => ({ data: null, summary: 'No he cambiado nada.', uiHint: 'text' as const })) }
    const f = fakeClient([
      tools({ id: 'a', name: 'update_memory' }, { id: 'b', name: 'edit_recipe' }),
      text('Hecho: sin cilantro.'),
      text('Hecho: quitado el cilantro.'),
    ])
    const r = await runToolLoop(base(f.client, [mem, edit]))
    expect(r.corrections).toEqual(['claim_retry', 'partial_claim'])
    // PRO-1427: it says which part.
    expect(r.message).toBe('Hecho: quitado el cilantro.\n\nOjo: una parte no la he podido hacer (el cambio en la receta no ha salido). ¿Lo intento otra vez?')
  })

  it('a partial answer that already says what failed goes out with no extra round', async () => {
    const mem = skill('update_memory', 'confirmation')
    const edit: SkillDefinition = { ...skill('edit_recipe', 'text'), handler: vi.fn(async () => ({ data: null, summary: 'No he cambiado nada.', uiHint: 'text' as const })) }
    const f = fakeClient([
      tools({ id: 'a', name: 'update_memory' }, { id: 'b', name: 'edit_recipe' }),
      text('He apuntado que no te gusta el cilantro; la receta no la he podido cambiar.'),
    ])
    const r = await runToolLoop(base(f.client, [mem, edit]))
    expect(f.calls).toHaveLength(2)
    expect(r.corrections).toEqual([])
  })

  it('a failed call fixed later in the turn by the same tool backs the claim', async () => {
    let n = 0
    const swap: SkillDefinition = {
      ...skill('swap_meal', 'menu'),
      handler: vi.fn(async () => (++n === 1
        ? { data: null, summary: 'No he encontrado la receta "arroz"; no he cambiado nada.', uiHint: 'text' as const }
        : { data: null, summary: 'Hecho. He puesto "Arroz de limpieza" en la comida del sábado 24 de octubre.', uiHint: 'menu' as const })),
    }
    const f = fakeClient([
      tools({ id: 'a', name: 'swap_meal' }),
      tools({ id: 'b', name: 'swap_meal' }),
      text('Hecho: el sábado 24 coméis arroz de limpieza.'),
    ])
    const r = await runToolLoop(base(f.client, [swap]))
    expect(f.calls).toHaveLength(3)
    expect(r.corrections).toEqual([])
  })

  it('returns an honest "no se puede" as it is (no refusal round)', async () => {
    const f = fakeClient([text('No se puede congelar la mayonesa casera: se corta.')])
    const r = await runToolLoop(base(f.client, []))
    expect(f.calls).toHaveLength(1)
    expect(r.corrections).toEqual([])
  })
})

describe('cut-off and refused responses', () => {
  it('never runs a tool call cut by max_tokens: retries once asking for smaller steps', async () => {
    const create = skill('create_recipe', 'recipe')
    const f = fakeClient([
      { content: [{ type: 'tool_use', id: 'c1', name: 'create_recipe', input: { name: 'Pis' } }], usage, stop_reason: 'max_tokens' },
      tools({ id: 'c2', name: 'create_recipe', input: { name: 'Pisto' } }),
      text('Hecho: receta creada.'),
    ])
    const r = await runToolLoop(base(f.client, [create]))
    expect(create.handler).toHaveBeenCalledOnce()
    expect(create.handler).toHaveBeenCalledWith({ name: 'Pisto' }, expect.anything())
    expect(JSON.stringify(f.calls[1].messages.at(-1))).toContain(TRUNCATED_NOTE.slice(0, 40))
    expect(r.corrections).toContain('truncated')
    expect(r.message).toBe('Hecho: receta creada.')
  })

  it('a second cut-off ends the turn with a plain explanation', async () => {
    const cut = { content: [{ type: 'tool_use', id: 'c', name: 'create_recipe', input: {} }], usage, stop_reason: 'max_tokens' }
    const f = fakeClient([cut, structuredClone(cut)])
    const r = await runToolLoop(base(f.client, [skill('create_recipe', 'recipe')]))
    expect(r.message).toMatch(/muy largo/)
  })

  it('a safety refusal gets a short, friendly reply', async () => {
    const f = fakeClient([{ content: [], usage, stop_reason: 'refusal' }])
    const r = await runToolLoop(base(f.client, []))
    expect(r.message).toMatch(/no te puedo ayudar/)
    expect(r.corrections).toContain('refusal')
  })
})

describe('tool trace', () => {
  it('records each tool input and result (bounded) for history and the daily review', async () => {
    const swap = skill('swap_meal', 'menu')
    const f = fakeClient([tools({ id: 's', name: 'swap_meal', input: { dayIndex: 3, meal: 'dinner', recipeName: 'Hamburguesa' } }), text('Hecho.')])
    const r = await runToolLoop(base(f.client, [swap]))
    expect(r.toolTrace).toEqual([{ name: 'swap_meal', input: '{"dayIndex":3,"meal":"dinner","recipeName":"Hamburguesa"}', summary: 'swap_meal ok', ms: expect.any(Number), round: 1 }])
  })

  it('never lets a ⟦hecho: …⟧ history mark reach the user', async () => {
    const f = fakeClient([text('⟦hecho: swap_meal {} → ok⟧\nHoy cenas hamburguesa.')])
    const r = await runToolLoop(base(f.client, []))
    expect(r.message).toBe('Hoy cenas hamburguesa.')
  })
})

// PRO-1320 (hogares de prueba, 2026-11-24 y 2026-12-01): the «Hecho» came
// back. The extra round of PRO-239 ran, the model said it again, and the
// claim went out with only a flag. Now it never goes out as it is.
describe('a «Hecho» no tool backed never reaches the user (PRO-1320)', () => {
  const read = (name: string) => skill(name, 'text')
  const twice = (claim: string, again = claim) => [text(claim), text(again)]

  it('Dani y Sara: «He quitado el muslo de pollo…» after only get_shopping_list', async () => {
    const f = fakeClient([
      tools({ id: 'l1', name: 'get_shopping_list' }),
      ...twice('He quitado el muslo de pollo de lo que tenéis en casa. Lo demás de la lista sigue igual.'),
    ])
    const r = await runToolLoop(base(f.client, [read('get_shopping_list')]))
    expect(r.message).not.toMatch(/he quitado/i)
    expect(r.message).toBe(`Lo demás de la lista sigue igual.\n\n${NOT_YET_DONE_REPLY}`)
    expect(r.corrections).toEqual(['claim_retry', 'unverified_claim'])
  })

  it('Laura: «te la he dejado puesta el lunes» with no menu to put it in (only reads)', async () => {
    const f = fakeClient([
      tools({ id: 'w1', name: 'get_weekly_menu' }),
      ...twice('Te la he dejado puesta el lunes en la comida, para 2.'),
    ])
    const r = await runToolLoop(base(f.client, [read('get_weekly_menu')]))
    expect(r.message).toBe(NOT_YET_DONE_REPLY)
  })

  it('Marta y Jorge: «Ya está guardado» after only get_recipe_details', async () => {
    const f = fakeClient([
      tools({ id: 'r1', name: 'get_recipe_details' }),
      ...twice('En tu ficha no constaba que Leo no come embutido. Ya está guardado.'),
    ])
    const r = await runToolLoop(base(f.client, [read('get_recipe_details')]))
    expect(r.message).toBe(`En tu ficha no constaba que Leo no come embutido.\n\n${NOT_YET_DONE_REPLY}`)
  })

  it('a changing tool that changed nothing does not back it either (Ruiz: patatas «apuntadas en la despensa»)', async () => {
    const pantry: SkillDefinition = { ...skill('update_pantry', 'text'), handler: vi.fn(async () => ({ data: null, summary: 'No he encontrado "patatas" en tu despensa.', uiHint: 'text' as const })) }
    const f = fakeClient([
      tools({ id: 'p1', name: 'update_pantry' }),
      ...twice('El kilo de patatas te lo he apuntado en la despensa, así que no te sale en la lista.'),
    ])
    const r = await runToolLoop(base(f.client, [pantry]))
    // PRO-1427: it says what didn't happen.
    expect(r.message).toBe('Eso no lo he podido hacer: no he encontrado "patatas" en tu despensa. ¿Lo intento otra vez?')
  })

  it('no round left (forced text answer): the claim goes without the extra round', async () => {
    const f = fakeClient([tools({ id: 'g1', name: 'get_ficha' }), text('Lucía y Hugo ya están apuntados en tu ficha.')])
    const r = await runToolLoop({ ...base(f.client, [read('get_ficha')]), maxRounds: 1 })
    expect(f.calls).toHaveLength(2)
    expect(r.message).toBe(NOT_YET_DONE_REPLY)
    expect(r.corrections).toEqual(['unverified_claim'])
  })

  it('a write that worked backs it: the reply goes out as it is', async () => {
    const pantry = skill('update_pantry', 'confirmation')
    const f = fakeClient([tools({ id: 'p1', name: 'update_pantry' }), text('Hecho: he quitado el muslo de pollo de lo que tenéis en casa.')])
    const r = await runToolLoop(base(f.client, [pantry]))
    expect(r.message).toBe('Hecho: he quitado el muslo de pollo de lo que tenéis en casa.')
    expect(r.corrections).toEqual([])
  })
})

describe('withoutUnbackedClaims (PRO-1320)', () => {
  it('drops only the sentences that claim a change and says it could not', () => {
    expect(withoutUnbackedClaims('Hecho: he quitado los higadillos que se habían colado. ¿Te paso la receta del arroz?'))
      .toBe(`¿Te paso la receta del arroz?\n\n${NOT_YET_DONE_REPLY}`)
    expect(withoutUnbackedClaims('Perfecto, listo. Cambiado: hoy cenas pollo.')).toBe(NOT_YET_DONE_REPLY)
  })

  it('keeps lines and honest «no lo he cambiado» sentences', () => {
    expect(withoutUnbackedClaims('Para hoy:\n- He puesto lentejas.\n- El arroz no lo he cambiado.'))
      .toBe(`Para hoy:\n- El arroz no lo he cambiado.\n\n${NOT_YET_DONE_REPLY}`)
  })

  it('new verbs: dejado, pasado, ya está hecho; not «he pasado por alto»', () => {
    expect(claimsAction('Te la he dejado puesta el lunes.')).toBe(true)
    expect(claimsAction('La he pasado al lunes.')).toBe(true)
    expect(claimsAction('Ya está hecho.')).toBe(true)
    expect(claimsAction('He pasado por alto que Leo no come embutido, perdona.')).toBe(false)
  })
})

// PRO-1462 (hogares de prueba, 2026-12-12 a 2026-12-24): «hecho» again. Ruiz
// got «Arreglado» with only `get_shopping_list`; Carmen, «ya no está la
// patata» after a note; Marta y Jorge, «he apuntado en la nota» after
// `add_shopping_items`. A write that ran backs only what it does.
describe('a «Hecho» says only what the tool did (PRO-1462)', () => {
  const write = (name: string, summary: string): SkillDefinition => ({ ...skill(name, 'text'), handler: vi.fn(async () => ({ data: null, summary, uiHint: 'text' as const })) })
  const NOTE_DONE = 'Hecho: guardado en "Crema de calabacín" (su receta) — nota. Es una nota: los ingredientes y las cantidades de la receta siguen igual.'

  it('Ruiz: «Arreglado. En casa ya están la levadura química aparte…» with only get_shopping_list', async () => {
    const claim = 'Arreglado. En casa ya están la levadura química aparte de la de panadería.'
    expect(claimsAction(claim)).toBe(true)
    expect(claimsAction('He tachado los 2 paquetes de pan de molde.')).toBe(true)
    const f = fakeClient([tools({ id: 'l1', name: 'get_shopping_list' }), text(claim), text(claim)])
    const r = await runToolLoop(base(f.client, [skill('get_shopping_list', 'text')]))
    // The state it describes stays (it may be what the list says); «Arreglado» goes.
    expect(r.message).toBe(`En casa ya están la levadura química aparte de la de panadería.\n\n${NOT_YET_DONE_REPLY}`)
    expect(r.corrections).toEqual(['claim_retry', 'unverified_claim'])
  })

  it('Carmen: «ya no está la patata» after update_recipe_notes → one more round, and never goes out as it is', async () => {
    const claim = 'Hecho: en su receta «Crema de calabacín» ya no está la patata. Lleva coliflor en su lugar. ¿Te paso los pasos?'
    const f = fakeClient([tools({ id: 'n1', name: 'update_recipe_notes' }), text(claim), text(claim)])
    const r = await runToolLoop(base(f.client, [write('update_recipe_notes', NOTE_DONE)]))
    const note = JSON.stringify(f.calls[2].messages.at(-1))
    expect(note).toContain('no ha hecho ninguna herramienta')
    expect(note).toContain('ya no está la patata')
    expect(note).toContain('los ingredientes y las cantidades de la receta siguen igual')
    expect(r.message).toBe('¿Te paso los pasos?\n\nOjo: aún no he cambiado los ingredientes de la receta. ¿Lo hago ahora?')
    expect(r.corrections).toEqual(['claim_retry', 'off_target_claim'])
  })

  it('Carmen, the extra round fixed: the note, said as a note, goes out as it is', async () => {
    const claim = 'Hecho: en su receta «Crema de calabacín» ya no está la patata.'
    const honest = 'He apuntado en la nota de «Crema de calabacín» que va con coliflor en vez de patata; los ingredientes siguen igual. ¿Quieres que los cambie?'
    const f = fakeClient([tools({ id: 'n1', name: 'update_recipe_notes' }), text(claim), text(honest)])
    const r = await runToolLoop(base(f.client, [write('update_recipe_notes', NOTE_DONE)]))
    expect(r.message).toBe(honest)
    expect(r.corrections).toEqual(['claim_retry'])
  })

  it('Carmen, with change_recipe_ingredients: the claim is backed', async () => {
    const claim = 'Hecho: en su receta «Crema de calabacín» ya no está la patata. Lleva coliflor en su lugar.'
    const f = fakeClient([tools({ id: 'c1', name: 'change_recipe_ingredients' }), text(claim)])
    const r = await runToolLoop(base(f.client, [write('change_recipe_ingredients', 'Hecho: en "Crema de calabacín", patata → coliflor 75 g.')]))
    expect(r.message).toBe(claim)
    expect(r.corrections).toEqual([])
  })

  it('Marta y Jorge: «he apuntado en la nota…» with only add_shopping_items', async () => {
    const claim = 'Hecho: he apuntado en la nota de «Patatas guisadas con pollo» (tu receta) cómo hacer la ración de Leo. También he añadido 2 calabacines a la lista.'
    const f = fakeClient([tools({ id: 'a1', name: 'add_shopping_items' }), text(claim), text(claim)])
    const r = await runToolLoop(base(f.client, [write('add_shopping_items', 'Hecho: añadido a la lista: calabacín (2).')]))
    expect(r.message).toBe('También he añadido 2 calabacines a la lista.\n\nOjo: aún no he cambiado la nota. ¿Lo hago ahora?')
    expect(r.corrections).toEqual(['claim_retry', 'off_target_claim'])
  })

  it('a «Hecho:» list: only the lines no tool backs go, and the header with them when none is left', () => {
    expect(withoutOffTargetClaims('Hecho:\n- Nota en «Patatas guisadas»: la ración de Leo\n- Calabacín (2) a la lista', ['add_shopping_items']))
      .toBe('Hecho:\n- Calabacín (2) a la lista\n\nOjo: aún no he cambiado la nota. ¿Lo hago ahora?')
    expect(withoutOffTargetClaims('Hecho:\n- Marcados como comprados: arroz y alubias', ['update_memory']))
      .toBe('Ojo: aún no he cambiado la lista de la compra. ¿Lo hago ahora?')
  })

  it('what each claim names and which tools back it', () => {
    expect(claimTargets('En su receta ya no está la patata.')).toEqual(['ingredients'])
    expect(claimTargets('He apuntado en la nota de la receta que va sin patata.')).toEqual(['note'])
    expect(claimTargets('He descontado los ingredientes de la despensa.')).toEqual(['pantry'])
    expect(claimTargets('Hecho, marcados como comprados: arroz, alubias.')).toEqual(['shopping'])
    expect(claimTargets('He cambiado la cena del jueves por lentejas.')).toEqual([])
    expect(offTargetClaims('Hecho: he descontado de la despensa el arroz y los huevos.', ['log_cooked'])).toEqual([])
    expect(offTargetClaims('Hecho: he quitado el muslo de pollo de lo que tenéis en casa.', ['update_pantry'])).toEqual([])
    expect(offTargetClaims('Hecho: he quitado la patata de los ingredientes.', ['update_recipe_notes'])).toEqual(['Hecho: he quitado la patata de los ingredientes.'])
    // An honest «no lo he cambiado» isn't a claim to take back.
    expect(offTargetClaims('La nota no la he guardado.', ['add_shopping_items'])).toEqual([])
  })
})

// PRO-1427 (hogares de prueba, 2026-12-10): a first normal request got
// «Eso no lo he podido hacer ahora» with no tool failing. Ruiz asked what to
// have for dinner and the dish was cut out; Carmen asked for the shop lists
// and got «La receta y el menú siguen como estaban» from the extra round.
describe('a question or a request for a list gets what it asked for (PRO-1427)', () => {
  const read = (name: string) => skill(name, 'text')
  const asking = (client: any, skills: SkillDefinition[], message: string) => ({ ...base(client, skills), messages: [{ role: 'user' as const, content: message }] })

  it('Ruiz: «¿Qué cenamos hoy? Hoy somos los 5…» → the dinner, as the model wrote it again, never cut', async () => {
    const first = 'Hoy cenáis lomo a la plancha con pimiento asado, que ya está puesto para los cinco en el menú. Si quieres, te paso los pasos y las cantidades para los cinco.'
    const again = 'Hoy cenáis lomo a la plancha con pimiento asado, ya ajustado para los cinco: 600 g de lomo y 2 pimientos. Si quieres, te paso los pasos.'
    expect(claimsAction(first) && claimsAction(again)).toBe(true)
    const f = fakeClient([tools({ id: 'm1', name: 'get_todays_menu' }), text(first), text(again)])
    const r = await runToolLoop(asking(f.client, [read('get_todays_menu')], '¿Qué cenamos hoy? Hoy somos los 5, Hugo come como un adulto'))
    expect(f.calls).toHaveLength(3)
    expect(JSON.stringify(f.calls[2].messages.at(-1))).toContain(QUESTION_CLAIM_NOTE.slice(0, 60))
    expect(r.message).toBe(again)
    expect(r.message).not.toMatch(/no lo he podido/i)
    expect(r.corrections).toEqual(['claim_retry', 'claim_on_question'])
  })

  it('Carmen: «hazme la compra de la frutería y de la pescadería… cada una por separado» → the two lists', async () => {
    const first = 'Te las he dejado separadas por tiendas.\n\nFrutería:\n- Calabacín: 2\n- Limones: 3\n\nPescadería:\n- Chipirones limpios: 300 g'
    const again = 'Frutería:\n- Calabacín: 2\n- Limones: 3\n\nPescadería:\n- Chipirones limpios: 300 g\n\nEl pollo es de la carnicería, por eso no va aquí.'
    expect(claimsAction(first)).toBe(true)
    const f = fakeClient([tools({ id: 'l1', name: 'get_shopping_list' }, { id: 's1', name: 'get_shop_orders' }), text(first), text(again)])
    const r = await runToolLoop(asking(f.client, [read('get_shopping_list'), read('get_shop_orders')], 'hazme la compra de la fruteria y de la pescaderia para mañana y pasado, cada una por separado que se la leo por telefono'))
    expect(JSON.stringify(f.calls[2].messages.at(-1))).toContain(QUESTION_CLAIM_NOTE.slice(0, 60))
    expect(r.message).toBe(again)
    expect(r.corrections).toEqual(['claim_retry'])
  })

  it('a question with no round left: the answer goes out whole', async () => {
    const reply = 'Hoy cenáis lomo, ya puesto para los cinco.'
    const f = fakeClient([tools({ id: 'm1', name: 'get_todays_menu' }), text(reply)])
    const r = await runToolLoop({ ...asking(f.client, [read('get_todays_menu')], '¿qué cenamos hoy?'), maxRounds: 1 })
    expect(r.message).toBe(reply)
    expect(r.corrections).toEqual(['claim_on_question'])
  })

  it('a question that asks for a change still goes through the check («¿me quitas el pollo?»)', async () => {
    const f = fakeClient([tools({ id: 'l1', name: 'get_shopping_list' }), text('He quitado el pollo de la lista.'), text('He quitado el pollo de la lista.')])
    const r = await runToolLoop(asking(f.client, [read('get_shopping_list')], '¿me quitas el pollo de la lista?'))
    expect(f.calls).toHaveLength(3)
    expect(r.message).toBe(NOT_YET_DONE_REPLY)
  })

  it('a question where a changing tool failed still says so, and what', async () => {
    const pantry: SkillDefinition = { ...skill('update_pantry', 'text'), handler: vi.fn(async () => { throw new Error('boom') }) }
    const f = fakeClient([tools({ id: 'p1', name: 'update_pantry' }), text('Ya está apuntado en la despensa.'), text('Ya está apuntado en la despensa.')])
    const r = await runToolLoop(asking(f.client, [pantry], '¿qué cenamos hoy?'))
    expect(r.message).toBe('Eso no lo he podido hacer: el cambio en la despensa no ha salido. ¿Lo intento otra vez?')
  })
})

describe('asksOnlyToKnow and what failed (PRO-1427)', () => {
  it('questions and requests for a list or a recipe, with no change verb', () => {
    expect(asksOnlyToKnow('¿Qué cenamos hoy? Hoy somos los 5…')).toBe(true)
    expect(asksOnlyToKnow('hazme la compra de la fruteria y de la pescaderia para mañana y pasado … cada una por separado')).toBe(true)
    expect(asksOnlyToKnow('pásame la receta de la cena')).toBe(true)
    expect(asksOnlyToKnow('dime qué comemos mañana')).toBe(true)
    expect(asksOnlyToKnow('cuánto me va a costar el sábado')).toBe(true)
    expect(asksOnlyToKnow('¿Qué cenamos hoy?\n\n[Pantalla actual (no lo menciones): Está viendo su menú de la semana.]')).toBe(true)
  })

  it('anything that asks for a change, or a plain statement, is not', () => {
    expect(asksOnlyToKnow('¿me quitas el pollo de la lista?')).toBe(false)
    expect(asksOnlyToKnow('¿puedes poner lentejas el lunes?')).toBe(false)
    expect(asksOnlyToKnow('¿me haces el menú de la semana que viene?')).toBe(false)
    expect(asksOnlyToKnow('pásala al lunes')).toBe(false)
    expect(asksOnlyToKnow('Leo no come embutido')).toBe(false)
    expect(asksOnlyToKnow('sí, hazlo')).toBe(false)
    expect(asksOnlyToKnow('')).toBe(false)
  })

  it('lastUserText: the text of the last user message, without the clock note', () => {
    expect(lastUserText([{ role: 'user', content: 'hola' }])).toBe('hola')
    expect(lastUserText([
      { role: 'assistant', content: 'x' },
      { role: 'user', content: [{ type: 'text', text: '(Hora de este mensaje: 21:10 en Madrid)' }, { type: 'image', source: {} }, { type: 'text', text: '¿qué cenamos?' }] },
    ])).toBe('¿qué cenamos?')
  })

  it('whatFailed: the tool\'s own short sentence, or what it changes; couldNotReply and partlyDoneNote fall back to the plain text', () => {
    expect(whatFailed({ name: 'update_pantry', summary: 'No he encontrado "patatas" en tu despensa. Mira el nombre.', error: false })).toBe('no he encontrado "patatas" en tu despensa')
    expect(whatFailed({ name: 'swap_meal', summary: 'Error ejecutando swap_meal: timeout', error: true })).toBe('el cambio en el menú no ha salido')
    expect(whatFailed({ name: 'edit_recipe', summary: 'No he cambiado nada.', error: false })).toBe('el cambio en la receta no ha salido')
    expect(whatFailed({ name: 'foo', summary: 'x', error: true })).toBeNull()
    expect(couldNotReply([{ name: 'foo', summary: 'x', error: true }])).toBe(NOT_DONE_REPLY)
    expect(partlyDoneNote([{ name: 'foo', summary: 'x', error: true }])).toBe(PARTLY_DONE_NOTE)
  })
})
