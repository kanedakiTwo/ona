import { env } from '../../config/env.js'
import { stripAiSignature, withAiSignature } from '../whatsapp/aiNotice.js'
import { outboundBody, type OutboundMessage } from '../whatsapp/render.js'
import type { ChannelOutcome } from '../whatsapp/proactive.js'
import { trackEvent } from '../usageEvents.js'
import * as client from './client.js'
import { isTelegramConfigured } from './config.js'
import { toTelegramSends, type TelegramSend } from './format.js'
import type { TelegramHistoryEntry } from './history.js'
import * as store from './store.js'

/**
 * Avisos by Telegram (PRO-313, piece 3; specs/telegram.md «Avisos»). One
 * alert, one channel: whoever has «Avisos por Telegram» on gets every aviso
 * here (the morning menu, start cooking, the dinner question, shopping,
 * Sunday, the freezer review and the prep alerts) and not by WhatsApp. The
 * planning, the weekly budget, the hours and the switches of Perfil → Avisos
 * are WhatsApp's (`whatsapp/outbound.ts` `runProactiveTick`); only the
 * sending is here. Telegram has no templates nor a 24 h window: the bot can
 * write whenever the person pressed «Iniciar», which linking already did.
 */

/**
 * Pure: does Telegram carry this person's avisos? Only with the channel on,
 * the chat linked and its switch on. When false, the avisos go as before
 * (WhatsApp if it's on, else the phone notification for the prep alerts).
 */
export function telegramCarriesAvisos(s: { configured: boolean; linked: boolean; notify: boolean }): boolean {
  return s.configured && s.linked && s.notify
}

/** The person's Telegram link when it takes the avisos now; null otherwise. Never throws. */
export async function telegramAvisoLink(userId: string): Promise<store.TelegramAvisoLink | null> {
  if (!isTelegramConfigured()) return null
  try {
    return await store.getAvisoLink(userId)
  } catch (err: any) {
    console.warn('[telegram] aviso link not read:', err?.message ?? err)
    return null
  }
}

/**
 * Pure: what one aviso sends and what the chat's history keeps. The AI line
 * («— Mimo, asistente con IA», LEG-34) goes at the end, added by the code;
 * the history keeps the text without it, so Mimo never copies it, and with
 * the aviso's kind, so a short «sí» afterwards reads against its question.
 */
export function telegramAvisoSends(
  messages: OutboundMessage[],
  kind: string,
  now: Date,
): { sends: TelegramSend[]; history: TelegramHistoryEntry[] } {
  return {
    sends: toTelegramSends(withAiSignature(messages)),
    history: messages.map((m) => ({ direction: 'out' as const, kind, body: stripAiSignature(outboundBody(m)), status: 'sent', createdAt: now.toISOString() })),
  }
}

export interface TelegramAvisoDeps {
  sendMessage: (chatId: string, send: TelegramSend) => Promise<unknown>
  appendHistory: (chatId: string, entries: TelegramHistoryEntry[], now: Date) => Promise<void>
  track: (userId: string, kind: string) => void
}

const realDeps: TelegramAvisoDeps = {
  sendMessage: (chatId, send) => client.sendMessage(chatId, send),
  appendHistory: (chatId, entries, now) => store.appendHistory(chatId, entries, now),
  track: (userId, kind) => trackEvent('telegram_aviso_sent', { userId, props: { kind } }),
}

/** One aviso (already planned and written) to one chat. Never throws. */
export async function sendTelegramAviso(
  link: Pick<store.TelegramAvisoLink, 'userId' | 'chatId'>,
  messages: OutboundMessage[],
  kind: string,
  now: Date = new Date(),
  deps: TelegramAvisoDeps = realDeps,
): Promise<ChannelOutcome> {
  if (messages.length === 0) return { status: 'skipped' }
  const { sends, history } = telegramAvisoSends(messages, kind, now)
  try {
    for (const s of sends) await deps.sendMessage(link.chatId, s)
  } catch (err: any) {
    const error = String(err?.message ?? err).slice(0, 300)
    console.error(`[telegram] aviso ${kind} failed:`, error)
    return { status: 'error', error }
  }
  try {
    await deps.appendHistory(link.chatId, history, now)
  } catch (err: any) {
    console.warn('[telegram] aviso not kept in the history:', err?.message ?? err)
  }
  deps.track(link.userId, kind)
  return { status: 'ok' }
}

/** A prep alert from `notification_schedule` («Acuérdate: …») → Telegram, like WhatsApp's. */
export async function deliverAlertOverTelegram(
  userId: string,
  payload: { title: string; body: string; url?: string },
  now: Date = new Date(),
): Promise<ChannelOutcome> {
  const link = await telegramAvisoLink(userId)
  if (!link) return { status: 'skipped' }
  const more = payload.url ? `\n\nVer en la app: ${env.WEB_PUBLIC_URL}${payload.url}` : ''
  return sendTelegramAviso(link, [{ type: 'text', text: `*${payload.title}*\n${payload.body}${more}` }], 'alert', now)
}
