/**
 * Subscriptions with Stripe Checkout + Managed Payments (specs/billing.md).
 *
 * Stripe (through Link) is the merchant of record: it charges VAT included,
 * issues the receipts and handles disputes and refunds. We keep one row per
 * Stripe subscription, written only by the webhook, and read it to answer
 * `GET /billing`. A plan belongs to a household; only its owner subscribes.
 *
 * During the beta (until LAUNCH_DATE) a subscription starts as a trial that
 * ends on launch day: the card is saved now and the first charge happens
 * then. The beta runs with Plus for everyone. From launch day a household
 * without a plan is paused when its 14-day trial ends (PRO-135,
 * `services/accountAccess.ts`). The only per-plan cap is Mimo's
 * (`planMimoCapEur`, services/householdMimoCap.ts; shown as credits).
 */
import Stripe from 'stripe'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import {
  LAUNCH_DATE,
  MIN_DAYS_CARD_TO_CHARGE,
  TRIAL_DAYS,
  accountAccess,
  euros,
  founderOfferStands,
  founderPriceIfSubscribing,
  hasPaidAccess,
  isGrantActive,
  isFoundingHousehold,
  paymentDueBy,
  planByKey,
  PLAN_KEYS,
  BILLING_PERIODS,
  stripeLookupKey,
  type BillingPeriod,
  type BillingState,
  type PlanKey,
  type SubscriptionStatus,
} from '@ona/shared'
import { env } from '../config/env.js'
import { db as defaultDb } from '../db/connection.js'
import { subscriptions } from '../db/schema.js'

/** Statuses that still give (or will give) the plan: no new checkout while one of these exists. */
export const LIVE_STATUSES: readonly SubscriptionStatus[] = ['trialing', 'active', 'past_due', 'unpaid', 'incomplete', 'paused']

/** Launch day at 00:00 in Madrid, as a Date. CET in December/January: UTC+1. */
export function launchInstant(launchDate: string = LAUNCH_DATE): Date {
  return new Date(`${launchDate}T00:00:00+01:00`)
}

const DAY_MS = 24 * 60 * 60 * 1000

/** YYYY-MM-DD of an instant, in Madrid. */
function madridDay(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}

/** Noon in Madrid of that calendar day (12:00 CET; 13:00 in summer time, still the same day). */
function noonOf(day: string): Date {
  return new Date(`${day}T12:00:00+01:00`)
}

/**
 * When a subscription started now is first charged (= end of its Stripe
 * trial), D-055/D-056/D-057:
 *   - everyone has `TRIAL_DAYS` with everything from sign-up, beta households
 *     from launch day: the trial ends at max(sign-up, launch) + 14 days;
 *   - and never less than `MIN_DAYS_CARD_TO_CHARGE` after leaving the card
 *     (the legal notice goes 15 days before the first charge).
 * Rounded to noon in Madrid on or after that moment, so Stripe's checkout,
 * portal and emails (which print UTC dates) all say the right day: at 00:00
 * Madrid the portal read «finaliza el 11 ene» (staging, 2026-10-15).
 * A beta household paying before 14 December: 29 December. With a creator's
 * link (PRO-353, `trialDays` = 28): 12 January 2027.
 */
export function firstChargeInstant(opts: { userCreatedAt: Date | null; now: Date; launchDate?: string; trialDays?: number }): Date {
  const launch = launchInstant(opts.launchDate)
  const start = Math.max(opts.userCreatedAt?.getTime() ?? opts.now.getTime(), launch.getTime())
  const earliest = Math.max(start + (opts.trialDays ?? TRIAL_DAYS) * DAY_MS, opts.now.getTime() + MIN_DAYS_CARD_TO_CHARGE * DAY_MS)
  const noon = noonOf(madridDay(new Date(earliest)))
  return noon.getTime() >= earliest ? noon : new Date(noon.getTime() + DAY_MS)
}

