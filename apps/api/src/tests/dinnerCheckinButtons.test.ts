/**
 * PRO-1484 (reviewer, `aviso.dinner_checkin.toque_sin_botones`): the dinner
 * check-in invites a tap («basta un toque»), so inside the 24 h window it
 * never goes out without its buttons — alone or merged in one moment with
 * another aviso that has buttons of its own.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { AI_SIGNATURE } from '@ona/shared'

type Sent = { to: string; m: OutboundMessage }
const sent: Sent[] = []
let inboundTexts: string[] = []
vi.mock('../services/whatsapp/client.js', () => ({
  sendMessage: async (to: string, m: OutboundMessage) => {
    sent.push({ to, m })
    return `wamid.${sent.length}`
  },
  sendTemplate: async () => 'wamid.tpl',
}))
vi.mock('../services/whatsapp/store.js', async (orig) => ({
  ...(await orig<typeof import('../services/whatsapp/store.js')>()),
  insertOutbound: async () => {},
  recentInboundTexts: async () => inboundTexts,
}))
vi.mock('../services/whatsapp/serviceCost.js', () => ({ recordServiceMessageCost: async () => {} }))

const { sendProactive } = await import('../services/whatsapp/outbound.js')
const { CHECKIN_BUTTONS, COOKING_BUTTONS, formatDinnerCheckin, mergeMessages, withCheckinButtons, hasCheckinButtons } = await import(
  '../services/whatsapp/proactive.js'
)
import type { OutboundMessage } from '../services/whatsapp/render.js'
import type { LinkWithUser } from '../services/whatsapp/store.js'

const NOW = new Date('2026-12-25T21:30:00Z')
const PHONE = '34600001484'
const link = { userId: 'u1', phone: PHONE, lastInboundAt: new Date(NOW.getTime() - 2 * 60 * 60 * 1000) } as LinkWithUser
const CHECKIN_IDS = CHECKIN_BUTTONS.map((b) => b.id)
const idsOf = (m: OutboundMessage) => (m.type === 'buttons' ? m.buttons.map((b) => b.id) : [])
const written = '¿Qué tal ha salido hoy la cena (*Lentejas*)? Basta un toque abajo.'

/** The check-in as it left: some message with its three buttons. */
function checkinButtonsSent(): string[] {
  return sent.map((s) => idsOf(s.m)).find((ids) => CHECKIN_IDS.every((id) => ids.includes(id))) ?? []
}

beforeEach(() => {
  sent.length = 0
  inboundTexts = []
})

describe('sending the dinner check-in inside the 24 h window', () => {
  it('goes with its three buttons, as planned', async () => {
    expect(await sendProactive(link, [formatDinnerCheckin('Lentejas')], 'dinner_checkin', NOW)).toEqual({ status: 'ok' })
    expect(sent).toHaveLength(1)
    expect(checkinButtonsSent()).toEqual(CHECKIN_IDS)
  })

  it('a check-in that reached the send as bare text still leaves with its buttons, on that same text', async () => {
    await sendProactive(link, [{ type: 'text', text: written }], 'dinner_checkin', NOW)
    expect(sent).toHaveLength(1)
    expect(sent[0].m).toEqual({ type: 'buttons', text: `${written}\n\n${AI_SIGNATURE}`, buttons: CHECKIN_BUTTONS.map((b) => ({ ...b })) })
  })

  it('in English, the buttons get their English titles', async () => {
    inboundTexts = ['Hi, what should I cook tonight?', 'Thanks, sounds good']
    await sendProactive(link, [{ type: 'text', text: 'How did tonight’s dinner go (*Lentils*)?' }], 'dinner_checkin', NOW)
    expect(sent[0].m.type === 'buttons' && sent[0].m.buttons.map((b) => b.title)).toEqual(['👍', '👎', "Didn't make it"])
  })

  it('merged after «hora de cocinar» (its buttons first), the check-in keeps its own', async () => {
    const cooking: OutboundMessage = { type: 'buttons', text: 'Toca empezar con *Carrilleras* a las 20:00.', buttons: COOKING_BUTTONS.map((b) => ({ ...b })) }
    const merged = mergeMessages([[cooking], [{ ...formatDinnerCheckin('Lentejas'), text: written }]])
    await sendProactive(link, merged, 'cooking_reminder', NOW, { withCheckin: true })
    expect(checkinButtonsSent()).toEqual(CHECKIN_IDS)
    expect(sent.find((s) => idsOf(s.m).includes('checkin:up'))?.m.text).toContain(written)
    expect(sent.some((s) => idsOf(s.m).includes('cooking:ok'))).toBe(true)
  })

  it('in a moment led by another kind, the send still checks the check-in has them', async () => {
    await sendProactive(link, [{ type: 'text', text: `Mañana es lunes.\n\n${written}` }], 'weekly_nudge', NOW, { withCheckin: true })
    expect(checkinButtonsSent()).toEqual(CHECKIN_IDS)
  })

  it('no other aviso gets them', async () => {
    await sendProactive(link, [{ type: 'text', text: 'Saca el pollo del congelador.' }], 'alert', NOW)
    expect(sent.every((s) => s.m.type === 'text')).toBe(true)
  })
})

describe('withCheckinButtons / mergeMessages (pure)', () => {
  it('leaves a message that already has them as it is', () => {
    const m = [formatDinnerCheckin('Lentejas')]
    expect(withCheckinButtons(m)).toBe(m)
    expect(hasCheckinButtons(m)).toBe(true)
  })

  it('a text too long for a message with buttons: they go in one of their own, under a short question', () => {
    const long: OutboundMessage = { type: 'text', text: 'x'.repeat(1100) }
    const out = withCheckinButtons([long])
    expect(out).toHaveLength(2)
    expect(out[0]).toBe(long)
    expect(out[1]).toMatchObject({ type: 'buttons', text: '¿Qué tal ha salido hoy la cena?' })
    expect(idsOf(out[1])).toEqual(CHECKIN_IDS)
  })

  it('two parts with buttons: the second is never left without them', () => {
    const a: OutboundMessage = { type: 'buttons', text: 'A', buttons: [{ id: 'nudge:yes', title: 'Sí' }] }
    const b: OutboundMessage = { type: 'buttons', text: 'B', buttons: [{ id: 'checkin:up', title: '👍' }] }
    expect(mergeMessages([[{ type: 'text', text: 'T' }], [a], [b]])).toEqual([{ ...a, text: 'T\n\nA' }, b])
  })
})
