import express, { Router } from 'express'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { env } from '../config/env.js'
import { db } from '../db/connection.js'
import { users } from '../db/schema.js'
import { authMiddleware, type AuthRequest } from '../middleware/auth.js'
import { isWhatsAppAvailableFor, isWhatsAppConfigured } from '../services/whatsapp/config.js'
import { verifySignature } from '../services/whatsapp/signature.js'
import { parseWebhookPayload } from '../services/whatsapp/webhookParser.js'
import { enqueueInbound } from '../services/whatsapp/inbound.js'
import { buildInboundDeps, initialInboundBody } from '../services/whatsapp/wiring.js'
import { watchUnanswered } from '../services/whatsapp/unansweredWatch.js'
import * as store from '../services/whatsapp/store.js'
import { setAlertPrefs } from '../services/notifications/alertPrefs.js'
import { buildWaLink, linkMessageText, maskPhone } from '../services/whatsapp/linking.js'
import { PROACTIVE_KINDS, kindEnabled, kindsSwitchedOff } from '../services/whatsapp/proactive.js'
import { alertChanges, trackEvent } from '../services/usageEvents.js'
import { runWithCostUser } from '../services/costLedger.js'
import { loadNudgeState, markNudgeShown, shouldShowWhatsAppNudge } from '../services/whatsapp/nudge.js'

// ─── Public webhook (Meta → Mimoia) ─────────────────────────────────
//
// Mounted in index.ts BEFORE `express.json()`: the signature is an HMAC of
// the raw bytes, so this router reads the body itself with `express.raw`.
export const whatsappWebhookRouter = Router()

// GET handshake when the webhook URL is saved in the Meta dashboard.
whatsappWebhookRouter.get('/whatsapp/webhook', (req, res) => {
  const mode = req.query['hub.mode']
  const token = req.query['hub.verify_token']
  const challenge = req.query['hub.challenge']
  if (
    env.WHATSAPP_VERIFY_TOKEN &&
    mode === 'subscribe' &&
    token === env.WHATSAPP_VERIFY_TOKEN &&
    typeof challenge === 'string'
  ) {
    res.status(200).type('text/plain').send(challenge)
    return
  }
  res.sendStatus(403)
})

whatsappWebhookRouter.post(
  '/whatsapp/webhook',
  express.raw({ type: '*/*', limit: '2mb' }),
  async (req, res) => {
    if (!isWhatsAppConfigured()) {
      res.sendStatus(503)
      return
    }
    const raw: Buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)
    if (!verifySignature(raw, req.get('x-hub-signature-256'), env.WHATSAPP_APP_SECRET)) {
      res.sendStatus(401)
      return
    }

    let payload: unknown
    try {
      payload = JSON.parse(raw.toString('utf8'))
    } catch {
      res.sendStatus(400)
      return
    }

    // Persist each message, then queue it right away: the unique wamid drops
    // Meta's retries, so a message stored but never queued (e.g. a later
    // message in the same batch failed and we answered 500) would be lost.
    let deps: ReturnType<typeof buildInboundDeps> | null = null
    let failed = false
    for (const msg of parseWebhookPayload(payload)) {
      try {
        if (await store.insertInbound(msg, initialInboundBody(msg))) {
          deps ??= buildInboundDeps()
          // Processing (several seconds with the model) continues after the
          // response; Meta wants a fast 200. Each turn gets its own cost-ledger
          // context; the user is filled in once the phone resolves.
          const turnDeps = deps
          void runWithCostUser(null, () => enqueueInbound(msg, turnDeps), 'whatsapp')
          // PRO-1452: no answer within a minute → its turn once more (unanswered.ts).
          watchUnanswered(msg)
        }
      } catch (err: any) {
        failed = true
        console.error('[whatsapp] webhook persist failed:', err?.message ?? err)
      }
    }
    // 500 makes Meta retry the batch; already-stored messages dedupe.
    res.sendStatus(failed ? 500 : 200)
  },
)

// ─── Authed management endpoints (/profile card) ────────────────
const router = Router()

async function loadEmail(userId: string): Promise<string | null> {
  const [row] = await db.select({ email: users.email }).from(users).where(eq(users.id, userId)).limit(1)
  return row?.email ?? null
}

async function isAvailableFor(userId: string): Promise<boolean> {
  return isWhatsAppAvailableFor(await loadEmail(userId))
}

