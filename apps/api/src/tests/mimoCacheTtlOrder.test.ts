/**
 * PRO-1472: the API rejects a request where a 1-hour cache breakpoint comes
 * after a 5-minute one (tools, then system, then messages), and Mimo's turn
 * went without a reply (review key `llm.cache_control_ttl_orden`, WhatsApp,
 * 2026-12-13). A turn with fewer tools (`withoutTools`, PRO-1295) marked the
 * tools for 5 minutes while the instructions kept their hour.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { buildChatRequest, runToolLoop, withCacheTtlsInOrder, withLastToolCached } from '../services/assistant/engine.js'
import { knowledgeBaseReady } from '../services/assistant/systemPrompt.js'

type Mark = 'none' | '5m' | '1h'
const MARKS: Mark[] = ['none', '5m', '1h']
const cc = (m: Mark) => (m === 'none' ? {} : { cache_control: m === '1h' ? { type: 'ephemeral', ttl: '1h' } : { type: 'ephemeral' } })

/** Every breakpoint's ttl, in the order the API reads them: tools, system, messages. */
function ttls(req: { tools: unknown; system: unknown; messages: unknown }): string[] {
  const out: string[] = []
  for (const part of [req.tools, req.system, req.messages]) {
    JSON.stringify(part, (k, v) => {
      if (k === 'cache_control') out.push(v.ttl ?? '5m')
      return v
    })
  }
  return out
}
const inOrder = (seq: string[]) => seq.every((t, i) => !(t === '1h' && seq.slice(0, i).includes('5m')))

describe('withCacheTtlsInOrder', () => {
  // Tools, the two system blocks (instructions, household) and a history of
  // three messages (string, blocks, a tool result): every mark on each.
  const cases: Mark[][] = []
  for (const a of MARKS) for (const b of MARKS) for (const c of MARKS) for (const d of MARKS) for (const e of MARKS) for (const f of MARKS) cases.push([a, b, c, d, e, f])

  const build = ([tool, instr, ctx, h1, h2, h3]: Mark[]) => ({
    tools: [{ name: 'a' }, { name: 'b', ...cc(tool) }],
    system: [
      { type: 'text', text: 'instrucciones', ...cc(instr) },
      { type: 'text', text: 'hogar', ...cc(ctx) },
    ],
    messages: [
      { role: 'user', content: [{ type: 'text', text: 'hola', ...cc(h1) }] },
      { role: 'assistant', content: [{ type: 'text', text: 'pienso' }, { type: 'tool_use', id: 't1', name: 'b', input: {}, ...cc(h2) }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: [{ type: 'text', text: 'ok', ...cc(h3) }] }] },
    ],
  })

  it(`never sends a 1-hour breakpoint after a 5-minute one (${cases.length} combinations)`, () => {
    for (const marks of cases) {
      const req = build(marks)
      const before = JSON.stringify(req)
      const out = withCacheTtlsInOrder(req)
      const seq = ttls(out)
      expect(inOrder(seq), `${marks.join(',')} → ${seq.join(',')}`).toBe(true)
      // Same breakpoints, only shorter: none added, none removed, the text untouched.
      expect(seq).toHaveLength(ttls(req).length)
      expect(JSON.stringify(out).replace(/,"ttl":"1h"/g, '')).toBe(before.replace(/,"ttl":"1h"/g, ''))
      // The caller's request is never changed.
      expect(JSON.stringify(req)).toBe(before)
      // A request already in order goes out as it came.
      if (inOrder(ttls(req))) expect(out).toEqual(req)
    }
  })

  it('keeps every 1-hour breakpoint before the first 5-minute one', () => {
    const out = withCacheTtlsInOrder(build(['1h', '1h', '5m', '1h', 'none', '1h']))
    expect(ttls(out)).toEqual(['1h', '1h', '5m', '5m', '5m'])
  })
})

describe('runToolLoop sends the breakpoints in order', () => {
  beforeAll(async () => {
    await knowledgeBaseReady
  })

  it('on a turn with fewer tools (withoutTools): the instructions go down to 5 minutes', async () => {
    const req = buildChatRequest({
      mode: 'whatsapp',
      userContext: 'Hogar: 2 adultos.',
      history: [
        { role: 'user', content: '¿Qué cenamos?' },
        { role: 'assistant', content: 'Tortilla.' },
      ],
      message: '¿Qué te parece la tortilla con cebolla?',
      images: [],
      now: new Date('2026-12-13T19:00:00Z'),
    })
    const tools = withLastToolCached(req.tools.filter((t) => t.name !== 'log_cooked'))
    expect(ttls({ tools, system: req.system, messages: [] })).toEqual(['5m', '1h'])
    const sent: any[] = []
    const client = {
      messages: {
        create: vi.fn(async (args: any) => {
          sent.push(JSON.parse(JSON.stringify(args)))
          return { stop_reason: 'end_turn', usage: {}, content: [{ type: 'text', text: 'Rica.' }] }
        }),
      },
    }
    await runToolLoop({ client, system: req.system, tools, messages: req.messages, skills: [], ctx: { userId: 'u1', db: null, channel: 'whatsapp' } })
    expect(sent).toHaveLength(1)
    expect(ttls(sent[0])).toEqual(['5m', '5m', '5m', '5m'])
    // The fixed block the caller holds keeps its hour for the next turns.
    expect((req.system[0] as any).cache_control).toEqual({ type: 'ephemeral', ttl: '1h' })
  })

  it('on a normal turn: tools and instructions keep their hour', async () => {
    const req = buildChatRequest({ mode: 'whatsapp', userContext: 'Hogar: 2 adultos.', history: [], message: 'hola', images: [], now: new Date('2026-12-13T19:00:00Z') })
    const sent: any[] = []
    const client = {
      messages: {
        create: vi.fn(async (args: any) => {
          sent.push(args)
          return { stop_reason: 'end_turn', usage: {}, content: [{ type: 'text', text: 'Hola.' }] }
        }),
      },
    }
    await runToolLoop({ client, ...req, skills: [], ctx: { userId: 'u1', db: null, channel: 'whatsapp' } })
    expect(ttls(sent[0])).toEqual(['1h', '1h', '5m'])
    expect(sent[0].tools).toBe(req.tools)
    expect(sent[0].system).toBe(req.system)
  })
})
