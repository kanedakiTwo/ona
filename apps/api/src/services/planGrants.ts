/**
 * «Plazas regaladas» (Miguel, 11-dic; specs/billing.md): 45 seats of Esencial
 * for 3 months, given by an admin to whoever we care about (creators, the
 * households that use Mimoia most…). No Stripe.
 *
 * - A household with an active seat (starts_at ≤ now < ends_at, not revoked)
 *   counts as subscribed to Esencial everywhere access is read
 *   (`accountAccess.ts`); a paid Stripe subscription wins over it.
 * - At most one live seat per household and `PLAN_GRANT_SEATS` live (active
 *   or waiting to start) in all, checked under an advisory lock.
 * - «Siempre repartidas»: once a day the scheduler frees the seat of a
 *   household that hasn't really used Mimoia for `PLAN_GRANT_IDLE_DAYS`
 *   (counted from the later of its last real use and the seat's start) and
 *   tells the admins by email. It also emails the owner once, 7 days before
 *   the seat ends («te avisamos antes»).
 */
import { sql, type SQL } from 'drizzle-orm'
import {
  BRAND_NAME,
  PLAN_GRANT_IDLE_DAYS,
  PLAN_GRANT_PLAN,
  PLAN_GRANT_SEATS,
  grantDefaultStart,
  grantEndsAt,
  grantLastDayLabel,
  hasPaidAccess,
  isGrantActive,
  trialDaysFor,
  type PlanKey,
  type SubscriptionStatus,
} from '@ona/shared'
import { env } from '../config/env.js'
import { db as defaultDb } from '../db/connection.js'
import { creatorRefsSql } from './creatorTrial.js'
import { renderBrandEmail, sendEmail, type EmailMessage, type EmailResult } from './email.js'
import { brandAssets } from './emailBrand.js'
import { madridParts } from './madridTime.js'
import { passiveEventsSql, trackEvent } from './usageEvents.js'

type Db = typeof defaultDb

export interface GrantRow {
  id: string
  householdId: string
  plan: PlanKey
  startsAt: Date
  endsAt: Date
  note: string
  createdAt: Date
  revokedAt: Date | null
  revokedReason: string | null
  endNoticeAt: Date | null
}

/** One live seat, as the admin list shows it. */
export interface GrantListItem extends GrantRow {
  householdName: string
  ownerEmail: string | null
  lastRealUseAt: Date | null
}

export const FREED_IDLE_REASON = `sin uso ${PLAN_GRANT_IDLE_DAYS} días`
export const REVOKED_BY_ADMIN_REASON = 'quitada por admin'
/** The owner hears it this many days before the seat ends. */
export const GRANT_END_NOTICE_DAYS = 7

const DAY_MS = 24 * 60 * 60 * 1000

// ─── Pure ────────────────────────────────────────────────────

/** Live = not revoked and not over (active or waiting to start): what takes a seat. */
export function isGrantLive(g: Pick<GrantRow, 'endsAt' | 'revokedAt'>, now: Date): boolean {
  return !g.revokedAt && now.getTime() < g.endsAt.getTime()
}

export type GrantRefusal = 'SEATS_FULL' | 'ALREADY_GRANTED' | 'BAD_DATES'

/** Can one more seat go to this household? */
export function grantRefusal(i: { liveSeats: number; householdHasLive: boolean; startsAt: Date; endsAt: Date; now: Date }): GrantRefusal | null {
  if (i.householdHasLive) return 'ALREADY_GRANTED'
  if (i.liveSeats >= PLAN_GRANT_SEATS) return 'SEATS_FULL'
  if (i.endsAt.getTime() <= i.now.getTime() || i.endsAt.getTime() <= i.startsAt.getTime()) return 'BAD_DATES'
  return null
}

/** Default dates of a new seat: from the end of the household's trial (or now), `GRANT_MONTHS` months. */
export function grantDates(i: { householdCreatedAt: Date | null; trialDays?: number; now: Date; startsAt?: Date | null; endsAt?: Date | null }): { startsAt: Date; endsAt: Date } {
  const startsAt = i.startsAt ?? grantDefaultStart(i.householdCreatedAt, i.now, i.trialDays)
  return { startsAt, endsAt: i.endsAt ?? grantEndsAt(startsAt) }
}

