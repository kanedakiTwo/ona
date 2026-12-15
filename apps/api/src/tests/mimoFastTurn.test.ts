/**
 * PRO-1330 (Mimo's reviewer, 2026-11-23 and 2026-12-05): one recipe search
 * with the whole criterion, independent tools in the same model round, and a
 * turn under 20 s. The prompt says it (FAST_TURN_RULE), the engine notes the
 * round of each tool (`ToolTrace.round`) and the battery grades it
 * (`turno-rapido`; live, `scripts/evalHealthAnswers.ts` passes the turn's ms).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runToolLoop, runsInParallel } from '../services/assistant/engine.js'
import { MIMO_EVAL_CASES, mimoReplyProblems, slowTurnProblems, TURN_MAX_MS } from '../services/assistant/mimoEvalCases.js'
import { buildSystemPrompt, FAST_TURN_RULE } from '../services/assistant/systemPrompt.js'
import type { SkillDefinition } from '../services/assistant/types.js'

const cases = MIMO_EVAL_CASES.filter((c) => c.check === 'turno-rapido')
const byId = (id: string) => cases.find((c) => c.id === id)!

describe('prompt: una ronda, una búsqueda', () => {
  it('goes in every channel', () => {
    for (const mode of ['text', 'whatsapp', 'voice'] as const) expect(buildSystemPrompt('', mode)).toContain(FAST_TURN_RULE)
  })

  it('asks for independent tools together and one search with the whole criterion', () => {
    expect(FAST_TURN_RULE).toMatch(/a la vez todas las herramientas que no dependen/)
    expect(FAST_TURN_RULE).toMatch(/set_whatsapp_notifications, move_meal y get_recipe_details juntas/)
    expect(FAST_TURN_RULE).toMatch(/UNA sola suggest_recipes/)
    expect(FAST_TURN_RULE).toMatch(/Nunca una busqueda por condicion/)
  })
})

describe('battery: turno-rapido', () => {
  it('three cases from the reviewer', () => {
    expect(cases.map((c) => c.id)).toEqual(['busqueda-preferencias', 'avisos-mover-explicar', 'cambio-y-semana-tipo'])
  })

  it('what Mimo did (badTrace) fails in CI', () => {
    expect(mimoReplyProblems(byId('busqueda-preferencias').badReply, byId('busqueda-preferencias'))).toEqual(['varias-busquedas'])
    expect(mimoReplyProblems(byId('avisos-mover-explicar').badReply, byId('avisos-mover-explicar'))).toEqual(['en-serie'])
    expect(mimoReplyProblems(byId('cambio-y-semana-tipo').badReply, byId('cambio-y-semana-tipo'))).toEqual(['en-serie'])
  })

  it('one search, the tools in one round and under 20 s pass', () => {
    const search = byId('busqueda-preferencias')
    const one = [{ name: 'suggest_recipes', input: '{"query":"pollo rápido sin lactosa cena niños"}', round: 1 }]
    expect(mimoReplyProblems('Fajitas de pollo con pimientos, 20 minutos.', search, ['suggest_recipes'], one, 9_000)).toEqual([])
    const moves = byId('avisos-mover-explicar')
    const together = moves.sameRound!.map((name) => ({ name, input: '{}', round: 1 }))
    expect(mimoReplyProblems('Hecho.', moves, moves.sameRound, together, 12_000)).toEqual([])
  })

  it('a slow turn, a missing action or no search fail live', () => {
    const search = byId('busqueda-preferencias')
    const one = [{ name: 'suggest_recipes', input: '{}', round: 1 }]
    expect(mimoReplyProblems('Fajitas.', search, ['suggest_recipes'], one, TURN_MAX_MS + 1)).toEqual(['lento'])
    expect(mimoReplyProblems('Fajitas.', search, [], [], 5_000)).toEqual(['no-busca'])
    expect(slowTurnProblems({ sameRound: ['swap_meal', 'set_week_type_slot'] }, [{ name: 'swap_meal', input: '{}', round: 1 }])).toEqual(['no-lo-hace'])
  })
})

describe('engine: the round of each tool', () => {
  const skill = (name: string): SkillDefinition => ({
    name,
    description: name,
    parameters: { type: 'object', properties: {} },
    handler: async () => ({ data: null, summary: `${name} ok`, uiHint: 'text' }),
  }) as unknown as SkillDefinition

  it('tools of one response share a round; the next response is the next round', async () => {
    const responses = [
      { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'move_meal', input: {} }, { type: 'tool_use', id: 't2', name: 'get_recipe_details', input: {} }], usage: {} },
      { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't3', name: 'swap_meal', input: {} }], usage: {} },
      { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Hecho.' }], usage: {} },
    ]
    const client = { messages: { create: async () => responses.shift() } }
    const r = await runToolLoop({
      client: client as never,
      system: 'x',
      tools: [],
      messages: [{ role: 'user', content: 'hola' }],
      skills: ['move_meal', 'get_recipe_details', 'swap_meal'].map(skill),
      ctx: { userId: 'u', db: null, channel: 'text' } as never,
    })
    expect(r.toolTrace?.map((t) => [t.name, t.round])).toEqual([['move_meal', 1], ['get_recipe_details', 1], ['swap_meal', 2]])
  })
})

/**
 * PRO-1480 (Mimo's reviewer, 2026-12-14, regression of PRO-1330): the model
 * asked for four dish swaps in one round and the engine ran them one after
 * another, past 20 s. The tools that can go side by side now run at once.
 * Fake clock: each model round takes 6 s and each swap 4 s (in a row, 28 s).
 */
