/**
 * PRO-1290 — a household's own monthly Mimo cap (`households.mimo_cap_eur`),
 * set by an admin (`PUT /admin/households/:id/mimo-cap`, specs/admin-dashboard.md)
 * when a household runs out of Mimo before the month ends (one went 11 days
 * without it, waiting for an env change).
 *
 * Each plan has its own Mimo cap (Miguel, 2026-12-11; `planMimoCapEur`):
 * Plus `ADVISOR_MONTHLY_BUDGET_PLUS_EUR` (15 euros), anything else (Esencial, the
 * trial, the beta, no subscription) `ADVISOR_MONTHLY_BUDGET_EUR` (6 €). The
 * plan is the one of the household's latest subscription that gives paid
 * access. Users see it as credits, never euros (`MIMO_CREDITS_PER_EUR`).
 * An admin's cap goes from above 0 up to `MIMO_CAP_MAX_MULTIPLIER` times the
 * plan's of THAT household.
 *
 * For every member of the household (their primary household):
 *   - Mimo's cap (advisorBudget.ts) is the household's, else the plan's;
 *   - the cap on all paid AI (spendCap.ts) is at least that, so Mimo's cap
 *     isn't stopped by the general one.
 * A person's own cap (`USER_CAP_OVERRIDES_EUR`, capOverrides.ts) wins over
 * both. A lookup that fails falls back to the general caps (6 €, never none).
 */
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { PAID_ACCESS_STATUSES, PLAN_KEYS, hasPaidAccess, type PlanKey, type SubscriptionStatus } from '@ona/shared'
import { env } from '../config/env.js'
import { db as defaultDb } from '../db/connection.js'
import { households, subscriptions, users } from '../db/schema.js'
import { record } from './auditLog.js'

type Db = typeof defaultDb

export const MIMO_CAP_MAX_MULTIPLIER = 3

/** The Mimo cap of a plan, in euros: Plus its own, anything else (Esencial, trial, beta, none) the general one. */
export function planMimoCapEur(plan?: PlanKey | null): number {
  return plan === 'plus' ? env.ADVISOR_MONTHLY_BUDGET_PLUS_EUR : env.ADVISOR_MONTHLY_BUDGET_EUR
}

/** The highest cap an admin can give a household. */
export function maxMimoCapEur(planCap: number = planMimoCapEur()): number {
  return Math.round(planCap * MIMO_CAP_MAX_MULTIPLIER * 100) / 100
}

interface SubFacts {
  plan: string
  status: string
  pastDueSince?: string | Date | null
}

/** Pure: the plan a subscription gives, or null when it gives no paid access (`hasPaidAccess`). */
export function paidPlanOf(sub: SubFacts | null | undefined, now: Date = new Date()): PlanKey | null {
  if (!sub || !(PLAN_KEYS as readonly string[]).includes(sub.plan)) return null
  return hasPaidAccess(sub.status as SubscriptionStatus, sub.pastDueSince ?? null, now) ? (sub.plan as PlanKey) : null
}

const paidStatuses = () => sql.join(PAID_ACCESS_STATUSES.map((s) => sql`${s}`), sql`, `)

/** The household's latest subscription with a paid status, as JSON, in the same read as its cap. */
const latestPaidSub = sql<SubFacts | null>`(
  select json_build_object('plan', s.plan, 'status', s.status, 'pastDueSince', s.past_due_since)
  from subscriptions s
  where s.household_id = ${households.id} and s.status in (${paidStatuses()})
  order by s.updated_at desc
  limit 1
)`

/** The plan of the household's active given seat (PRO-1594: a seat can be Plus), in the same read. */
const activeGrantPlan = sql<string | null>`(
  select g.plan from plan_grants g
  where g.household_id = ${households.id} and g.revoked_at is null and g.starts_at <= now() and g.ends_at > now()
  order by g.starts_at limit 1
)`

/** A paid subscription first, then an active given seat (PRO-1594). */
export function planOf(sub: SubFacts | null | undefined, grantPlan: string | null | undefined, now: Date = new Date()): PlanKey | null {
  const paid = paidPlanOf(sub, now)
  if (paid) return paid
  return grantPlan && (PLAN_KEYS as readonly string[]).includes(grantPlan) ? (grantPlan as PlanKey) : null
}

