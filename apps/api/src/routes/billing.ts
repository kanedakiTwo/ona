import express, { Router, type RequestHandler } from 'express'
import { eq } from 'drizzle-orm'
import { checkoutRequestSchema, founderPriceIfSubscribing, mimoCreditsFromMicros, trialDaysFor, type BillingState, type MimoCredits, type PlanKey } from '@ona/shared'
import { env } from '../config/env.js'
import { db } from '../db/connection.js'
import { households, users } from '../db/schema.js'
import { authMiddleware, type AuthRequest } from '../middleware/auth.js'
import {
  LIVE_STATUSES,
  billingStateFor,
  buildCheckoutParams,
  createDbSubscriptionRepo,
  createStripeGateway,
  firstChargeInstant,
  handleBillingEvent,
  isBillingConfigured,
  type BillingGateway,
  type PaymentFailure,
  type SubscriptionRepo,
} from '../services/billing.js'
import { budgetMicrosFor, getMonthlySpendMicros } from '../services/advisorBudget.js'
import { creatorRefsSql } from '../services/creatorTrial.js'
import { householdWeekResolved, trialFirstDay } from '../services/founderOffer.js'
import { createPaymentFailedNotifier } from '../services/paymentFailures.js'
import { liveGrantFor } from '../services/planGrants.js'

/**
 * Subscriptions (specs/billing.md).
 *
 *   GET  /billing            auth: plan state of the caller's household (+ `grant`, a given seat of Esencial)
 *   POST /billing/checkout   auth, household owner: Stripe Checkout URL for a plan + period
 *   POST /billing/portal     auth, household owner: Stripe customer portal URL (change card, cancel); { cancel: true } → cancel flow
 *   POST /billing/webhook    Stripe → us, signed; mounted BEFORE express.json() (raw body); subscriptions + invoice.payment_failed (PRO-386)
 */

export interface Payer {
  householdId: string
  email: string
  isOwner: boolean
  /** Sign-up: the 14-day trial counts from it (or from launch day for the beta). */
  createdAt: Date | null
  /** The household's creation: its 14-day trial counts from it (PRO-135). */
  householdCreatedAt?: Date | null
  /** The household's trial length: 28 days with a creator's link (PRO-353). */
  trialDays?: number
}

export interface BillingDeps {
  repo: SubscriptionRepo
  gateway: BillingGateway
  /** Payments switched on (Stripe keys set). */
  enabled: () => boolean
  payer: (userId: string) => Promise<Payer | null>
  now: () => Date
  webUrl: string
  auth: RequestHandler
  /** PRO-384: what the founder offer needs (resolved week, already sent). Only asked in the trial. */
  offerSignals: (payer: Payer) => Promise<{ weekResolved: boolean; founderOfferAt: Date | null }>
  /** Plazas regaladas: the household's live seat of Esencial (active or waiting), if any. */
  grant: (householdId: string) => Promise<{ plan: PlanKey; startsAt: Date; endsAt: Date } | null>
  /** The caller's Mimo spend this month and their real cap, in micro-euros (shown as credits). */
  mimoSpend: (userId: string) => Promise<{ spentMicros: number; budgetMicros: number }>
}

/**
 * Pure: the caller's Mimo credits (Miguel, 2026-12-11), from their real cap
 * (their own, their household's set by hand, or their plan's). Null on Gratis.
 */
export function mimoCreditsOf(access: BillingState['access'], spend: { spentMicros: number; budgetMicros: number } | null): MimoCredits | null {
  if (access.state === 'gratis' || !spend) return null
  const total = mimoCreditsFromMicros(spend.budgetMicros)
  const spent = spend.spentMicros >= spend.budgetMicros
  return { used: spent ? total : Math.min(total, mimoCreditsFromMicros(spend.spentMicros)), total, spent }
}

async function loadMimoSpend(userId: string): Promise<{ spentMicros: number; budgetMicros: number }> {
  const [budgetMicros, spentMicros] = await Promise.all([budgetMicrosFor(userId), getMonthlySpendMicros(userId)])
  return { spentMicros, budgetMicros }
}