export function isBeta(now: Date, launchDate: string = LAUNCH_DATE): boolean {
  return now.getTime() < launchInstant(launchDate).getTime()
}

export interface SubscriptionRow {
  householdId: string
  userId: string | null
  stripeCustomerId: string
  stripeSubscriptionId: string
  plan: PlanKey
  period: BillingPeriod
  status: SubscriptionStatus
  currentPeriodEnd: Date | null
  trialEnd: Date | null
  cancelAtPeriodEnd: boolean
  canceledAt: Date | null
  /** Founder price (Stripe metadata `founder_price`, PRO-136). */
  founderPrice: boolean
  /** When the legal notice before the first charge went out. Ours only: the webhook never writes it. */
  chargeNoticeAt?: Date | null
  /** PRO-386: Stripe's `cancellation_details.reason` and the portal's category (`feedback`). Never the free comment (D-094). */
  cancelReason?: string | null
  cancelFeedback?: string | null
  /** PRO-386: since when it is `past_due`. Ours: the repo sets it on the first `past_due` and clears it on any other status. */
  pastDueSince?: Date | null
}

export interface CheckoutInput {
  plan: PlanKey
  period: BillingPeriod
  priceId: string
  email: string
  userId: string
  householdId: string
  /** `firstChargeInstant(…)` for this user: the Stripe trial ends then. */
  firstCharge: Date
  webUrl: string
  /** Reuse the household's Stripe customer when it had a subscription before. */
  customerId?: string | null
  /** Keeps the founder price (`founderPriceIfSubscribing`): marked in the Stripe metadata. */
  founderPrice?: boolean
}

/**
 * The Checkout Session for a new subscription. Always a Stripe trial until
 * `firstCharge` (card now, first charge then; see `firstChargeInstant`).
 * Parameters Managed Payments refuses (automatic_tax, tax id collection,
 * payment_method_types, custom_text…) are never sent: Stripe answers 400.
 */
export function buildCheckoutParams(i: CheckoutInput): Stripe.Checkout.SessionCreateParams {
  // PRO-136: the founder price lives in Stripe's metadata (the source of truth
  // the webhook rewrites our row from), on the session and on the subscription.
  const meta: Record<string, string> = {
    userId: i.userId,
    householdId: i.householdId,
    plan: i.plan,
    period: i.period,
    ...(i.founderPrice ? { founder_price: 'true' } : {}),
  }
  return {
    mode: 'subscription',
    managed_payments: { enabled: true },
    line_items: [{ price: i.priceId, quantity: 1 }],
    ...(i.customerId ? { customer: i.customerId } : { customer_email: i.email }),
    client_reference_id: i.userId,
    locale: 'es',
    metadata: meta,
    subscription_data: {
      metadata: meta,
      trial_end: Math.floor(i.firstCharge.getTime() / 1000),
    },
    success_url: `${i.webUrl}/profile/suscripcion?estado=ok`,
    cancel_url: `${i.webUrl}/profile/suscripcion?estado=cancelado`,
  }
}

const MONTHS_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

/** «15 de diciembre de 2026», in Madrid. */
export function formatDayEs(d: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
  const [y, m, day] = parts.split('-').map(Number)
  return `${day} de ${MONTHS_ES.at(m - 1)} de ${y}`
}

const toDate = (s: number | null | undefined): Date | null => (typeof s === 'number' ? new Date(s * 1000) : null)

function isPlan(v: unknown): v is PlanKey {
  return typeof v === 'string' && (PLAN_KEYS as readonly string[]).includes(v)
}
function isPeriod(v: unknown): v is BillingPeriod {
  return typeof v === 'string' && (BILLING_PERIODS as readonly string[]).includes(v)
}

/** `esencial_anual` → { plan, period }. */
export function parseLookupKey(key: string | null | undefined): { plan: PlanKey; period: BillingPeriod } | null {
  const [plan, period] = (key ?? '').split('_')
  return isPlan(plan) && isPeriod(period) ? { plan, period } : null
}

