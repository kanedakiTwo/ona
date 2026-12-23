/**
 * Mimoia's plans (specs/billing.md). One source of truth for the pricing
 * page (`/precios`), the subscription page (`/suscripcion`), the founder
 * reservation on the waitlist and the Stripe checkout on the API.
 *
 * Decisions (ona-hq decision_log): D-021 set the prices; on 2026-10-15
 * Miguel made **Esencial the featured plan**, gave both plans a monthly /
 * yearly choice (Esencial anual 49,99 €), and set the closed beta to run
 * with everything (Plus) until launch day. D-169 (2026-11-04): Plus at
 * 9,99 €/mes and 99,99 €/año. Prices include VAT and are per
 * household. No struck-through prices, no fake quotas (constitution §8.3).
 * D-158 (2026-11-03, changes D-021's «no freemium»): a third plan, **Gratis**
 * «lo haces tú», with no price and no Stripe: what a household has when its
 * trial ends without a plan, or when its cancelled plan runs out (PRO-385).
 */
import { z } from 'zod'
import { BRAND_NAME } from '../constants/brand.js'

/** The paid plans (Stripe, checkout). */
export const PLAN_KEYS = ['esencial', 'plus'] as const
export type PlanKey = (typeof PLAN_KEYS)[number]

/** The free plan (D-158): no price, no Stripe. */
export const FREE_PLAN_KEY = 'gratis' as const
/** Any plan a household can be on: `gratis` or a paid one. */
export type PlanTier = typeof FREE_PLAN_KEY | PlanKey

export const BILLING_PERIODS = ['mensual', 'anual'] as const
export type BillingPeriod = (typeof BILLING_PERIODS)[number]

/**
 * Launch day (D-057, 2026-10-15; was 2027-01-12): the beta ends and paying
 * starts. Europe/Madrid. Everyone gets `TRIAL_DAYS` with everything from
 * sign-up, and beta households from launch day (D-055), so a beta household
 * is first charged on `BETA_FIRST_CHARGE_DATE`. And never earlier than
 * `MIN_DAYS_CARD_TO_CHARGE` after leaving the card (D-056: room for the
 * legal notice 15 days before the first charge).
 */
export const LAUNCH_DATE = '2026-12-15'
export const LAUNCH_DATE_LABEL = '15 de diciembre'
export const TRIAL_DAYS = 14
export const BETA_FIRST_CHARGE_DATE = '2026-12-29'
export const BETA_FIRST_CHARGE_LABEL = '29 de diciembre'
export const MIN_DAYS_CARD_TO_CHARGE = 15

/**
 * A creator's link (PRO-353, D-130): the household created by someone who
 * came with any creator's ref, `cr-<alias>` (on their account or on their waitlist row) has
 * 4 weeks free in all, instead of the 14-day trial. Beta households too,
 * counted from launch day: first charge on 12 January 2027.
 */
export const CREATOR_TRIAL_DAYS = 28
export const CREATOR_BETA_FIRST_CHARGE_DATE = '2027-01-12'
export const CREATOR_BETA_FIRST_CHARGE_LABEL = '12 de enero'
const CREATOR_REF_RE = /^cr-[a-z0-9_-]{1,29}$/

/** `cr-<alias>`, as `normalizeSource` keeps it. `cr`, `cr-` or `crema` aren't. */
export function isCreatorRef(ref: unknown): boolean {
  return typeof ref === 'string' && CREATOR_REF_RE.test(ref.trim().toLowerCase())
}

/** The household's trial length from the refs its creator came with (account and waitlist). */
export function trialDaysFor(refs: readonly (string | null | undefined)[] | null | undefined): number {
  return refs?.some(isCreatorRef) ? CREATOR_TRIAL_DAYS : TRIAL_DAYS
}

/**
 * Mimo's credits (Miguel, 2026-12-11). Each person's monthly Mimo cap is in
 * euros of real cost inside (the API meters every reply's tokens in
 * micro-euros, services/advisorBudget.ts), but nobody ever sees euros: they
 * see credits, spent in proportion to what each reply cost to think. This one
 * constant sets the scale.
 */
export const MIMO_CREDITS_PER_EUR = 1000
/** Each plan's monthly Mimo cap in euros (the API's defaults: `ADVISOR_MONTHLY_BUDGET_EUR`, `ADVISOR_MONTHLY_BUDGET_PLUS_EUR`). */
export const MIMO_PLAN_CAP_EUR: Record<PlanKey, number> = { esencial: 6, plus: 15 }

