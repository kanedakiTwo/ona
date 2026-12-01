/**
 * Mimo on Telegram, pieces 2 and 3 (PRO-313; specs/telegram.md «Avisos»):
 * one alert, one channel (Telegram takes WhatsApp's place for whoever has
 * «Avisos por Telegram» on), the aviso as it is sent and kept, the Perfil →
 * Avisos rows, Mimo's description of them and the usage events.
 */
import { describe, expect, it } from 'vitest'
import { AI_SIGNATURE, buildAlertRows, type AlertsOverview } from '@ona/shared'
import { sendTelegramAviso, telegramAvisoSends, telegramCarriesAvisos } from '../services/telegram/avisos.js'
import type { TelegramSend } from '../services/telegram/format.js'
import type { TelegramHistoryEntry } from '../services/telegram/history.js'
import { channelsFor, deliverInOrder } from '../services/notifications/channels.js'
import { momentDelivery, splitAvisoChannels, telegramGuidedContext } from '../services/whatsapp/outbound.js'
import { describeAlerts } from '../services/assistant/appSkills.js'
import { PASSIVE_USAGE_EVENTS, routeUsageEvent } from '../services/usageEvents.js'
import { telegramChatLink } from '../services/telegram/linking.js'

const NOW = new Date('2026-12-01T19:30:00Z')

describe('which channel carries the avisos', () => {
  it('Telegram only with the channel on, the chat linked and its switch on', () => {
    expect(telegramCarriesAvisos({ configured: true, linked: true, notify: true })).toBe(true)
    expect(telegramCarriesAvisos({ configured: false, linked: true, notify: true })).toBe(false)
    expect(telegramCarriesAvisos({ configured: true, linked: false, notify: true })).toBe(false)
    expect(telegramCarriesAvisos({ configured: true, linked: true, notify: false })).toBe(false)
  })

  it('prep alerts: Telegram instead of WhatsApp, the phone notification behind; a kind switched off goes nowhere', () => {
    expect(channelsFor('prep_alerts', 'none', true)).toEqual(['telegram', 'push'])
    expect(channelsFor('prep_alerts', 'ready', true)).toEqual(['telegram', 'push'])
    expect(channelsFor('prep_alerts', 'kind_off', true)).toEqual([])
    // Without Telegram, as before.
    expect(channelsFor('prep_alerts', 'ready')).toEqual(['whatsapp', 'push'])
    expect(channelsFor('prep_alerts', 'none')).toEqual(['push'])
  })

  it('a prep alert that Telegram delivers is not sent again by push', async () => {
    const calls: string[] = []
    const r = await deliverInOrder(['telegram', 'push'], {
      telegram: async () => (calls.push('telegram'), { status: 'ok' }),
      push: async () => (calls.push('push'), { status: 'ok' }),
    })
    expect(r).toEqual({ status: 'sent', channel: 'telegram', errorMessage: null })
    expect(calls).toEqual(['telegram'])
  })

  it('the round of avisos: whoever gets them by Telegram leaves the WhatsApp round', () => {
    const split = splitAvisoChannels(
      [{ userId: 'ana', phone: '34600' }, { userId: 'luis', phone: '34611' }],
      [{ userId: 'ana', chatId: '1' }, { userId: 'eva', chatId: '2' }],
    )
    expect(split.whatsapp.map((l) => l.userId)).toEqual(['luis'])
    expect(split.telegram.map((l) => l.userId)).toEqual(['ana', 'eva'])
  })

  it('a moment sent by Telegram is logged as telegram; its push fallback as push', () => {
    expect(momentDelivery({ status: 'ok' }, null, 'telegram')).toEqual({ delivery: 'ok', channel: 'telegram' })
    expect(momentDelivery({ status: 'error', error: 'Telegram sendMessage 403' }, { status: 'ok' }, 'telegram')).toEqual({ delivery: 'ok', channel: 'push' })
    expect(momentDelivery({ status: 'error', error: 'x' }, null, 'telegram').delivery).toBe('error')
  })
})