/**
 * A Stripe subscription → our row. Plan and period come from the price's
 * lookup key (the source of truth if the customer changes plan in the
 * portal), falling back to the metadata we set at checkout. Returns null when
 * the subscription isn't one of ours (no household in its metadata).
 */
export function rowFromStripeSubscription(sub: Stripe.Subscription): SubscriptionRow | null {
  const meta = sub.metadata ?? {}
  if (!meta.householdId) return null
  const item = sub.items?.data?.[0]
  const fromPrice = parseLookupKey(item?.price?.lookup_key)
  const plan = fromPrice?.plan ?? (isPlan(meta.plan) ? meta.plan : null)
  const period = fromPrice?.period ?? (isPeriod(meta.period) ? meta.period : null)
  if (!plan || !period) return null
  // Since API 2025-03-31 the billing period lives on the item.
  const periodEnd = (item as { current_period_end?: number } | undefined)?.current_period_end
    ?? (sub as unknown as { current_period_end?: number }).current_period_end
  return {
    householdId: meta.householdId,
    userId: meta.userId || null,
    stripeCustomerId: typeof sub.customer === 'string' ? sub.customer : sub.customer.id,
    stripeSubscriptionId: sub.id,
    plan,
    period,
    status: sub.status as SubscriptionStatus,
    currentPeriodEnd: toDate(periodEnd),
    trialEnd: toDate(sub.trial_end),
    cancelAtPeriodEnd: !!sub.cancel_at_period_end || !!sub.cancel_at,
    canceledAt: toDate(sub.canceled_at),
    founderPrice: meta.founder_price === 'true',
    // PRO-386: why it was cancelled. `comment` (free text) is left out on purpose (D-094).
    cancelReason: sub.cancellation_details?.reason ?? null,
    cancelFeedback: sub.cancellation_details?.feedback ?? null,
  }
}

/** Days before the first charge when the legal notice goes (D-056). */
export const CHARGE_NOTICE_DAYS = 15

/**
 * The legal notice is due from the Madrid day that is 15 days before the
 * first charge (the trial end), while the trial runs and it isn't cancelled.
 */
export function isChargeNoticeDue(row: Pick<SubscriptionRow, 'status' | 'trialEnd' | 'cancelAtPeriodEnd'>, now: Date): boolean {
  if (row.status !== 'trialing' || row.cancelAtPeriodEnd || !row.trialEnd) return false
  if (now.getTime() >= row.trialEnd.getTime()) return false
  return madridDay(now) >= madridDay(new Date(row.trialEnd.getTime() - CHARGE_NOTICE_DAYS * DAY_MS))
}

/** «4,99 €» for the plan and period. */
export function chargeAmount(plan: PlanKey, period: BillingPeriod): string {
  return euros(planByKey(plan).prices[period].cents)
}