/** Whole days since the household last really used Mimoia, counted at most from the seat's start. */
export function idleDays(g: Pick<GrantRow, 'startsAt'>, lastRealUseAt: Date | null, now: Date): number {
  const from = Math.max(g.startsAt.getTime(), lastRealUseAt?.getTime() ?? 0)
  return Math.max(0, Math.floor((now.getTime() - from) / DAY_MS))
}

/** The rotation frees it: active and `PLAN_GRANT_IDLE_DAYS` days without real use. */
export function shouldFreeGrant(g: GrantRow, lastRealUseAt: Date | null, now: Date): boolean {
  return isGrantActive(g, now) && idleDays(g, lastRealUseAt, now) >= PLAN_GRANT_IDLE_DAYS
}

/** The owner's «se acaba» email is due: active, ends within 7 days, not sent yet. */
export function isGrantEndNoticeDue(g: GrantRow, now: Date): boolean {
  return isGrantActive(g, now) && !g.endNoticeAt && g.endsAt.getTime() - now.getTime() <= GRANT_END_NOTICE_DAYS * DAY_MS
}

export function seatFreedAdminEmail(i: { to: string; householdName: string; ownerEmail: string | null; freeSeats: number }): EmailMessage {
  const who = i.ownerEmail ? `${i.householdName} (${i.ownerEmail})` : i.householdName
  const left = i.freeSeats === 1 ? 'Queda 1 plaza libre.' : `Quedan ${i.freeSeats} plazas libres.`
  const text = `Plaza libre: ${who} llevaba ${PLAN_GRANT_IDLE_DAYS} días sin usar ${BRAND_NAME}. ${left}\n\nRegala otra en ${env.WEB_PUBLIC_URL.replace(/\/+$/, '')}/admin/plazas`
  return { to: i.to, subject: `Plaza libre: ${i.householdName}`, text, html: `<p>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>` }
}

export function grantEndingEmail(i: { email: string; endsAt: Date; publicUrl: string }): EmailMessage {
  const web = i.publicUrl.replace(/\/+$/, '')
  const day = grantLastDayLabel(i.endsAt.toISOString())
  const { html, text } = renderBrandEmail({
    preheader: `Tu Esencial regalado dura hasta el ${day}. Si quieres seguir, elige tu plan.`,
    eyebrow: 'Tu plan',
    heading: 'Tu regalo *se acaba*',
    paragraphs: [
      'Hola:',
      `Te avisamos, como prometimos: el Esencial que te regalamos dura hasta el ${day}, incluido.`,
      `Si quieres seguir con Mimo después, elige tu plan antes de esa fecha. Si no eliges ninguno, no se te cobra nada: pasas al plan Gratis y sigues haciendo tu menú de la semana y tu lista en la web. No se borra nada.`,
    ],
    button: { label: 'Ver los planes', url: `${web}/profile/suscripcion` },
    footer: [`Te escribimos porque ${BRAND_NAME} te regaló unos meses de Esencial.`],
    assets: brandAssets(web),
  })
  return { to: i.email, subject: `Tu Esencial regalado acaba el ${day}`, html, text }
}

// ─── Database ────────────────────────────────────────────────

const GRANT_COLUMNS = sql`g.id, g.household_id AS "householdId", g.plan, g.starts_at AS "startsAt", g.ends_at AS "endsAt", g.note,
  g.created_at AS "createdAt", g.revoked_at AS "revokedAt", g.revoked_reason AS "revokedReason", g.end_notice_at AS "endNoticeAt"`

function toDate(v: unknown): Date | null {
  return v == null ? null : new Date(v as string)
}

function toGrant(r: Record<string, unknown>): GrantRow {
  return {
    id: String(r.id),
    householdId: String(r.householdId),
    plan: r.plan as PlanKey,
    startsAt: toDate(r.startsAt)!,
    endsAt: toDate(r.endsAt)!,
    note: String(r.note ?? ''),
    createdAt: toDate(r.createdAt)!,
    revokedAt: toDate(r.revokedAt),
    revokedReason: (r.revokedReason as string | null) ?? null,
    endNoticeAt: toDate(r.endNoticeAt),
  }
}

/** SQL: the household (alias `h`) has a live seat (active or waiting). For the trial-ending email and the founder offer. */
export function liveGrantExistsSql(alias: string): SQL {
  return sql.raw(`EXISTS (SELECT 1 FROM plan_grants pg WHERE pg.household_id = ${alias}.id AND pg.revoked_at IS NULL AND pg.ends_at > now())`)
}