/** Euros of cap → whole credits (rounded). */
export function mimoCreditsFromEur(eur: number): number {
  return Math.max(0, Math.round(eur * MIMO_CREDITS_PER_EUR))
}

/** Micro-euros spent → whole credits, rounded down (it never reads full before it is). */
export function mimoCreditsFromMicros(micros: number): number {
  return Math.max(0, Math.floor((micros * MIMO_CREDITS_PER_EUR) / 1_000_000))
}

/** Each plan's credits a month: 6.000 and 15.000. */
export const MIMO_PLAN_CREDITS: Record<PlanKey, number> = {
  esencial: mimoCreditsFromEur(MIMO_PLAN_CAP_EUR.esencial),
  plus: mimoCreditsFromEur(MIMO_PLAN_CAP_EUR.plus),
}

/**
 * Mimo's cap while the account hasn't confirmed its email (specs/auth.md →
 * «Correo comprobado»): 1 euro, 1.000 credits, a sixth of Esencial's. Enough
 * for the first days; confirming (the welcome email's button, or connecting
 * WhatsApp) gives the plan's. It keeps an account made with a made-up email
 * from spending a whole month of Mimo.
 */
export const MIMO_UNCONFIRMED_CAP_EUR = 1
export const MIMO_UNCONFIRMED_CREDITS = mimoCreditsFromEur(MIMO_UNCONFIRMED_CAP_EUR)