// GET /whatsapp/status — what the profile card renders.
router.get('/whatsapp/status', authMiddleware, async (req: AuthRequest, res) => {
  try {
    const available = await isAvailableFor(req.userId!)
    const link = await store.getLinkByUser(req.userId!)
    const botNumber = env.WHATSAPP_DISPLAY_NUMBER || null
    // The reminder card on /menu (PRO-107); only looked up when it could apply.
    const nudge =
      available && !link
        ? shouldShowWhatsAppNudge({ available, linked: false, ...(await loadNudgeState(req.userId!)) })
        : false
    res.json({
      available,
      linked: Boolean(link),
      nudge,
      phone: link ? maskPhone(link.phone) : null,
      notify: link?.notify ?? false,
      prefs: link?.prefs ?? {},
      chatLink: available && link && botNumber ? buildWaLink(botNumber) : null,
    })
  } catch (err: any) {
    console.error('[whatsapp] status error:', err?.message ?? err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// POST /whatsapp/nudge/seen — the /menu reminder card was shown (PRO-107): never again.
router.post('/whatsapp/nudge/seen', authMiddleware, async (req: AuthRequest, res) => {
  try {
    await markNudgeShown(req.userId!)
    res.status(204).end()
  } catch (err: any) {
    console.error('[whatsapp] nudge error:', err?.message ?? err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// POST /whatsapp/link-code — one-time code + wa.me deep link with it prefilled.
router.post('/whatsapp/link-code', authMiddleware, async (req: AuthRequest, res) => {
  try {
    if (!(await isAvailableFor(req.userId!))) {
      res.status(403).json({ error: 'WhatsApp no está disponible para tu cuenta.', code: 'WHATSAPP_UNAVAILABLE' })
      return
    }
    const { code, expiresAt } = await store.createLinkCode(req.userId!)
    const botNumber = env.WHATSAPP_DISPLAY_NUMBER
    res.status(201).json({
      code,
      expiresAt: expiresAt.toISOString(),
      message: linkMessageText(code),
      waLink: botNumber ? buildWaLink(botNumber, linkMessageText(code)) : null,
    })
  } catch (err: any) {
    console.error('[whatsapp] link-code error:', err?.message ?? err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

const patchLinkSchema = z
  .object({
    notify: z.boolean().optional(),
    /** Per-kind switches, e.g. { daily_brief: false }. */
    prefs: z.record(z.enum(PROACTIVE_KINDS), z.boolean()).optional(),
  })
  .refine((b) => b.notify !== undefined || b.prefs !== undefined, 'Nada que cambiar')

// PATCH /whatsapp/link — master switch and/or per-kind proactive switches.
router.patch('/whatsapp/link', authMiddleware, async (req: AuthRequest, res) => {
  const parsed = patchLinkSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Body inválido: { notify?: boolean, prefs?: { <tipo>: boolean } }' })
    return
  }
  try {
    const link = await store.getLinkByUser(req.userId!)
    if (!link) {
      res.status(404).json({ error: 'No tienes WhatsApp conectado.' })
      return
    }
    // PRO-237: through the «Avisos» switches, so both stores keep agreeing.
    if (parsed.data.prefs) await setAlertPrefs(req.userId!, parsed.data.prefs)
    if (parsed.data.notify !== undefined) await store.setNotify(req.userId!, parsed.data.notify)
    // PRO-216: households that switch avisos off, for the weekly review.
    for (const kind of kindsSwitchedOff(link, parsed.data)) trackEvent('notifications_off', { userId: req.userId!, props: { kind } })
    const after = await store.getLinkByUser(req.userId!)
    // PRO-120: every WhatsApp switch that changed (`all` = the master switch).
    if (after) {
      const onMap = (l: { notify: boolean; prefs: Record<string, boolean> | null | undefined }) => ({
        all: l.notify,
        ...Object.fromEntries(PROACTIVE_KINDS.map((k) => [k, kindEnabled(l.prefs, k)])),
      })
      for (const props of alertChanges(onMap(link), onMap(after))) trackEvent('alerts_changed', { userId: req.userId!, props })
    }
    res.json({ notify: after?.notify ?? parsed.data.notify ?? link.notify, prefs: after?.prefs ?? {} })
  } catch (err: any) {
    console.error('[whatsapp] patch link error:', err?.message ?? err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// DELETE /whatsapp/link — disconnect this account's phone.
router.delete('/whatsapp/link', authMiddleware, async (req: AuthRequest, res) => {
  try {
    await store.unlink(req.userId!)
    res.sendStatus(204)
  } catch (err: any) {
    console.error('[whatsapp] unlink error:', err?.message ?? err)
    res.status(500).json({ error: 'Internal server error' })
  }
})

export default router