/**
 * SQL: the last real use of household `h`: a usage event that isn't passive
 * (`PASSIVE_USAGE_EVENTS`: autoplan_generated, notifications_off,
 * alerts_changed, screen_viewed…), an activity event, or a message a member
 * wrote to Mimo, by any member of the household.
 */
function lastRealUseSql(): SQL {
  return sql`GREATEST(
    (SELECT max(e.created_at) FROM usage_events e
      WHERE (e.household_id = h.id OR e.user_id IN (SELECT m.user_id FROM household_members m WHERE m.household_id = h.id))
        AND e.name NOT IN (${passiveEventsSql()})),
    (SELECT max(a.created_at) FROM activity_events a
      WHERE a.household_id = h.id OR a.user_id IN (SELECT m.user_id FROM household_members m WHERE m.household_id = h.id)),
    (SELECT max(c.created_at) FROM chat_messages c
      WHERE c.role = 'user' AND (c.household_id = h.id OR c.user_id IN (SELECT m.user_id FROM household_members m WHERE m.household_id = h.id)))
  )`
}

/** The household's live seat (active or waiting), if any. */
export async function liveGrantFor(householdId: string, db: Db = defaultDb): Promise<GrantRow | null> {
  const r = await db.execute(sql`
    SELECT ${GRANT_COLUMNS} FROM plan_grants g
    WHERE g.household_id = ${householdId}::uuid AND g.revoked_at IS NULL AND g.ends_at > now()
    ORDER BY g.starts_at LIMIT 1
  `)
  const row = (r.rows as Record<string, unknown>[])[0]
  return row ? toGrant(row) : null
}

/** Every live seat with its household, owner and last real use. */
export async function listLiveGrants(db: Db = defaultDb): Promise<GrantListItem[]> {
  const r = await db.execute(sql`
    SELECT ${GRANT_COLUMNS}, h.name AS "householdName", u.email AS "ownerEmail", ${lastRealUseSql()} AS "lastRealUseAt"
    FROM plan_grants g
    JOIN households h ON h.id = g.household_id
    LEFT JOIN users u ON u.id = h.owner_id
    WHERE g.revoked_at IS NULL AND g.ends_at > now()
    ORDER BY g.starts_at, g.created_at
  `)
  return (r.rows as Record<string, unknown>[]).map((row) => ({
    ...toGrant(row),
    householdName: String(row.householdName ?? ''),
    ownerEmail: (row.ownerEmail as string | null) ?? null,
    lastRealUseAt: toDate(row.lastRealUseAt),
  }))
}

/**
 * `planGrants` of GET /admin/metrics (the HQ brief and «¿cuántas plazas
 * quedan?»): the seats, how many are live (active or waiting), how many are
 * free, and a short list. The household goes by the first 8 characters of its
 * id, like `capHits`: no names, emails or reasons reach the agents.
 */
export interface PlanGrantsSummary {
  total: number
  enUso: number
  libres: number
  lista: Array<{
    hogar: string
    /** First day of the seat, YYYY-MM-DD (Madrid). */
    desde: string
    /** Last day the seat counts, YYYY-MM-DD (Madrid): the day before it ends. */
    hasta: string
    activa: boolean
    /** Days without real use (21 frees it); null while it hasn't started. */
    diasSinUso: number | null
  }>
}

/** Pure: the live seats → the shape of `planGrants`. */
export function buildPlanGrantsSummary(grants: Array<Pick<GrantListItem, 'householdId' | 'startsAt' | 'endsAt' | 'lastRealUseAt'>>, now: Date): PlanGrantsSummary {
  const enUso = grants.length
  return {
    total: PLAN_GRANT_SEATS,
    enUso,
    libres: Math.max(0, PLAN_GRANT_SEATS - enUso),
    lista: grants.map((g) => {
      const activa = g.startsAt.getTime() <= now.getTime()
      return {
        hogar: g.householdId.slice(0, 8),
        desde: madridParts(g.startsAt).isoDate,
        hasta: madridParts(new Date(g.endsAt.getTime() - 1)).isoDate,
        activa,
        diasSinUso: activa ? idleDays(g, g.lastRealUseAt, now) : null,
      }
    }),
  }
}