async function loadOfferSignals(payer: Payer): Promise<{ weekResolved: boolean; founderOfferAt: Date | null }> {
  try {
    const [h] = await db.select({ at: households.founderOfferAt }).from(households).where(eq(households.id, payer.householdId)).limit(1)
    const founderOfferAt = h?.at ?? null
    if (founderOfferAt || !payer.householdCreatedAt) return { weekResolved: false, founderOfferAt }
    return { weekResolved: await householdWeekResolved(payer.householdId, trialFirstDay(payer.householdCreatedAt, payer.trialDays)), founderOfferAt }
  } catch (err) {
    console.error('[billing] founder offer signals failed:', err)
    return { weekResolved: false, founderOfferAt: null }
  }
}

async function loadPayer(userId: string): Promise<Payer | null> {
  const [u] = await db
    .select({ email: users.email, householdId: users.primaryHouseholdId, createdAt: users.createdAt })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  if (!u?.householdId) return null
  const [h] = await db
    .select({ ownerId: households.ownerId, createdAt: households.createdAt, creatorRefs: creatorRefsSql('households') })
    .from(households)
    .where(eq(households.id, u.householdId))
    .limit(1)
  return {
    householdId: u.householdId,
    email: u.email,
    isOwner: h?.ownerId === userId,
    createdAt: u.createdAt ?? null,
    householdCreatedAt: h?.createdAt ?? null,
    trialDays: trialDaysFor(h?.creatorRefs),
  }
}

function defaults(): BillingDeps {
  return {
    repo: createDbSubscriptionRepo(),
    gateway: createStripeGateway(),
    enabled: isBillingConfigured,
    payer: loadPayer,
    now: () => new Date(),
    webUrl: env.WEB_PUBLIC_URL,
    auth: authMiddleware as RequestHandler,
    offerSignals: loadOfferSignals,
    grant: async (householdId) => {
      try {
        return await liveGrantFor(householdId)
      } catch (err) {
        console.error('[billing] plan grant read failed:', err)
        return null
      }
    },
    mimoSpend: loadMimoSpend,
  }
}

const NOT_OWNER = 'Solo quien gestiona el hogar puede suscribirlo. Pídeselo a esa persona desde Mi casa.'
const DISABLED = 'Los pagos aún no están abiertos.'
const STRIPE_DOWN = 'No hemos podido conectar con la pasarela de pago. Inténtalo en un momento.'

