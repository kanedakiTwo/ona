/**
 * PRO-1452: a WhatsApp text that comes in through the webhook always ends in
 * a turn with an answer, or marked: retried once after a minute without one
 * and, if that fails too, `failed` and in Admin → Errores.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { COPY, processInbound, type InboundDeps } from '../services/whatsapp/inbound.js'
import { parseWebhookPayload, type InboundMessage } from '../services/whatsapp/webhookParser.js'
import { createUnansweredWatch, messageFromRow, RETRY_MARK, UNANSWERED_AFTER_MS, UNANSWERED_MARK, UNANSWERED_MAX_WAIT_MS } from '../services/whatsapp/unanswered.js'
import { EMPTY_USAGE } from '../services/advisorBudget.js'
import type { OutboundMessage } from '../services/whatsapp/render.js'

const NOW = new Date('2026-12-10T19:00:00Z')
const PHONE = '34600111222'

function webhookText(text: string, wamid = 'wamid.in'): InboundMessage {
  const [msg] = parseWebhookPayload({
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'WABA',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { phone_number_id: 'PNID' },
              contacts: [{ wa_id: PHONE, profile: { name: 'Miguel' } }],
              messages: [{ from: PHONE, id: wamid, timestamp: String(Math.floor(NOW.getTime() / 1000) - 2), type: 'text', text: { body: text } }],
            },
          },
        ],
      },
    ],
  })
  return msg
}

/** The webhook's side: the stored rows, Mimo's turn (with fakes) and the watch over them. */
function setup(opts: { chatFails?: number; busy?: () => boolean } = {}) {
  const rows = new Map<string, { status: string; errorMessage: string | null }>()
  const sent: OutboundMessage[] = []
  const reports: string[] = []
  let chatFails = opts.chatFails ?? 0
  const chat = vi.fn(async () => {
    if (chatFails-- > 0) throw new Error('model timeout')
    return { message: 'Hoy toca crema de calabaza.', usage: EMPTY_USAGE }
  })
  const deps = {
    webUrl: 'https://ona.test',
    now: () => NOW,
    isUserAllowed: () => true,
    ackAfterMs: 0,
    store: {
      getLinkByPhone: async () => ({ userId: 'user-1', phone: PHONE, notify: true, lastInboundAt: null, email: 'm@example.com', username: 'm', suspendedAt: null, onboardingDone: true }),
      consumeLinkCode: async () => null,
      touchInbound: async () => {},
      updateInbound: async (wamid: string, patch: { status: string; errorMessage?: string | null }) => {
        rows.set(wamid, { ...rows.get(wamid)!, ...patch, errorMessage: patch.errorMessage ?? rows.get(wamid)?.errorMessage ?? null })
      },
      insertOutbound: async () => {},
      loadHistoryRows: async () => [],
      hasRecentOutbound: async () => false,
      recentOutboundKinds: async () => new Map(),
      setNotify: async () => true,
    },
    client: {
      sendMessage: async (_to: string, m: OutboundMessage) => {
        sent.push(m)
        return `wamid.out.${sent.length}`
      },
      markReadWithTyping: async () => {},
      downloadMedia: async () => ({ buffer: Buffer.from(''), mimeType: 'audio/ogg' }),
    },
    chat,
    checkBudget: async () => ({ exceeded: false, budgetMicros: 5_000_000 }),
    recordUsage: async () => 0,
  } as unknown as InboundDeps
  const watch = createUnansweredWatch({
    status: async (wamid) => rows.get(wamid)?.status ?? null,
    busy: opts.busy ?? (() => false),
    retry: (msg) => processInbound(msg, deps),
    mark: async (wamid, patch) => {
      rows.set(wamid, { ...rows.get(wamid)!, ...patch })
    },
    report: (_msg, reason) => reports.push(reason),
  })
  /** What the webhook does with each message: store it, watch it; `turn` = whether its turn runs now. */
  const receive = async (msg: InboundMessage, turn: boolean) => {
    rows.set(msg.wamid, { status: 'received', errorMessage: null })
    watch.watch(msg)
    if (turn) await processInbound(msg, deps)
  }
  const minutes = async (n: number) => {
    await vi.advanceTimersByTimeAsync(n * UNANSWERED_AFTER_MS)
    await watch.settled()
  }
  return { rows, sent, reports, chat, receive, minutes, deps }
}