/** «6.000», «15.000»: always grouped with a dot (`toLocaleString('es-ES')` leaves four figures ungrouped). */
export function formatMimoCredits(credits: number): string {
  return String(Math.round(credits)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

const ESENCIAL_CREDITS = formatMimoCredits(MIMO_PLAN_CREDITS.esencial)
const PLUS_CREDITS = formatMimoCredits(MIMO_PLAN_CREDITS.plus)

export interface PlanPrice {
  /** Amount charged, VAT included, in euro cents. */
  cents: number
  /** «4,99 €/mes», «49,99 €/año». */
  label: string
  /** Yearly only: what it comes to per month («4,17 €/mes»). */
  perMonth?: string
}

interface PlanBase {
  name: string
  /** The plan we recommend and show first. */
  featured: boolean
  /** One line under the name. */
  tagline: string
  /** The 3–5 lines on the plan card. */
  highlights: string[]
}

export interface PaidPlan extends PlanBase {
  key: PlanKey
  prices: Record<BillingPeriod, PlanPrice>
}

export interface FreePlan extends PlanBase {
  key: typeof FREE_PLAN_KEY
  prices: null
  /** What it leaves out, in one line under the highlights. */
  leavesOut: string
}

export type Plan = PaidPlan | FreePlan

/** Gratis «lo haces tú» (D-158, PRO-385): the week and the list on the web; no Mimo, autopilot, alerts or shop orders. */
export const FREE_PLAN: FreePlan = {
  key: FREE_PLAN_KEY,
  name: 'Gratis',
  featured: false,
  tagline: 'Lo haces tú: tu menú de la semana y la lista, en la web.',
  prices: null,
  highlights: [
    'Menú de la semana: lo generas y lo cambias en la web',
    'Lista de la compra, y mandarla a quien compra',
    'Tus recetas, el catálogo y el modo cocina',
  ],
  leavesOut: 'Sin Mimo (chat y voz), sin piloto automático, sin avisos, sin importar recetas ni pedidos a tiendas.',
}

/** The plans you pay for, Esencial first (checkout, Stripe, the founder reservation). */
export const PAID_PLANS: readonly PaidPlan[] = [
  {
    key: 'esencial',
    name: 'Esencial',
    featured: true,
    tagline: 'Todo lo que necesita tu hogar para comer bien cada semana.',
    prices: {
      mensual: { cents: 499, label: '4,99 €/mes' },
      anual: { cents: 4999, label: '49,99 €/año', perMonth: '4,17 €/mes' },
    },
    // Reenfoque (2026-12-11): first, what whoever stays on Gratis loses — the autopilot.
    highlights: [
      'La semana, hecha sola cada jueves',
      'Menú de la semana, lista de la compra y pedidos a tus tiendas',
      `Mimo por chat y por voz, en la app y por WhatsApp: ${ESENCIAL_CREDITS} créditos al mes`,
      'Mimo te escribe por WhatsApp: el menú de hoy, qué descongelar',
      'Importar recetas de fotos, webs y vídeos',
    ],
  },
  {
    key: 'plus',
    name: 'Plus',
    featured: false,
    tagline: 'Para la casa que habla con Mimo a diario.',
    prices: {
      mensual: { cents: 999, label: '9,99 €/mes' },
      anual: { cents: 9999, label: '99,99 €/año', perMonth: '8,33 €/mes' },
    },
    highlights: [
      'Todo lo de Esencial',
      `${PLUS_CREDITS} créditos de Mimo al mes: dos veces y media más`,
    ],
  },
]

/** The three plans as `/precios` shows them: Gratis, Esencial (recommended), Plus. */
export const PLANS: readonly Plan[] = [FREE_PLAN, ...PAID_PLANS]

export const PLAN_HOUSEHOLD = 'para todo tu hogar'
/** Shared fine print about Mimo's credits and the other monthly limits (Miguel, 2026-12-11: never euros). */
export const PLAN_CAPS_NOTE =
  'Hablar con Mimo gasta créditos según lo que cuesta pensar cada respuesta; no los gastan los botones de sus avisos, «¿qué hay hoy?» ni el menú y la lista de la app. Se renuevan el día 1. Importar recetas y la voz tienen además un límite de uso al mes.'

export type FeatureValue = boolean | string

export interface PlanFeature {
  label: string
  /** Optional one-line explanation under the label. */
  detail?: string
  gratis: FeatureValue
  esencial: FeatureValue
  plus: FeatureValue
}

export interface PlanFeatureGroup {
  title: string
  features: PlanFeature[]
}

/** The comparison table on `/precios`: everything each plan includes. */
export const PLAN_FEATURE_GROUPS: readonly PlanFeatureGroup[] = [
  {
    title: 'Planificar',
    features: [
      { label: 'Menú semanal a tu medida', detail: 'Según cuántos sois, vuestros gustos, alergias y el tiempo que tenéis.', gratis: 'En la web', esencial: true, plus: true },
      { label: 'Cambiar, fijar y mover platos', gratis: true, esencial: true, plus: true },
      { label: 'Catálogo de recetas de Mimoia', gratis: true, esencial: true, plus: true },
      { label: 'Tus recetas y tus libros de recetas', gratis: true, esencial: true, plus: true },
      { label: 'Importar recetas', detail: 'De una foto, una web, YouTube, Instagram o TikTok.', gratis: false, esencial: true, plus: true },
    ],
  },
  {
    title: 'Comprar',
    features: [
      { label: 'Lista de la compra automática', detail: 'Sale del menú, ordenada y descontando lo que ya tienes.', gratis: true, esencial: true, plus: true },
      { label: 'Mandar la lista', detail: 'A quien hace la compra, por WhatsApp o como prefieras.', gratis: true, esencial: true, plus: true },
      { label: 'Despensa', gratis: true, esencial: true, plus: true },
      { label: 'Pedidos a tus tiendas de barrio', detail: 'Mimo escribe el pedido para tu frutería, carnicería o súper.', gratis: false, esencial: true, plus: true },
    ],
  },
  {
    title: 'Cocinar',
    features: [
      { label: 'Modo cocina paso a paso', gratis: true, esencial: true, plus: true },
      { label: 'Recordatorios en el móvil', detail: 'Notificaciones de la app: qué toca hoy y qué sacar del congelador.', gratis: false, esencial: true, plus: true },
    ],
  },
  {
    title: 'Mimo, tu asistente',
    features: [
      {
        label: 'Créditos de Mimo al mes',
        detail: 'Cada persona de la casa tiene los suyos. Cada respuesta gasta según lo que cuesta pensarla: una corta, pocos; una larga, más.',
        gratis: false,
        esencial: ESENCIAL_CREDITS,
        plus: PLUS_CREDITS,
      },
      { label: 'Chat con Mimo en la app', gratis: false, esencial: true, plus: true },
      { label: 'Chat con Mimo por WhatsApp', gratis: false, esencial: true, plus: true },
      { label: 'Hablar con Mimo por voz', detail: 'Le hablas y te contesta en voz alta.', gratis: false, esencial: true, plus: true },
      { label: 'Mimo te escribe por WhatsApp', detail: 'El menú de hoy, qué descongelar, la lista antes de comprar.', gratis: false, esencial: true, plus: true },
    ],
  },
  {
    title: 'Tu hogar',
    features: [
      { label: 'Para todo el hogar', detail: 'Cada uno con su cuenta, hasta 6 personas; si es de pago, un solo pago.', gratis: true, esencial: true, plus: true },
    ],
  },
]

export function planByKey(key: PlanKey): PaidPlan {
  return PAID_PLANS.find((p) => p.key === key)!
}

/** «Esencial · 4,99 €/mes». */
export function planLabel(key: PlanKey, period: BillingPeriod): string {
  const p = planByKey(key)
  return `${p.name} · ${p.prices[period].label}`
}

/** Stripe price lookup key for a plan and period: `esencial_mensual`. Created by `scripts/stripeSetup.ts`. */
export function stripeLookupKey(key: PlanKey, period: BillingPeriod): string {
  return `${key}_${period}`
}

export const checkoutRequestSchema = z.object({
  plan: z.enum(PLAN_KEYS),
  period: z.enum(BILLING_PERIODS),
})
export type CheckoutRequest = z.infer<typeof checkoutRequestSchema>

/** Stripe subscription statuses we store as they come. */
export type SubscriptionStatus =
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'unpaid'
  | 'canceled'
  | 'incomplete'
  | 'incomplete_expired'
  | 'paused'

/**
 * The 14-day trial and the Gratis plan (PRO-135, D-056/D-057; PRO-385,
 * D-158). Only from launch day: before it, everybody is in the beta (`beta`).
 * From launch day a household has `TRIAL_DAYS` with everything from when it
 * was created (beta households: from launch day); after that, without a
 * plan, it is on **Gratis** (`gratis`; until D-158 the account was paused):
 * it generates and changes its week and its list on the web, but has no
 * Mimo, no autopilot, no alerts and no shop orders. Nothing is ever deleted.
 */
export type AccessState = 'beta' | 'trial' | 'gratis' | 'subscribed'

/**
 * What Gratis leaves out (D-158, PRO-385): Mimo (chat, voice, the advisor,
 * WhatsApp), the autopilot, the alerts, shop orders and recipe imports (AI,
 * like Mimo). The week, the list and sending it stay, and so does the Friday
 * newsletter (it's opt-in).
 */
export const GRATIS_EXCLUDED = ['mimo', 'autopilot', 'alerts', 'shop_orders', 'recipe_imports'] as const
export type PlanFeatureKey = (typeof GRATIS_EXCLUDED)[number] | 'menu' | 'shopping' | 'newsletter'

/** Can a household in this access state use this? Beta, trial and a paid plan: everything. */
export function planAllows(state: AccessState, what: PlanFeatureKey): boolean {
  return state !== 'gratis' || !(GRATIS_EXCLUDED as readonly string[]).includes(what)
}

export interface AccountAccess {
  state: AccessState
  /** Length of the household's trial: `TRIAL_DAYS`, or `CREATOR_TRIAL_DAYS` with a creator's link (PRO-353). */
  trialDays: number
  /** When the household's trial ends (ISO): midnight in Madrid after its last day, whatever the state. */
  trialEndsAt: string
  /** Last day of the trial, `YYYY-MM-DD` in Madrid (included). */
  trialLastDay: string
  /**
   * While `trial`: whole days left after today (Madrid calendar), 0 on the
   * last day. Day 12 of 14 → 2. Otherwise null.
   */
  daysLeft: number | null
  /** While `trial`: days since its first day (Madrid calendar), 0 on the first day. Otherwise null. */
  trialDay: number | null
}

/**
 * The founder-price offer (PRO-136) fires when the household resolves its
 * first week, or on this day of the trial, whichever comes first (PRO-384,
 * D-158; it replaced D-056's fixed day 7).
 */
export const FOUNDER_OFFER_FALLBACK_DAY = 10

/** «Te quedan 2 días»: the in-app notice and the email go from this many days before the last day (day 12). */
export const TRIAL_ENDING_NOTICE_DAYS = 2

/** Stripe statuses that give the plan (and so keep the household off Gratis). */
export const PAID_ACCESS_STATUSES: readonly SubscriptionStatus[] = ['trialing', 'active', 'past_due']

/** PRO-386 (D-158): days a failed payment (`past_due`) keeps the plan; then the household loses it until it pays. */
export const PAST_DUE_GRACE_DAYS = 7

/** When a `past_due` subscription stops giving the plan: `pastDueSince` + 7 days. Null when it isn't `past_due`. */
export function paymentDueBy(status: SubscriptionStatus | null, pastDueSince: Date | string | null | undefined): Date | null {
  if (status !== 'past_due' || pastDueSince == null) return null
  const since = typeof pastDueSince === 'string' ? Date.parse(pastDueSince) : pastDueSince.getTime()
  return Number.isFinite(since) ? new Date(since + PAST_DUE_GRACE_DAYS * 24 * 60 * 60 * 1000) : null
}

/**
 * The subscription gives the plan: `PAID_ACCESS_STATUSES`, except a payment
 * that has failed for more than 7 days (PRO-386). Without `pastDueSince`
 * (rows from before it existed) a `past_due` still counts.
 */
export function hasPaidAccess(status: SubscriptionStatus | null | undefined, pastDueSince: Date | string | null | undefined, now: Date): boolean {
  if (!status || !PAID_ACCESS_STATUSES.includes(status)) return false
  const dueBy = paymentDueBy(status, pastDueSince)
  return !dueBy || now.getTime() < dueBy.getTime()
}

const ACCESS_DAY_MS = 24 * 60 * 60 * 1000

function launchStart(launchDate: string): number {
  return Date.parse(`${launchDate}T00:00:00+01:00`)
}

/** `YYYY-MM-DD` of an instant in Madrid. */
function madridIsoDate(t: number): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t))
}