/** What `GET /billing` answers, from the household's latest subscription. */
export function billingStateFor(
  row: SubscriptionRow | null,
  opts: {
    enabled: boolean
    canManage: boolean
    now: Date
    userCreatedAt?: Date | null
    householdCreatedAt?: Date | null
    trialDays?: number
    /** PRO-384: the household resolved a week in its trial (`householdWeekResolved`). */
    weekResolved?: boolean
    /** PRO-384: `households.founder_offer_at` (the offer already went out: it keeps standing). */
    founderOfferAt?: Date | null
    /** Plazas regaladas: the household's live seat (active or waiting to start). */
    grant?: { plan: PlanKey; startsAt: Date; endsAt: Date } | null
  },
): BillingState {
  const live = row && LIVE_STATUSES.includes(row.status) ? row : null
  // PRO-386: a payment that failed more than 7 days ago no longer gives the plan.
  const stripePaid = !!row && hasPaidAccess(row.status, row.pastDueSince, opts.now)
  // Plazas regaladas: an active seat is Esencial; a paid Stripe subscription wins over it.
  const grant = !stripePaid && opts.grant ? opts.grant : null
  const paid = stripePaid || (!!grant && isGrantActive(grant, opts.now))
  const householdCreatedAt = opts.householdCreatedAt ?? opts.userCreatedAt ?? null
  const trialDays = opts.trialDays
  const access = accountAccess({ householdCreatedAt, paid, now: opts.now, trialDays })
  const nextCharge = live && !live.cancelAtPeriodEnd ? (live.status === 'trialing' ? live.trialEnd : live.currentPeriodEnd) : null
  return {
    enabled: opts.enabled,
    beta: isBeta(opts.now),
    launchDate: LAUNCH_DATE,
    canManage: opts.canManage,
    firstChargeAt: firstChargeInstant({ userCreatedAt: householdCreatedAt, now: opts.now, trialDays }).toISOString(),
    access,
    founder: {
      household: householdCreatedAt != null && isFoundingHousehold(householdCreatedAt),
      priceIfSubscribing: founderPriceIfSubscribing(householdCreatedAt, opts.now, undefined, trialDays),
      offer: !live && !grant && (founderOfferStands(access, !!opts.weekResolved) || (access.state === 'trial' && opts.founderOfferAt != null)),
    },
    subscription: live
      ? {
          plan: live.plan,
          period: live.period,
          status: live.status,
          nextChargeAt: nextCharge ? nextCharge.toISOString() : null,
          cancelAtPeriodEnd: live.cancelAtPeriodEnd,
          endsAt: live.cancelAtPeriodEnd
            ? (live.status === 'trialing' ? live.trialEnd : live.currentPeriodEnd)?.toISOString() ?? null
            : null,
          founderPrice: live.founderPrice,
          upcomingCharge:
            isChargeNoticeDue(live, opts.now) && live.trialEnd
              ? { at: live.trialEnd.toISOString(), amount: chargeAmount(live.plan, live.period) }
              : null,
          paymentDueBy: paymentDueBy(live.status, live.pastDueSince)?.toISOString() ?? null,
        }
      : null,
    grant: grant ? { plan: grant.plan, startsAt: grant.startsAt.toISOString(), endsAt: grant.endsAt.toISOString() } : null,
  }
}

// ─── Persistence ─────────────────────────────────────────────

export interface SubscriptionRepo {
  /** The household's most recent subscription, live or not. */
  latestForHousehold(householdId: string): Promise<SubscriptionRow | null>
  upsert(row: SubscriptionRow): Promise<void>
  /** Live subscriptions this user pays (to cancel them when the account is deleted). */
  livePaidBy(userId: string): Promise<SubscriptionRow[]>
}

export function createDbSubscriptionRepo(db: typeof defaultDb = defaultDb): SubscriptionRepo {
  const toRow = (r: typeof subscriptions.$inferSelect): SubscriptionRow => ({
    householdId: r.householdId,
    userId: r.userId,
    stripeCustomerId: r.stripeCustomerId,
    stripeSubscriptionId: r.stripeSubscriptionId,
    plan: r.plan as PlanKey,
    period: r.period as BillingPeriod,
    status: r.status as SubscriptionStatus,
    currentPeriodEnd: r.currentPeriodEnd,
    trialEnd: r.trialEnd,
    cancelAtPeriodEnd: r.cancelAtPeriodEnd,
    canceledAt: r.canceledAt,
    founderPrice: r.founderPrice,
    chargeNoticeAt: r.chargeNoticeAt,
    cancelReason: r.cancelReason,
    cancelFeedback: r.cancelFeedback,
    pastDueSince: r.pastDueSince,
  })
  return {
    async latestForHousehold(householdId) {
      const [r] = await db
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.householdId, householdId))
        .orderBy(desc(subscriptions.updatedAt))
        .limit(1)
      return r ? toRow(r) : null
    },
    async upsert(row) {
      const now = new Date()
      await db
        .insert(subscriptions)
        .values({
          ...row,
          chargeNoticeAt: row.chargeNoticeAt ?? null,
          cancelReason: row.cancelReason ?? null,
          cancelFeedback: row.cancelFeedback ?? null,
          pastDueSince: row.status === 'past_due' ? (row.pastDueSince ?? now) : null,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: subscriptions.stripeSubscriptionId,
          set: {
            plan: row.plan,
            period: row.period,
            status: row.status,
            currentPeriodEnd: row.currentPeriodEnd,
            trialEnd: row.trialEnd,
            cancelAtPeriodEnd: row.cancelAtPeriodEnd,
            canceledAt: row.canceledAt,
            stripeCustomerId: row.stripeCustomerId,
            founderPrice: row.founderPrice,
            cancelReason: row.cancelReason ?? null,
            cancelFeedback: row.cancelFeedback ?? null,
            // PRO-386: the first `past_due` starts the 7 days, a later one keeps them, any other status clears them.
            pastDueSince:
              row.status === 'past_due'
                ? sql`COALESCE(${subscriptions.pastDueSince}, ${(row.pastDueSince ?? now).toISOString()}::timestamptz)`
                : null,
            updatedAt: now,
          },
        })
    },
    async livePaidBy(userId) {
      const rows = await db
        .select()
        .from(subscriptions)
        .where(and(eq(subscriptions.userId, userId), inArray(subscriptions.status, [...LIVE_STATUSES])))
      return rows.map(toRow)
    },
  }
}