export function createBillingRouter(overrides: Partial<BillingDeps> = {}): Router {
  const d = { ...defaults(), ...overrides }
  const router = Router()

  router.get('/billing', d.auth, async (req: AuthRequest, res) => {
    const payer = await d.payer(req.userId!)
    const row = payer ? await d.repo.latestForHousehold(payer.householdId) : null
    const grant = payer ? await d.grant(payer.householdId) : null
    const now = d.now()
    const opts = {
      grant,
      enabled: d.enabled(),
      canManage: !!payer?.isOwner,
      now,
      userCreatedAt: payer?.createdAt ?? null,
      householdCreatedAt: payer?.householdCreatedAt ?? null,
      trialDays: payer?.trialDays,
    }
    let state = billingStateFor(row, opts)
    // PRO-384: before day 10 the offer depends on the resolved week; ask only then.
    if (payer && state.access.state === 'trial' && !state.subscription && !state.founder.offer) {
      state = billingStateFor(row, { ...opts, ...(await d.offerSignals(payer)) })
    }
    // Miguel, 2026-12-11: the caller's own Mimo credits; a failed read hides them, never the page.
    let mimoCredits: MimoCredits | null = null
    if (state.access.state !== 'gratis') {
      try {
        mimoCredits = mimoCreditsOf(state.access, await d.mimoSpend(req.userId!))
      } catch (err) {
        console.warn('[billing] Mimo credits not read:', (err as Error)?.message ?? err)
      }
    }
    res.json({ ...state, mimoCredits })
  })

  router.post('/billing/checkout', d.auth, async (req: AuthRequest, res) => {
    if (!d.enabled()) {
      res.status(503).json({ error: DISABLED, code: 'BILLING_DISABLED' })
      return
    }
    const parsed = checkoutRequestSchema.safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({ error: 'Elige un plan y si lo pagas al mes o al año.' })
      return
    }
    const payer = await d.payer(req.userId!)
    if (!payer?.isOwner) {
      res.status(403).json({ error: NOT_OWNER, code: 'NOT_HOUSEHOLD_OWNER' })
      return
    }
    const latest = await d.repo.latestForHousehold(payer.householdId)
    if (latest && LIVE_STATUSES.includes(latest.status)) {
      res.status(409).json({ error: 'Tu hogar ya tiene una suscripción. Puedes cambiarla desde «Gestionar mi suscripción».', code: 'ALREADY_SUBSCRIBED' })
      return
    }
    const now = d.now()
    try {
      const priceId = await d.gateway.priceId(parsed.data.plan, parsed.data.period)
      const { url } = await d.gateway.createCheckout(
        buildCheckoutParams({
          ...parsed.data,
          priceId,
          email: payer.email,
          userId: req.userId!,
          householdId: payer.householdId,
          // The Stripe trial ends at max(end of the household's trial, today + 15 days) (PRO-136).
          firstCharge: firstChargeInstant({ userCreatedAt: payer.householdCreatedAt ?? payer.createdAt, now, trialDays: payer.trialDays }),
          founderPrice: founderPriceIfSubscribing(payer.householdCreatedAt ?? payer.createdAt, now, undefined, payer.trialDays),
          webUrl: d.webUrl,
          customerId: latest?.stripeCustomerId ?? null,
        }),
      )
      res.json({ url })
    } catch (err) {
      console.error('[billing] checkout failed', err)
      res.status(502).json({ error: STRIPE_DOWN })
    }
  })

  router.post('/billing/portal', d.auth, async (req: AuthRequest, res) => {
    if (!d.enabled()) {
      res.status(503).json({ error: DISABLED, code: 'BILLING_DISABLED' })
      return
    }
    const payer = await d.payer(req.userId!)
    if (!payer?.isOwner) {
      res.status(403).json({ error: NOT_OWNER, code: 'NOT_HOUSEHOLD_OWNER' })
      return
    }
    const latest = await d.repo.latestForHousehold(payer.householdId)
    if (!latest) {
      res.status(404).json({ error: 'Tu hogar no tiene ninguna suscripción.', code: 'NO_SUBSCRIPTION' })
      return
    }
    try {
      // `{ cancel: true }` (the link of the legal notice): straight to cancelling a live subscription.
      const cancel = req.body?.cancel === true && LIVE_STATUSES.includes(latest.status) && !latest.cancelAtPeriodEnd
      res.json(
        await d.gateway.createPortal(
          latest.stripeCustomerId,
          `${d.webUrl}/profile/suscripcion`,
          cancel ? { cancelSubscriptionId: latest.stripeSubscriptionId } : undefined,
        ),
      )
    } catch (err) {
      console.error('[billing] portal failed', err)
      res.status(502).json({ error: STRIPE_DOWN })
    }
  })

  return router
}

/** Mounted in index.ts BEFORE `express.json()`: Stripe signs the raw bytes. */
export function createBillingWebhookRouter(
  overrides: Partial<Pick<BillingDeps, 'repo' | 'gateway' | 'enabled'>> & { onPaymentFailed?: (f: PaymentFailure) => Promise<unknown> } = {},
): Router {
  // PRO-386: `invoice.payment_failed` → one notice per invoice (services/paymentFailures.ts).
  const d = { ...defaults(), onPaymentFailed: overrides.onPaymentFailed ?? createPaymentFailedNotifier(), ...overrides }
  const router = Router()
  router.post('/billing/webhook', express.raw({ type: '*/*', limit: '1mb' }), async (req, res) => {
    if (!d.enabled()) {
      res.sendStatus(503)
      return
    }
    const raw: Buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)
    let event
    try {
      event = d.gateway.parseWebhook(raw, req.get('stripe-signature'))
    } catch {
      res.sendStatus(400)
      return
    }
    try {
      const outcome = await handleBillingEvent(event, d)
      res.json({ received: true, outcome })
    } catch (err) {
      // 500 → Stripe retries the event later.
      console.error('[billing] webhook failed', event.type, err)
      res.sendStatus(500)
    }
  })
  return router
}

export const billingWebhookRouter = createBillingWebhookRouter()
export default createBillingRouter()