/** 00:00 in Madrid of a `YYYY-MM-DD` (CET or CEST). */
function madridMidnight(day: string): number {
  const cet = Date.parse(`${day}T00:00:00+01:00`)
  // In summer time that instant is 01:00 in Madrid: midnight is an hour earlier.
  return madridIsoDate(cet - 60 * 60 * 1000) === day ? cet - 60 * 60 * 1000 : cet
}

function nextDay(day: string): string {
  const d = new Date(`${day}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / ACCESS_DAY_MS)
}

/**
 * The household's trial: from max(created, launch day), 14 days (28 with a
 * creator's link), to the end of that day in Madrid. A beta household:
 * 15 → 28 December, both included (with a creator's link, → 11 January).
 */
export function trialEndsAt(
  householdCreatedAt: Date | string | null,
  launchDate: string = LAUNCH_DATE,
  trialDays: number = TRIAL_DAYS,
): { endsAt: Date; lastDay: string; firstDay: string } {
  const created = householdCreatedAt == null ? NaN : typeof householdCreatedAt === 'string' ? Date.parse(householdCreatedAt) : householdCreatedAt.getTime()
  const start = Math.max(Number.isFinite(created) ? created : 0, launchStart(launchDate))
  // The last instant of the trial, then the end of that Madrid day.
  const lastDay = madridIsoDate(start + trialDays * ACCESS_DAY_MS - 1)
  return { endsAt: new Date(madridMidnight(nextDay(lastDay))), lastDay, firstDay: madridIsoDate(start) }
}

export function accountAccess(i: {
  householdCreatedAt: Date | string | null
  /** The household has a subscription in `PAID_ACCESS_STATUSES`. */
  paid: boolean
  now: Date
  launchDate?: string
  /** `trialDaysFor(…)` of the household; `TRIAL_DAYS` when left out. */
  trialDays?: number
}): AccountAccess {
  const launchDate = i.launchDate ?? LAUNCH_DATE
  const trialDays = i.trialDays ?? TRIAL_DAYS
  const { endsAt, lastDay, firstDay } = trialEndsAt(i.householdCreatedAt, launchDate, trialDays)
  const base = { trialDays, trialEndsAt: endsAt.toISOString(), trialLastDay: lastDay, daysLeft: null, trialDay: null }
  const now = i.now.getTime()
  if (now < launchStart(launchDate)) return { state: 'beta', ...base }
  if (i.paid) return { state: 'subscribed', ...base }
  if (now < endsAt.getTime()) {
    const today = madridIsoDate(now)
    return { state: 'trial', ...base, daysLeft: daysBetween(today, lastDay), trialDay: daysBetween(firstDay, today) }
  }
  return { state: 'gratis', ...base }
}

/** «el 28 de diciembre» → the last day of the trial, for copy. */
export function trialLastDayLabel(access: Pick<AccountAccess, 'trialLastDay'>): string {
  return new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${access.trialLastDay}T12:00:00Z`))
}