/** `planGrants` for /admin/metrics. Never throws: a failed read gives null (the rest of the metrics still go). */
export async function loadPlanGrantsSummary(now: Date = new Date(), db: Db = defaultDb): Promise<PlanGrantsSummary | null> {
  try {
    return buildPlanGrantsSummary(await listLiveGrants(db), now)
  } catch (err) {
    console.warn('[plan-grants] metrics summary failed:', (err as Error)?.message ?? err)
    return null
  }
}

/** The household to give a seat to: by id, or the primary household of the account with that email. */
export async function findGrantHousehold(
  q: { householdId?: string; email?: string },
  db: Db = defaultDb,
): Promise<{ householdId: string; createdAt: Date; trialDays: number } | null> {
  const where = q.householdId
    ? sql`h.id = ${q.householdId}::uuid`
    : sql`h.id = (SELECT primary_household_id FROM users WHERE lower(email) = lower(${q.email ?? ''}) LIMIT 1)`
  const r = await db.execute(sql`
    SELECT h.id AS "householdId", h.created_at AS "createdAt", ${creatorRefsSql('h')} AS "creatorRefs"
    FROM households h WHERE ${where} LIMIT 1
  `)
  const row = (r.rows as Array<{ householdId: string; createdAt: string | Date; creatorRefs: string[] | null }>)[0]
  return row ? { householdId: row.householdId, createdAt: new Date(row.createdAt), trialDays: trialDaysFor(row.creatorRefs) } : null
}

export type CreateGrantResult = { ok: true; grant: GrantRow } | { ok: false; code: GrantRefusal; liveSeats: number }