// ─── Stripe ──────────────────────────────────────────────────

/** The few Stripe calls we make, behind an interface so routes are testable without Stripe. */
export interface BillingGateway {
  priceId(plan: PlanKey, period: BillingPeriod): Promise<string>
  createCheckout(params: Stripe.Checkout.SessionCreateParams): Promise<{ url: string }>
  /** `cancelSubscriptionId`: open straight on the cancel flow of that subscription (PRO-136). */
  createPortal(customerId: string, returnUrl: string, opts?: { cancelSubscriptionId?: string }): Promise<{ url: string }>
  /** Verifies the signature; throws when it doesn't match. */
  parseWebhook(raw: Buffer, signature: string | undefined): Stripe.Event
  retrieveSubscription(id: string): Promise<Stripe.Subscription>
  cancelNow(subscriptionId: string): Promise<void>
}

export function isBillingConfigured(): boolean {
  return !!env.STRIPE_SECRET_KEY && !!env.STRIPE_WEBHOOK_SECRET
}

let client: Stripe | null = null
function stripe(): Stripe {
  if (!client) client = new Stripe(env.STRIPE_SECRET_KEY)
  return client
}

const priceCache = new Map<string, string>()

export function createStripeGateway(): BillingGateway {
  return {
    async priceId(plan, period) {
      const key = stripeLookupKey(plan, period)
      const cached = priceCache.get(key)
      if (cached) return cached
      const { data } = await stripe().prices.list({ lookup_keys: [key], active: true, limit: 1 })
      if (!data[0]) throw new Error(`No Stripe price with lookup key ${key}: run scripts/stripeSetup.ts`)
      priceCache.set(key, data[0].id)
      return data[0].id
    },
    async createCheckout(params) {
      const s = await stripe().checkout.sessions.create(params)
      if (!s.url) throw new Error('Stripe returned a Checkout Session without url')
      return { url: s.url }
    },
    async createPortal(customerId, returnUrl, opts) {
      const base = { customer: customerId, return_url: returnUrl, locale: 'es' as const }
      if (opts?.cancelSubscriptionId) {
        // The direct «cancelar» link of the legal notice. If Stripe refuses the
        // flow (e.g. with Managed Payments), the normal portal still lets them cancel.
        try {
          const s = await stripe().billingPortal.sessions.create({
            ...base,
            flow_data: { type: 'subscription_cancel', subscription_cancel: { subscription: opts.cancelSubscriptionId } },
          })
          return { url: s.url }
        } catch (err) {
          console.warn('[billing] cancel flow refused, opening the portal:', (err as Error)?.message ?? err)
        }
      }
      const s = await stripe().billingPortal.sessions.create(base)
      return { url: s.url }
    },
    parseWebhook(raw, signature) {
      return stripe().webhooks.constructEvent(raw, signature ?? '', env.STRIPE_WEBHOOK_SECRET)
    },
    retrieveSubscription(id) {
      return stripe().subscriptions.retrieve(id)
    },
    async cancelNow(subscriptionId) {
      await stripe().subscriptions.cancel(subscriptionId)
    },
  }
}