/** «Te quedan 2 días» / «Te queda 1 día» / «Hoy es tu último día». */
export function trialDaysLeftLabel(daysLeft: number): string {
  if (daysLeft <= 0) return 'Hoy es el último día de tu prueba'
  return daysLeft === 1 ? 'Te queda 1 día de prueba' : `Te quedan ${daysLeft} días de prueba`
}

/** Ajustes → Suscripción during the trial (Miguel, 2026-12-16: «Sin plan» read as having nothing): «Prueba gratis · te quedan 12 días». */
export function trialHubLabel(daysLeft: number): string {
  if (daysLeft <= 0) return 'Prueba gratis · último día'
  return daysLeft === 1 ? 'Prueba gratis · te queda 1 día' : `Prueba gratis · te quedan ${daysLeft} días`
}

/**
 * What Gratis hears when it tries Mimo (API 402 `PLAN_GRATIS`, Mimo's panel
 * on the web, Mimo on WhatsApp once a day). Legal reviews it.
 */
export const PLAN_GRATIS_MESSAGE = 'En el plan Gratis, Mimo descansa. Con Esencial vuelve a haceros la semana él solo.'
/** Recipe imports on Gratis (402 `PLAN_GRATIS`). */
export const PLAN_GRATIS_IMPORTS_MESSAGE =
  'Importar recetas de fotos, webs y vídeos no entra en el plan Gratis. Con Esencial, Mimo te las pasa a tu recetario.'