describe('one aviso by Telegram', () => {
  const messages = [{ type: 'buttons' as const, text: '¿Qué tal ha salido hoy la cena (*Lentejas*)?', buttons: [{ id: 'checkin:up', title: '👍' }, { id: 'checkin:down', title: '👎' }] }]

  it('ends with the AI line, keeps the buttons as a reply keyboard, and the history keeps it without the line', () => {
    const { sends, history } = telegramAvisoSends(messages, 'dinner_checkin', NOW)
    expect(sends).toHaveLength(1)
    expect(sends[0].text).toBe(`¿Qué tal ha salido hoy la cena (<b>Lentejas</b>)?\n\n${AI_SIGNATURE}`)
    expect(AI_SIGNATURE).toBe('— Mimo, asistente con IA')
    expect(sends[0].reply_markup).toMatchObject({ keyboard: [[{ text: '👍' }, { text: '👎' }]], one_time_keyboard: true })
    expect(history).toEqual([
      { direction: 'out', kind: 'dinner_checkin', body: '¿Qué tal ha salido hoy la cena (*Lentejas*)?\n⟦botones: 👍 | 👎⟧', status: 'sent', createdAt: NOW.toISOString() },
    ])
  })

  it('sent: kept in the chat history and counted; a Telegram error is returned and nothing is counted', async () => {
    const sent: TelegramSend[] = []
    const kept: TelegramHistoryEntry[] = []
    const tracked: string[] = []
    const deps = {
      sendMessage: async (_chatId: string, s: TelegramSend) => void sent.push(s),
      appendHistory: async (_chatId: string, e: TelegramHistoryEntry[]) => void kept.push(...e),
      track: (_userId: string, kind: string) => void tracked.push(kind),
    }
    expect(await sendTelegramAviso({ userId: 'u1', chatId: '42' }, messages, 'dinner_checkin', NOW, deps)).toEqual({ status: 'ok' })
    expect(sent).toHaveLength(1)
    expect(kept).toHaveLength(1)
    expect(tracked).toEqual(['dinner_checkin'])

    const failing = { ...deps, sendMessage: async () => { throw new Error('Telegram sendMessage 403: bot was blocked by the user') } }
    const out = await sendTelegramAviso({ userId: 'u1', chatId: '42' }, messages, 'dinner_checkin', NOW, failing)
    expect(out.status).toBe('error')
    expect(out.error).toMatch(/blocked/)
    expect(tracked).toEqual(['dinner_checkin'])
  })

  it('the writer sees the chat without the AI line, the earlier messages of the kind and the last avisos', () => {
    const at = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString()
    const history: TelegramHistoryEntry[] = [
      { direction: 'out', kind: 'dinner_checkin', body: '¿Qué tal la cena de ayer?', status: 'sent', createdAt: at(600) },
      { direction: 'in', kind: 'text', body: 'muy rica', status: 'processed', createdAt: at(590) },
      { direction: 'out', kind: 'reply', body: `Apuntado.\n\n${AI_SIGNATURE}`, status: 'sent', createdAt: at(589) },
      { direction: 'out', kind: 'shopping_reminder', body: '¿Hoy toca compra?', status: 'sent', createdAt: at(300) },
    ]
    const ctx = telegramGuidedContext(history, 'dinner_checkin', ['dislikes: ["coliflor"]'])
    expect(ctx.memory).toEqual(['dislikes: ["coliflor"]'])
    expect(ctx.recent.map((r) => `${r.who}: ${r.text}`)).toEqual([
      'mimo: ¿Qué tal la cena de ayer?',
      'usuario: muy rica',
      'mimo: Apuntado.',
      'mimo: ¿Hoy toca compra?',
    ])
    expect(ctx.previous).toEqual(['¿Qué tal la cena de ayer?'])
    expect(ctx.lastAvisos).toEqual(['¿Hoy toca compra?', '¿Qué tal la cena de ayer?'])
  })
})

