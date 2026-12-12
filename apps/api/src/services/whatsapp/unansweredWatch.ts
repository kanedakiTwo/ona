import { and, eq, gte, lte } from 'drizzle-orm'
import { db } from '../../db/connection.js'
import { whatsappMessages } from '../../db/schema.js'
import { recordAppError, serverRelease } from '../appErrors.js'
import { runWithCostUser } from '../costLedger.js'
import { isWhatsAppConfigured } from './config.js'
import { retryTurn, turnBusy, type InboundDeps } from './inbound.js'
import { createUnansweredWatch, messageFromRow, UNANSWERED_AFTER_MS, UNANSWERED_SWEEP_MS, type UnansweredWatch } from './unanswered.js'
import { buildInboundDeps } from './wiring.js'
import type { InboundMessage } from './webhookParser.js'

/** PRO-1452: the real watch behind the webhook (unanswered.ts). */
let watch: UnansweredWatch | null = null
let inboundDeps: InboundDeps | null = null

function realWatch(): UnansweredWatch {
  watch ??= createUnansweredWatch({
    status: async (wamid) => {
      const [row] = await db.select({ status: whatsappMessages.status }).from(whatsappMessages).where(eq(whatsappMessages.wamid, wamid)).limit(1)
      return row?.status ?? null
    },
    busy: turnBusy,
    retry: (msg) => {
      inboundDeps ??= buildInboundDeps()
      const deps = inboundDeps
      return runWithCostUser(null, () => retryTurn(msg, deps), 'whatsapp')
    },
    mark: async (wamid, patch) => {
      await db.update(whatsappMessages).set(patch).where(eq(whatsappMessages.wamid, wamid))
    },
    // Admin → Errores: one group (no phone, no text of the message).
    report: (msg, reason) =>
      recordAppError({
        kind: 'server',
        message: `WhatsApp: mensaje sin respuesta (${msg.kind}): ${reason}`,
        path: 'POST /whatsapp/webhook',
        release: serverRelease(),
      }),
  })
  return watch
}

/** A message just stored by the webhook: answered within a minute, or its turn retried once. */
export function watchUnanswered(msg: InboundMessage): void {
  realWatch().watch(msg)
}

/** On start-up: the recent texts still `received` lost their turn with the previous process. */
export async function sweepUnanswered(now: Date = new Date()): Promise<number> {
  if (!isWhatsAppConfigured()) return 0
  const rows = await db
    .select({ wamid: whatsappMessages.wamid, phone: whatsappMessages.phone, kind: whatsappMessages.kind, body: whatsappMessages.body, createdAt: whatsappMessages.createdAt })
    .from(whatsappMessages)
    .where(
      and(
        eq(whatsappMessages.direction, 'in'),
        eq(whatsappMessages.status, 'received'),
        gte(whatsappMessages.createdAt, new Date(now.getTime() - UNANSWERED_SWEEP_MS)),
        lte(whatsappMessages.createdAt, now),
      ),
    )
  let n = 0
  for (const row of rows) {
    const msg = messageFromRow(row)
    if (!msg) continue
    realWatch().watch(msg, row.createdAt.getTime() + UNANSWERED_AFTER_MS - now.getTime())
    n++
  }
  if (n > 0) console.warn(`[whatsapp] ${n} unanswered message(s) from before the restart: watching them`)
  return n
}