/** Give a seat, under a lock: at most one live per household and `PLAN_GRANT_SEATS` in all. */
export async function createGrant(
  i: { householdId: string; plan?: PlanKey; startsAt: Date; endsAt: Date; note: string; grantedBy: string; now: Date },
  db: Db = defaultDb,
): Promise<CreateGrantResult> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('plan_grants'))`)
    const c = await tx.execute(sql`
      SELECT count(*)::int AS "live", count(*) FILTER (WHERE household_id = ${i.householdId}::uuid)::int AS "mine"
      FROM plan_grants WHERE revoked_at IS NULL AND ends_at > ${i.now.toISOString()}::timestamptz
    `)
    const { live, mine } = (c.rows as Array<{ live: number; mine: number }>)[0] ?? { live: 0, mine: 0 }
    const refusal = grantRefusal({ liveSeats: Number(live), householdHasLive: Number(mine) > 0, startsAt: i.startsAt, endsAt: i.endsAt, now: i.now })
    if (refusal) return { ok: false as const, code: refusal, liveSeats: Number(live) }
    const r = await tx.execute(sql`
      INSERT INTO plan_grants (household_id, plan, starts_at, ends_at, note, granted_by)
      VALUES (${i.householdId}::uuid, ${i.plan ?? PLAN_GRANT_PLAN}, ${i.startsAt.toISOString()}::timestamptz, ${i.endsAt.toISOString()}::timestamptz, ${i.note}, ${i.grantedBy}::uuid)
      RETURNING id, household_id AS "householdId", plan, starts_at AS "startsAt", ends_at AS "endsAt", note,
        created_at AS "createdAt", revoked_at AS "revokedAt", revoked_reason AS "revokedReason", end_notice_at AS "endNoticeAt"
    `)
    return { ok: true as const, grant: toGrant((r.rows as Record<string, unknown>[])[0]) }
  })
}

/** Revoke a live seat (only once: false if it was already revoked or doesn't exist). */
export async function revokeGrant(id: string, reason: string, at: Date, db: Db = defaultDb): Promise<GrantRow | null> {
  const r = await db.execute(sql`
    UPDATE plan_grants g SET revoked_at = ${at.toISOString()}::timestamptz, revoked_reason = ${reason}
    WHERE g.id = ${id}::uuid AND g.revoked_at IS NULL
    RETURNING ${GRANT_COLUMNS}
  `)
  const row = (r.rows as Record<string, unknown>[])[0]
  return row ? toGrant(row) : null
}

async function claimEndNotice(id: string, at: Date, db: Db = defaultDb): Promise<boolean> {
  const r = await db.execute(sql`UPDATE plan_grants SET end_notice_at = ${at.toISOString()}::timestamptz WHERE id = ${id}::uuid AND end_notice_at IS NULL RETURNING id`)
  return r.rows.length > 0
}

async function unclaimEndNotice(id: string, db: Db = defaultDb): Promise<void> {
  await db.execute(sql`UPDATE plan_grants SET end_notice_at = NULL WHERE id = ${id}::uuid`)
}

/**
 * The plan a household has, for whoever reads it (Mimo's caps, credits…): a
 * paid Stripe subscription first, then an active seat. Null = no plan (trial,
 * Gratis or the beta: read `access` for those).
 */
export async function householdPlan(householdId: string, now: Date = new Date(), db: Db = defaultDb): Promise<{ plan: PlanKey; source: 'stripe' | 'grant' } | null> {
  const s = await db.execute(sql`
    SELECT plan, status, past_due_since AS "pastDueSince" FROM subscriptions
    WHERE household_id = ${householdId}::uuid ORDER BY updated_at DESC LIMIT 1
  `)
  const sub = (s.rows as Array<{ plan: PlanKey; status: SubscriptionStatus; pastDueSince: string | Date | null }>)[0]
  if (sub && hasPaidAccess(sub.status, sub.pastDueSince, now)) return { plan: sub.plan, source: 'stripe' }
  const g = await liveGrantFor(householdId, db)
  return g && isGrantActive(g, now) ? { plan: g.plan, source: 'grant' } : null
}

// ─── The daily rotation ──────────────────────────────────────

export interface RotationDeps {
  list: () => Promise<GrantListItem[]>
  revoke: (id: string, reason: string, at: Date) => Promise<GrantRow | null>
  claimEndNotice: (id: string, at: Date) => Promise<boolean>
  unclaimEndNotice: (id: string) => Promise<void>
  sendEmail: (msg: EmailMessage) => Promise<EmailResult>
  track: (name: 'plan_grant_freed', householdId: string) => void
  adminEmails: readonly string[]
  publicUrl: string
}

export function defaultRotationDeps(): RotationDeps {
  return {
    list: () => listLiveGrants(),
    revoke: (id, reason, at) => revokeGrant(id, reason, at),
    claimEndNotice: (id, at) => claimEndNotice(id, at),
    unclaimEndNotice: (id) => unclaimEndNotice(id),
    sendEmail: (m) => sendEmail(m),
    track: (name, householdId) => trackEvent(name, { householdId, props: { reason: 'sin_uso' } }),
    adminEmails: env.ADMIN_EMAILS,
    publicUrl: env.WEB_PUBLIC_URL,
  }
}

/** Free the idle seats (and tell the admins), then the owners' «se acaba» emails. */
export async function rotatePlanGrants(now: Date, deps: RotationDeps): Promise<{ freed: number; endNotices: number }> {
  const out = { freed: 0, endNotices: 0 }
  const grants = await deps.list()
  let live = grants.filter((g) => isGrantLive(g, now)).length
  for (const g of grants) {
    if (shouldFreeGrant(g, g.lastRealUseAt, now)) {
      if (!(await deps.revoke(g.id, FREED_IDLE_REASON, now))) continue
      out.freed += 1
      live -= 1
      deps.track('plan_grant_freed', g.householdId)
      for (const to of deps.adminEmails) {
        await deps.sendEmail(seatFreedAdminEmail({ to, householdName: g.householdName, ownerEmail: g.ownerEmail, freeSeats: Math.max(0, PLAN_GRANT_SEATS - live) }))
      }
      continue
    }
    if (isGrantEndNoticeDue(g, now) && g.ownerEmail) {
      if (!(await deps.claimEndNotice(g.id, now))) continue
      const r = await deps.sendEmail(grantEndingEmail({ email: g.ownerEmail, endsAt: g.endsAt, publicUrl: deps.publicUrl }))
      if (r.status === 'skipped') await deps.unclaimEndNotice(g.id)
      else out.endNotices += 1
    }
  }
  return out
}

let lastRotationDay: string | null = null

/** From the scheduler tick: once per Madrid day, from 09:00 (emails in daytime). */
export async function rotatePlanGrantsIfDue(now: Date, deps: () => RotationDeps = defaultRotationDeps) {
  const p = madridParts(now)
  if (p.hour < 9) return null
  if (lastRotationDay === p.isoDate) return null
  lastRotationDay = p.isoDate
  return rotatePlanGrants(now, deps())
}

/** For tests. */
export function resetPlanGrantRotationClock(): void {
  lastRotationDay = null
}