/** Shop orders on Gratis (402 `PLAN_GRATIS`). */
export const PLAN_GRATIS_ORDERS_MESSAGE =
  'Los pedidos a tiendas no entran en el plan Gratis. Con Esencial, Mimo os escribe el pedido para cada tienda.'

/** The caller's own Mimo credits this month (each person has theirs), from their real cap. */
export interface MimoCredits {
  used: number
  total: number
  /** The month's cap is spent (the server's rule, not `used >= total`). */
  spent: boolean
}

/** What `GET /billing` answers (specs/billing.md). */
export interface BillingState {
  /** The caller's Mimo credits this month; null on Gratis (no Mimo) or when they can't be read. */
  mimoCredits?: MimoCredits | null
  /** Payments are switched on (the API has Stripe keys). */
  enabled: boolean
  /** Until launch day the whole beta runs with Plus, free. */
  beta: boolean
  launchDate: string
  /** Only the household owner can subscribe or manage the subscription. */
  canManage: boolean
  /** If the owner subscribed now, the first charge would be on this day (ISO). */
  firstChargeAt: string
  /** Trial / Gratis / subscribed, from launch day (PRO-135, PRO-385). */
  access: AccountAccess
  /** Founder price (PRO-136, D-056/D-066). */
  founder: {
    /** «Hogar fundador» (a beta household): the founder price for good, whenever it subscribes. */
    household: boolean
    /** Subscribing now keeps the founder price (a founding household, or still in its trial). */
    priceIfSubscribing: boolean
    /** The offer stands: in trial, no plan, once the week is resolved or from day 10 (PRO-384), or already sent. */
    offer: boolean
  }
  subscription: {
    plan: PlanKey
    period: BillingPeriod
    status: SubscriptionStatus
    /** ISO date of the next (or first) charge, when there is one. */
    nextChargeAt: string | null
    /** Cancelled: it stays until this date and then ends. */
    cancelAtPeriodEnd: boolean
    endsAt: string | null
    /** Founder price: it doesn't go up while the subscription lasts (PRO-136). */
    founderPrice?: boolean
    /** First charge within 15 days (the legal notice, PRO-136): when and how much. */
    upcomingCharge?: { at: string; amount: string } | null
    /**
     * PRO-386: a payment failed (`past_due`): when the plan stops counting if
     * it still isn't paid (`past_due_since` + `PAST_DUE_GRACE_DAYS`), ISO.
     * Null otherwise.
     */
    paymentDueBy?: string | null
  } | null
  /**
   * «Plazas regaladas» (11-dic): Esencial given by Mimoia, without Stripe,
   * active or waiting to start (not revoked, not over). Null when there is
   * none or when a paid Stripe subscription gives the plan (Stripe wins).
   */
  grant?: { plan: PlanKey; startsAt: string; endsAt: string } | null
}

/**
 * «Hogar fundador» (2026-10-15): every household created before launch day,
 * i.e. the beta. Promised on the waitlist and shown on the profile and on
 * Casa, for good. Launch day starts at 00:00 Madrid (CET, UTC+1 in January).
 */
export const FOUNDING_HOUSEHOLD_LABEL = 'Hogar fundador'

export function isFoundingHousehold(createdAt: Date | string, launchDate: string = LAUNCH_DATE): boolean {
  const t = typeof createdAt === 'string' ? Date.parse(createdAt) : createdAt.getTime()
  return Number.isFinite(t) && t < Date.parse(`${launchDate}T00:00:00+01:00`)
}