/** PRO-386: an invoice of one of our subscriptions whose payment failed, with the subscription as Stripe has it now. */
export interface PaymentFailure {
  invoiceId: string
  row: SubscriptionRow
}

/** The subscription an invoice belongs to (API 2025-03-31+: `parent.subscription_details`; before, `subscription`). */
export function invoiceSubscriptionId(invoice: Stripe.Invoice): string | null {
  const sub = invoice.parent?.subscription_details?.subscription ?? (invoice as unknown as { subscription?: string | Stripe.Subscription | null }).subscription
  if (!sub) return null
  return typeof sub === 'string' ? sub : sub.id
}

/**
 * Webhook → our table. Events can arrive late or out of order, so we never
 * trust the payload's copy: we take the subscription id and read the current
 * subscription from Stripe. Anything else is acknowledged and ignored.
 * `invoice.payment_failed` (PRO-386) also saves the subscription (now
 * `past_due`) and then hands the failure to `onPaymentFailed` (the notice,
 * once per invoice: `services/paymentFailures.ts`).
 */
export async function handleBillingEvent(
  event: Stripe.Event,
  deps: { repo: SubscriptionRepo; gateway: BillingGateway; onPaymentFailed?: (f: PaymentFailure) => Promise<unknown> },
): Promise<'saved' | 'ignored'> {
  let id: string | null = null
  let failedInvoice: string | null = null
  switch (event.type) {
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
    case 'customer.subscription.paused':
    case 'customer.subscription.resumed':
      id = (event.data.object as Stripe.Subscription).id
      break
    case 'checkout.session.completed': {
      const session = event.data.object as Stripe.Checkout.Session
      const sub = session.subscription
      if (session.mode === 'subscription' && sub) id = typeof sub === 'string' ? sub : sub.id
      break
    }
    case 'invoice.payment_failed': {
      const invoice = event.data.object as Stripe.Invoice
      id = invoiceSubscriptionId(invoice)
      failedInvoice = invoice.id ?? null
      break
    }
    default:
      return 'ignored'
  }
  if (!id) return 'ignored'
  const row = rowFromStripeSubscription(await deps.gateway.retrieveSubscription(id))
  if (!row) return 'ignored'
  await deps.repo.upsert(row)
  if (failedInvoice && deps.onPaymentFailed) await deps.onPaymentFailed({ invoiceId: failedInvoice, row })
  return 'saved'
}

/**
 * «Borrar mi cuenta»: the payer's live subscriptions are cancelled at once,
 * before the account goes, so nobody keeps being charged for a household
 * they left (privacy.md). Throws if Stripe can't be reached: the deletion
 * then stops and the user is asked to retry.
 */
export async function cancelSubscriptionsPaidBy(
  userId: string,
  deps: { repo?: SubscriptionRepo; gateway?: BillingGateway; enabled?: () => boolean } = {},
): Promise<number> {
  const repo = deps.repo ?? createDbSubscriptionRepo()
  const live = await repo.livePaidBy(userId)
  if (live.length === 0) return 0
  if (!(deps.enabled ?? isBillingConfigured)()) throw new Error('Billing not configured, cannot cancel subscriptions')
  const gateway = deps.gateway ?? createStripeGateway()
  for (const s of live) {
    await gateway.cancelNow(s.stripeSubscriptionId)
    await repo.upsert({ ...s, status: 'canceled', canceledAt: new Date(), cancelAtPeriodEnd: false })
  }
  return live.length
}