export interface MimoCaps {
  /** The household's cap set by an admin, when there is one. */
  householdEur: number | undefined
  /** The Mimo cap of the household's plan. */
  planEur: number
  /** Correo comprobado: the person hasn't confirmed their email (Mimo's cap is `MIMO_UNCONFIRMED_CAP_EUR` at most). */
  unconfirmed?: boolean
}

/**
 * This user's household cap and their plan's Mimo cap (their primary
 * household), in one read. Never throws: a failed read gives no household cap
 * and the general plan cap.
 */
export async function mimoCapsFor(userId: string | null | undefined, db: Db = defaultDb, now: Date = new Date()): Promise<MimoCaps> {
  if (!userId) return { householdEur: undefined, planEur: planMimoCapEur(null) }
  try {
    const [row] = await db
      .select({ cap: households.mimoCapEur, sub: latestPaidSub, grantPlan: activeGrantPlan, confirmedAt: users.emailConfirmedAt })
      .from(users)
      .innerJoin(households, eq(households.id, users.primaryHouseholdId))
      .where(eq(users.id, userId))
      .limit(1)
    return {
      householdEur: row?.cap != null && row.cap > 0 ? row.cap : undefined,
      planEur: planMimoCapEur(planOf(row?.sub, row?.grantPlan, now)),
      // Only a real null: a row read without the column counts as confirmed.
      ...(row?.confirmedAt === null ? { unconfirmed: true } : {}),
    }
  } catch (err) {
    console.warn('[mimo-cap] household cap read failed, general caps apply:', (err as Error)?.message ?? err)
    return { householdEur: undefined, planEur: planMimoCapEur(null) }
  }
}

/** This user's household cap in euros (their primary household), or undefined. Never throws. */
export async function householdMimoCapEur(userId: string | null | undefined, db: Db = defaultDb): Promise<number | undefined> {
  return (await mimoCapsFor(userId, db)).householdEur
}

/** A household's plan (its latest subscription with paid access), or null. Never throws. */
export async function householdPlan(householdId: string, db: Db = defaultDb, now: Date = new Date()): Promise<PlanKey | null> {
  try {
    const [sub] = await db
      .select({ plan: subscriptions.plan, status: subscriptions.status, pastDueSince: subscriptions.pastDueSince })
      .from(subscriptions)
      .where(and(eq(subscriptions.householdId, householdId), inArray(subscriptions.status, [...PAID_ACCESS_STATUSES])))
      .orderBy(desc(subscriptions.updatedAt))
      .limit(1)
    return paidPlanOf(sub, now)
  } catch (err) {
    console.warn('[mimo-cap] household plan read failed, the general cap applies:', (err as Error)?.message ?? err)
    return null
  }
}

export type MimoCapResult =
  | { ok: true; householdId: string; capEur: number | null; previousEur: number | null; planCapEur: number; maxEur: number; changed: boolean }
  | { ok: false; code: 'NOT_FOUND' }
  | { ok: false; code: 'TOO_HIGH'; maxEur: number; planCapEur: number }

/**
 * Set (or, with null, take back to the plan's) a household's Mimo cap. The
 * audit row (`household.mimo_cap`) goes in the same transaction; nothing is
 * written when the cap doesn't change.
 */
export async function setHouseholdMimoCap(householdId: string, capEur: number | null, adminId: string, db: Db = defaultDb): Promise<MimoCapResult> {
  const planCapEur = planMimoCapEur(await householdPlan(householdId, db))
  const maxEur = maxMimoCapEur(planCapEur)
  if (capEur != null && capEur > maxEur) return { ok: false, code: 'TOO_HIGH', maxEur, planCapEur }
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ id: households.id, cap: households.mimoCapEur })
      .from(households)
      .where(eq(households.id, householdId))
      .for('update')
    if (!row) return { ok: false, code: 'NOT_FOUND' } as const
    const previousEur = row.cap ?? null
    if (previousEur === capEur) return { ok: true, householdId, capEur, previousEur, planCapEur, maxEur, changed: false } as const
    await tx.update(households).set({ mimoCapEur: capEur }).where(eq(households.id, householdId))
    await record({
      adminId,
      action: 'household.mimo_cap',
      targetType: 'household',
      targetId: householdId,
      payload: { before: { capEur: previousEur }, after: { capEur }, planCapEur, maxEur },
    }, tx)
    return { ok: true, householdId, capEur, previousEur, planCapEur, maxEur, changed: true } as const
  })
}