/**
 * Does a subscription started now keep the founder price? (D-056, D-066):
 * a founding household always; from launch day, anyone who leaves the card
 * before their trial ends. A household on Gratis subscribing doesn't.
 */
export function founderPriceIfSubscribing(
  householdCreatedAt: Date | string | null,
  now: Date,
  launchDate: string = LAUNCH_DATE,
  trialDays: number = TRIAL_DAYS,
): boolean {
  if (householdCreatedAt != null && isFoundingHousehold(householdCreatedAt, launchDate)) return true
  const s = accountAccess({ householdCreatedAt, paid: false, now, launchDate, trialDays }).state
  return s === 'beta' || s === 'trial'
}

/**
 * The founder offer stands (PRO-136, PRO-384): in trial, no plan, and either
 * the household resolved a week in its trial or it is day 10 or later.
 */
export function founderOfferStands(access: AccountAccess, weekResolved = false): boolean {
  if (access.state !== 'trial' || access.trialDay === null) return false
  return weekResolved || access.trialDay >= FOUNDER_OFFER_FALLBACK_DAY
}

/**
 * The trigger (PRO-384, D-158): does the offer go out now? Once
 * (`offeredAt` = `households.founder_offer_at`), never with a plan.
 */
export function founderOfferFires(i: { access: AccountAccess; weekResolved: boolean; offeredAt: Date | string | null }): boolean {
  return i.offeredAt == null && founderOfferStands(i.access, i.weekResolved)
}

/**
 * The founder price, with its amounts (PRO-204, Legal LEG-23: leaving the
 * figure out could be misleading by omission). Read from `PLANS`, never by
 * hand: «Esencial, 4,99 € al mes o 49,99 € al año; Plus, 9,99 € al mes o
 * 99,99 € al año». The offer goes out before a plan is chosen, so both plans.
 */
export function founderPriceAmounts(): string {
  return PAID_PLANS.map((p) => `${p.name}, ${euros(p.prices.mensual.cents)} al mes o ${euros(p.prices.anual.cents)} al año`).join('; ')
}

/**
 * The founder offer, short (PRO-136, D-056): Mimo on WhatsApp and in the web
 * panel, and the offer card. Text for Legal to review. Since PRO-384 it can
 * go out on day 1, so it no longer opens with «Llevas una semana».
 */