describe('engine: the tools of a round run at once (PRO-1480)', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
  const slow = (name: string, ms: number, log: string[]): SkillDefinition => ({
    name,
    description: name,
    parameters: { type: 'object', properties: {} },
    handler: async (input: { day?: string }) => {
      log.push(`start ${name} ${input?.day ?? ''}`.trim())
      await wait(ms)
      log.push(`end ${name} ${input?.day ?? ''}`.trim())
      return { data: null, summary: `Hecho. ${name} ${input?.day ?? ''}`.trim(), uiHint: 'menu' }
    },
  }) as unknown as SkillDefinition
  const call = (id: string, name: string, input: Record<string, unknown> = {}) => ({ type: 'tool_use', id, name, input })

  async function turn(round1: ReturnType<typeof call>[], skills: SkillDefinition[]) {
    const responses = [
      { stop_reason: 'tool_use', content: round1, usage: {} },
      { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Hecho.' }], usage: {} },
    ]
    const client = { messages: { create: async () => { await wait(6_000); return responses.shift() } } }
    const started = Date.now()
    const run = runToolLoop({
      client: client as never,
      system: 'x',
      tools: [],
      messages: [{ role: 'user', content: 'cambia las cenas de lunes, martes, miércoles y jueves' }],
      skills,
      ctx: { userId: 'u', db: null, channel: 'whatsapp' } as never,
    })
    await vi.runAllTimersAsync()
    const r = await run
    return { r, ms: Date.now() - started }
  }

  it('four dish swaps in one turn: under 20 s', async () => {
    const log: string[] = []
    const days = ['lunes', 'martes', 'miércoles', 'jueves']
    const { r, ms } = await turn(days.map((day, i) => call(`t${i}`, 'swap_meal', { day, meal: 'dinner' })), [slow('swap_meal', 4_000, log)])
    expect(ms).toBeLessThanOrEqual(TURN_MAX_MS)
    expect(log.slice(0, 4)).toEqual(days.map((d) => `start swap_meal ${d}`))
    // The trace and the results keep the model's order, all in round 1.
    expect(r.toolTrace?.map((t) => [t.input, t.round])).toEqual(days.map((day) => [JSON.stringify({ day, meal: 'dinner' }), 1]))
    expect(r.toolTrace?.every((t) => t.ms === 4_000)).toBe(true)
  })

  it('changes that write whole rows wait their turn, after the ones that go together', async () => {
    const log: string[] = []
    const skills = [slow('swap_meal', 4_000, log), slow('update_memory', 1_000, log), slow('move_meal', 1_000, log), slow('get_recipe_details', 1_000, log)]
    const { r } = await turn(
      [call('a', 'update_memory'), call('b', 'swap_meal', { day: 'lunes' }), call('c', 'move_meal'), call('d', 'get_recipe_details'), call('e', 'swap_meal', { day: 'martes', notWanted: true })],
      skills,
    )
    expect(log).toEqual([
      'start swap_meal lunes', 'start get_recipe_details', 'end get_recipe_details', 'end swap_meal lunes',
      'start update_memory', 'end update_memory', 'start move_meal', 'end move_meal', 'start swap_meal martes', 'end swap_meal martes',
    ])
    expect(r.toolTrace?.map((t) => t.name)).toEqual(['update_memory', 'swap_meal', 'move_meal', 'get_recipe_details', 'swap_meal'])
  })

  it('which tools go together', () => {
    expect(runsInParallel('swap_meal', { day: 'lunes', meal: 'dinner' })).toBe(true)
    expect(runsInParallel('swap_meal', { notWanted: true })).toBe(false)
    expect(runsInParallel('get_weekly_menu', {})).toBe(true)
    expect(runsInParallel('suggest_recipes', {})).toBe(true)
    for (const name of ['move_meal', 'add_dish', 'update_memory', 'generate_weekly_menu', 'set_week_type_slot', 'start_cooking_mode', 'set_timer', 'cooking_step']) {
      expect(runsInParallel(name, {}), name).toBe(false)
    }
  })
})