describe('Perfil → Avisos with Telegram', () => {
  const base = { userPrefs: {}, whatsapp: { linked: true, notify: true, prefs: {} }, pushSubscribed: true }

  it('«Avisos por Telegram» on: every message aviso says «Por Telegram», with the phone notification behind', () => {
    const rows = buildAlertRows({ ...base, telegram: { available: true, notify: true } })
    const cooking = rows.find((r) => r.kind === 'cooking_reminder')!
    expect(cooking).toMatchObject({ channel: 'telegram', fallback: 'push', note: null })
    expect(rows.find((r) => r.kind === 'prep_alerts')).toMatchObject({ channel: 'telegram' })
    expect(rows.find((r) => r.kind === 'weekly_autoplan')).toMatchObject({ channel: 'app' })
    expect(rows.some((r) => r.channel === 'whatsapp')).toBe(false)
  })

  it('switch off (or the channel off): WhatsApp as before', () => {
    for (const telegram of [{ available: true, notify: false }, { available: false, notify: true }, undefined]) {
      expect(buildAlertRows({ ...base, telegram }).find((r) => r.kind === 'cooking_reminder')).toMatchObject({ channel: 'whatsapp' })
    }
  })

  it('with no chat, the note names Telegram only while the channel is on', () => {
    const none = { userPrefs: {}, whatsapp: { linked: false, notify: false, prefs: null }, pushSubscribed: false }
    expect(buildAlertRows({ ...none, telegram: { available: true, notify: false } }).find((r) => r.kind === 'cooking_reminder')!.note).toBe(
      'Solo llega por WhatsApp o Telegram.',
    )
    expect(buildAlertRows({ ...none, telegram: { available: true, notify: false } }).find((r) => r.kind === 'prep_alerts')!.note).toBe(
      'Conecta WhatsApp o Telegram o activa las notificaciones del móvil.',
    )
    expect(buildAlertRows(none).find((r) => r.kind === 'cooking_reminder')!.note).toBe('Solo llega por WhatsApp.')
  })

  it('Mimo says where they arrive', () => {
    const o: AlertsOverview = {
      whatsapp: { linked: true, notify: true },
      telegram: { available: true, linked: true, notify: true },
      push: { subscribed: false },
      kinds: buildAlertRows({ ...base, pushSubscribed: false, telegram: { available: true, notify: true } }),
      times: { daily_brief: { time: '09:00', custom: false }, dinner_checkin: { time: '22:00', custom: false } },
    }
    const text = describeAlerts(o)
    expect(text).toContain('Telegram conectado: los avisos llegan por Telegram, no por WhatsApp.')
    expect(text).toContain('Hora de empezar a cocinar (cooking_reminder): encendido, por Telegram')
    // The channel off: Mimo doesn't mention Telegram at all.
    const off: AlertsOverview = { ...o, telegram: { available: false, linked: false, notify: false }, kinds: buildAlertRows({ ...base, pushSubscribed: false }) }
    expect(describeAlerts(off)).not.toContain('Telegram')
  })
})

describe('usage events and links', () => {
  it('unlinking and the profile switch are counted, as passive events', () => {
    expect(routeUsageEvent({ method: 'DELETE', path: '/telegram/link', body: {} } as any)).toMatchObject({ name: 'telegram_unlinked' })
    expect(routeUsageEvent({ method: 'PATCH', path: '/telegram/link', body: { notify: false } } as any)).toMatchObject({
      name: 'telegram_avisos_changed',
      props: { on: false, via: 'perfil' },
    })
    for (const n of ['telegram_unlinked', 'telegram_avisos_changed', 'telegram_aviso_sent']) expect(PASSIVE_USAGE_EVENTS.has(n)).toBe(true)
    expect(PASSIVE_USAGE_EVENTS.has('telegram_linked')).toBe(false)
  })

  it('«Abrir chat con Mimo» goes to the bot', () => {
    expect(telegramChatLink('@MimoiaBot')).toBe('https://t.me/MimoiaBot')
  })
})