export function founderOfferText(i: { trialLastDay: string; firstChargeAt: string }): string {
  const last = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${i.trialLastDay}T12:00:00Z`))
  return (
    `Si ya sabes que te quedas con Mimoia, deja la tarjeta antes de que acabe tu prueba ` +
    `(dura hasta el ${last}) y te quedas el precio de fundador para siempre (${founderPriceAmounts()}): no te sube mientras sigas suscrito. ` +
    `No se cobra nada hasta el ${dayEs(i.firstChargeAt, true)} y puedes cancelar antes sin pagar nada.`
  )
}

/** «4,99 €» from cents. */
export function euros(cents: number): string {
  return `${(cents / 100).toFixed(2).replace('.', ',').replace(/,00$/, '')} €`
}

/** «29 de diciembre de 2026» (long) / «29 de diciembre» (short), in Madrid. */
function dayEs(iso: string, withYear: boolean): string {
  return new Intl.DateTimeFormat('es-ES', {
    day: 'numeric',
    month: 'long',
    ...(withYear ? { year: 'numeric' } : {}),
    timeZone: 'Europe/Madrid',
  }).format(new Date(iso))
}

export interface SubscriptionSummary {
  /** Short pill: «En prueba hasta el 29 de diciembre», «Cancelada». */
  badge: string
  tone: 'good' | 'muted' | 'warn'
  /** The sentence under the plan. */
  line: string
  /** Profile hub tile: «Esencial · en prueba». */
  hub: string
}

/**
 * How a subscription reads on Perfil → Suscripción and the profile hub
 * (2026-10-15: after cancelling, Miguel still saw only «Esencial · 4,99 €/mes»;
 * the trial, its end and the cancellation have to show at a glance).
 */
export function subscriptionSummary(sub: NonNullable<BillingState['subscription']>): SubscriptionSummary {
  const name = planByKey(sub.plan).name
  const until = sub.endsAt ?? sub.nextChargeAt
  if (sub.cancelAtPeriodEnd) {
    return sub.status === 'trialing'
      ? {
          badge: 'Cancelada',
          tone: 'muted',
          line: until
            ? `Has cancelado: no se te cobrará nada. Sigues con tu prueba hasta el ${dayEs(until, true)}.`
            : 'Has cancelado: no se te cobrará nada.',
          hub: `${name} · cancelada`,
        }
      : {
          badge: 'Cancelada',
          tone: 'muted',
          line: until ? `Has cancelado: sigues con ${name} hasta el ${dayEs(until, true)} y no se renueva.` : 'Has cancelado: no se renueva.',
          hub: `${name} · cancelada`,
        }
  }
  if (sub.status === 'trialing') {
    return {
      badge: sub.nextChargeAt ? `En prueba hasta el ${dayEs(sub.nextChargeAt, false)}` : 'En prueba',
      tone: 'good',
      line: sub.nextChargeAt
        ? `Lo has dejado pagado: no se cobra nada hasta el ${dayEs(sub.nextChargeAt, true)}. Puedes cancelar antes sin pagar nada.`
        : 'Lo has dejado pagado. Puedes cancelar antes del primer cobro sin pagar nada.',
      hub: `${name} · en prueba`,
    }
  }
  if (sub.status === 'past_due' || sub.status === 'unpaid') {
    return {
      badge: 'Pago pendiente',
      tone: 'warn',
      line: 'No hemos podido cobrar el último pago. Revisa tu tarjeta en «Gestionar mi suscripción».',
      hub: `${name} · pago pendiente`,
    }
  }
  return {
    badge: 'Activa',
    tone: 'good',
    line: sub.nextChargeAt ? `Próximo cobro: ${dayEs(sub.nextChargeAt, true)}.` : 'Activa.',
    hub: `${name} · ${planByKey(sub.plan).prices[sub.period].label}`,
  }
}

// ─── Plazas regaladas (Miguel, 11-dic) ───────────────────────

/** Seats given at once (active or waiting to start): never more. */
export const PLAN_GRANT_SEATS = 45
/** How long a given seat lasts, in calendar months. */
export const GRANT_MONTHS = 3
/** A seat whose household hasn't really used Mimoia for this many days is freed (the daily rotation). */
export const PLAN_GRANT_IDLE_DAYS = 21
/** What a seat gives. */
export const PLAN_GRANT_PLAN: PlanKey = 'esencial'

/**
 * Default start of a seat: when the household's trial ends (beta households:
 * 29 December, 00:00 Madrid), or now if it already ended.
 */
export function grantDefaultStart(householdCreatedAt: Date | string | null, now: Date, trialDays?: number): Date {
  const { endsAt } = trialEndsAt(householdCreatedAt, LAUNCH_DATE, trialDays)
  return endsAt.getTime() > now.getTime() ? endsAt : now
}

/**
 * End of a seat: 00:00 Madrid of the same day `months` later (clamped to the
 * month's last day). 29 December → 29 March (the last day it counts: 28 March).
 */
export function grantEndsAt(startsAt: Date, months: number = GRANT_MONTHS): Date {
  const [y, m, d] = madridIsoDate(startsAt.getTime()).split('-').map(Number)
  const target = new Date(Date.UTC(y, m - 1 + months, 1))
  const lastOfMonth = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(d, lastOfMonth))
  return new Date(madridMidnight(target.toISOString().slice(0, 10)))
}

/** The seat gives Esencial now: started, not over, not revoked. */
export function isGrantActive(
  g: { startsAt: Date | string; endsAt: Date | string; revokedAt?: Date | string | null },
  now: Date,
): boolean {
  if (g.revokedAt) return false
  const t = now.getTime()
  return new Date(g.startsAt).getTime() <= t && t < new Date(g.endsAt).getTime()
}

/** «28 de marzo de 2027»: the last day a seat counts (the day before its end, Madrid). */
export function grantLastDayLabel(endsAt: string): string {
  return dayEs(new Date(new Date(endsAt).getTime() - 1).toISOString(), true)
}

/** How a given seat reads on Perfil → Suscripción and the profile hub. Never a price. */
export function grantSummary(grant: NonNullable<BillingState['grant']>): { hub: string; badge: string; line: string } {
  const name = planByKey(grant.plan).name
  return {
    hub: `${name} · regalado`,
    badge: 'Regalado',
    line: `Tienes ${name} gratis hasta el ${grantLastDayLabel(grant.endsAt)}, un regalo de ${BRAND_NAME}. No hace falta tarjeta; si quieres seguir después, te avisamos antes.`,
  }
}