/** The invariant: answered (a reply went out and the row is processed) or marked, failed and reported. */
function answeredOrMarked(t: ReturnType<typeof setup>, wamid: string) {
  const row = t.rows.get(wamid)!
  const replied = t.sent.some((m) => m.type === 'text' && m.text === 'Hoy toca crema de calabaza.')
  return (row.status === 'processed' && replied) || (row.status === 'failed' && row.errorMessage === UNANSWERED_MARK && t.reports.length === 1)
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('PRO-1452: a WhatsApp text never stays without an answer', () => {
  it('answered in its turn: no retry, no second answer', async () => {
    const t = setup()
    await t.receive(webhookText('¿Qué ceno hoy?'), true)
    await t.minutes(2)
    expect(t.rows.get('wamid.in')).toMatchObject({ status: 'processed', errorMessage: null })
    expect(t.chat).toHaveBeenCalledTimes(1)
    expect(t.sent).toHaveLength(1)
    expect(answeredOrMarked(t, 'wamid.in')).toBe(true)
  })

  it('stored but its turn never ran (the API restarted): retried after a minute and answered', async () => {
    const t = setup()
    await t.receive(webhookText('¿Qué ceno hoy?'), false)
    await vi.advanceTimersByTimeAsync(UNANSWERED_AFTER_MS - 1)
    expect(t.chat).not.toHaveBeenCalled()
    await t.minutes(1)
    expect(t.chat).toHaveBeenCalledTimes(1)
    expect(t.rows.get('wamid.in')).toMatchObject({ status: 'processed', errorMessage: RETRY_MARK })
    expect(t.reports).toEqual([])
    expect(answeredOrMarked(t, 'wamid.in')).toBe(true)
  })

  it('the retry fails too: the row is failed («sin_respuesta») and it lands in Admin → Errores, once', async () => {
    const t = setup({ chatFails: 5 })
    await t.receive(webhookText('¿Qué ceno hoy?'), false)
    await t.minutes(3)
    expect(t.chat).toHaveBeenCalledTimes(1)
    expect(t.rows.get('wamid.in')).toMatchObject({ status: 'failed', errorMessage: UNANSWERED_MARK })
    expect(t.reports).toEqual(['el reintento falló'])
    // The person still hears the error line of the failed turn.
    expect(t.sent).toEqual([{ type: 'text', text: COPY.error }])
    expect(answeredOrMarked(t, 'wamid.in')).toBe(true)
  })

  it('a failed turn already answered with its error line: not retried', async () => {
    const t = setup({ chatFails: 1 })
    await t.receive(webhookText('¿Qué ceno hoy?'), true)
    await t.minutes(2)
    expect(t.chat).toHaveBeenCalledTimes(1)
    expect(t.rows.get('wamid.in')?.status).toBe('failed')
    expect(t.reports).toEqual([])
  })

  it('waiting behind a running turn of the same number: it waits, then its turn answers it', async () => {
    let busy = true
    const t = setup({ busy: () => busy })
    const msg = webhookText('¿Y mañana?')
    await t.receive(msg, false)
    await t.minutes(2)
    expect(t.chat).not.toHaveBeenCalled()
    busy = false
    await processInbound(msg, t.deps)
    await t.minutes(1)
    expect(t.chat).toHaveBeenCalledTimes(1)
    expect(t.rows.get('wamid.in')).toMatchObject({ status: 'processed', errorMessage: null })
    expect(t.reports).toEqual([])
  })

  it('a queue stuck past the wait: retried on its own', async () => {
    const t = setup({ busy: () => true })
    await t.receive(webhookText('¿Y mañana?'), false)
    await t.minutes(UNANSWERED_MAX_WAIT_MS / UNANSWERED_AFTER_MS)
    expect(t.chat).toHaveBeenCalledTimes(1)
    expect(t.rows.get('wamid.in')).toMatchObject({ status: 'processed', errorMessage: RETRY_MARK })
    expect(answeredOrMarked(t, 'wamid.in')).toBe(true)
  })

  it('every way a text can go ends answered or marked', async () => {
    for (const [chatFails, turn] of [[0, true], [0, false], [1, false], [3, false]] as const) {
      const t = setup({ chatFails })
      await t.receive(webhookText('Hola'), turn)
      await t.minutes(3)
      const row = t.rows.get('wamid.in')!
      expect(row.status === 'received').toBe(false)
      if (row.status === 'failed' && turn) continue // its own error line went out
      expect(answeredOrMarked(t, 'wamid.in')).toBe(true)
    }
  })
})

describe('messageFromRow (start-up sweep)', () => {
  it('turns a stored text back into its message; media and empty rows are skipped', () => {
    const createdAt = new Date('2026-12-10T19:00:00Z')
    expect(messageFromRow({ wamid: 'w1', phone: PHONE, kind: 'text', body: '¿Qué ceno?', createdAt })).toMatchObject({
      wamid: 'w1',
      from: PHONE,
      kind: 'text',
      text: '¿Qué ceno?',
      timestamp: Math.floor(createdAt.getTime() / 1000),
    })
    expect(messageFromRow({ wamid: 'w2', phone: PHONE, kind: 'audio', body: '[nota de voz]', createdAt })).toBeNull()
    expect(messageFromRow({ wamid: null, phone: PHONE, kind: 'text', body: 'hola', createdAt })).toBeNull()
    expect(messageFromRow({ wamid: 'w3', phone: PHONE, kind: 'text', body: '  ', createdAt })).toBeNull()
  })
})
