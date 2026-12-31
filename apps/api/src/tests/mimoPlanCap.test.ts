/**
 * Mimo's cap by plan (Miguel, 2026-12-11; specs/advisor.md → Cost guardrail):
 * Plus 15 €, everything else 6 € (Esencial, the trial, the beta, no plan).
 * Order: the person's own cap → the household's set by hand → the plan's.
 * The admin's ceiling is 3× the plan of THAT household, and the cap on all
 * paid AI is never below the plan's Mimo cap. A failed read gives the 6 €.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../db/connection.js', () => ({ db: {}, pool: {} }))

import { env } from '../config/env.js'
import { budgetMicrosFor } from '../services/advisorBudget.js'
import { maxMimoCapEur, mimoCapsFor, paidPlanOf, planMimoCapEur, planOf, setHouseholdMimoCap } from '../services/householdMimoCap.js'
import { spendCapStatus } from '../services/spendCap.js'

const USER = '11111111-1111-4111-8111-111111111111'
const HOUSE = '22222222-2222-4222-8222-222222222222'
const ADMIN = '33333333-3333-4333-8333-333333333333'
const NOW = new Date('2027-01-10T12:00:00Z')
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 24 * 60 * 60 * 1000).toISOString()

type Sub = { plan: string; status: string; pastDueSince?: string | null } | null

/** A db whose every select answers `rows` (or throws), whatever the chain. */
function dbAnswering(rows: unknown[] | Error): any {
  const chain: any = new Proxy(
    {},
    {
      get: (_t, prop) => {
        if (prop === 'limit') {
          return async () => {
            if (rows instanceof Error) throw rows
            return rows
          }
        }
        if (prop === 'then') return undefined
        return () => chain
      },
    },
  )
  return { select: () => chain }
}
const userRow = (cap: number | null, sub: Sub) => dbAnswering([{ cap, sub }])

const originalOverrides = env.USER_CAP_OVERRIDES_EUR
afterEach(() => {
  env.USER_CAP_OVERRIDES_EUR = originalOverrides
})

describe('the plan’s cap', () => {
  it('Plus 15 €, anything else the general 6 €', () => {
    expect(env.ADVISOR_MONTHLY_BUDGET_PLUS_EUR).toBe(15)
    expect(planMimoCapEur('plus')).toBe(15)
    expect(planMimoCapEur('esencial')).toBe(env.ADVISOR_MONTHLY_BUDGET_EUR)
    expect(planMimoCapEur(null)).toBe(env.ADVISOR_MONTHLY_BUDGET_EUR)
    expect(planMimoCapEur()).toBe(env.ADVISOR_MONTHLY_BUDGET_EUR)
  })

  it('the plan is the one of a subscription that gives paid access (a payment failed > 7 days ago doesn’t)', () => {
    expect(paidPlanOf({ plan: 'plus', status: 'active' }, NOW)).toBe('plus')
    expect(paidPlanOf({ plan: 'plus', status: 'trialing' }, NOW)).toBe('plus')
    expect(paidPlanOf({ plan: 'plus', status: 'past_due', pastDueSince: daysAgo(3) }, NOW)).toBe('plus')
    expect(paidPlanOf({ plan: 'plus', status: 'past_due', pastDueSince: daysAgo(10) }, NOW)).toBeNull()
    expect(paidPlanOf({ plan: 'plus', status: 'canceled' }, NOW)).toBeNull()
    expect(paidPlanOf({ plan: 'esencial', status: 'active' }, NOW)).toBe('esencial')
    expect(paidPlanOf({ plan: 'oro', status: 'active' }, NOW)).toBeNull()
    expect(paidPlanOf(null, NOW)).toBeNull()
  })

  it('without a paid subscription, an active given seat sets the plan (PRO-1594: a Plus seat gives Plus’s credits)', () => {
    expect(planOf(null, 'plus', NOW)).toBe('plus')
    expect(planOf(null, 'esencial', NOW)).toBe('esencial')
    expect(planOf({ plan: 'esencial', status: 'active' }, 'plus', NOW)).toBe('esencial')
    expect(planOf({ plan: 'plus', status: 'canceled' }, 'esencial', NOW)).toBe('esencial')
    expect(planOf(null, 'oro', NOW)).toBeNull()
    expect(planOf(null, null, NOW)).toBeNull()
    expect(planMimoCapEur(planOf(null, 'plus', NOW))).toBe(15)
  })

  it('one read gives the household’s cap and the plan’s; a failed read gives the 6 €, never no cap', async () => {
    expect(await mimoCapsFor(USER, userRow(null, { plan: 'plus', status: 'active' }), NOW)).toEqual({ householdEur: undefined, planEur: 15 })
    expect(await mimoCapsFor(USER, userRow(20, { plan: 'plus', status: 'active' }), NOW)).toEqual({ householdEur: 20, planEur: 15 })
    expect(await mimoCapsFor(USER, userRow(null, null), NOW)).toEqual({ householdEur: undefined, planEur: env.ADVISOR_MONTHLY_BUDGET_EUR })
    expect(await mimoCapsFor(USER, dbAnswering([]), NOW)).toEqual({ householdEur: undefined, planEur: env.ADVISOR_MONTHLY_BUDGET_EUR })
    expect(await mimoCapsFor(USER, dbAnswering(new Error('caída')), NOW)).toEqual({ householdEur: undefined, planEur: env.ADVISOR_MONTHLY_BUDGET_EUR })
    expect(await mimoCapsFor(null, dbAnswering(new Error('no se lee')), NOW)).toEqual({ householdEur: undefined, planEur: env.ADVISOR_MONTHLY_BUDGET_EUR })
  })
})

describe('Mimo’s budget for a person', () => {
  it('Esencial and the trial: 6 €; Plus: 15 €', async () => {
    env.USER_CAP_OVERRIDES_EUR = ''
    const six = Math.round(env.ADVISOR_MONTHLY_BUDGET_EUR * 1_000_000)
    expect(await budgetMicrosFor(USER, userRow(null, { plan: 'esencial', status: 'active' }))).toBe(six)
    expect(await budgetMicrosFor(USER, userRow(null, null))).toBe(six)
    expect(await budgetMicrosFor(USER, userRow(null, { plan: 'plus', status: 'active' }))).toBe(15_000_000)
  })

  it('a failed read: 6 €', async () => {
    env.USER_CAP_OVERRIDES_EUR = ''
    expect(await budgetMicrosFor(USER, dbAnswering(new Error('caída')))).toBe(Math.round(env.ADVISOR_MONTHLY_BUDGET_EUR * 1_000_000))
  })

  it('the household’s cap set by hand wins over the plan’s (up or down), and the person’s own over both', async () => {
    env.USER_CAP_OVERRIDES_EUR = ''
    expect(await budgetMicrosFor(USER, userRow(9, { plan: 'esencial', status: 'active' }))).toBe(9_000_000)
    expect(await budgetMicrosFor(USER, userRow(10, { plan: 'plus', status: 'active' }))).toBe(10_000_000)
    env.USER_CAP_OVERRIDES_EUR = `${USER}:25`
    expect(await budgetMicrosFor(USER, userRow(9, { plan: 'plus', status: 'active' }))).toBe(25_000_000)
  })
})

describe('the cap on all paid AI', () => {
  const spent = (eur: number) => async () => eur

  it('is never below the plan’s Mimo cap: Plus 15 > 10', async () => {
    env.USER_CAP_OVERRIDES_EUR = ''
    const plus = await spendCapStatus(USER, { db: userRow(null, { plan: 'plus', status: 'active' }), spent: spent(12) })
    expect(plus).toMatchObject({ capEur: Math.max(env.USER_MONTHLY_SPEND_CAP_EUR, 15), exceeded: false })
    const esencial = await spendCapStatus(USER, { db: userRow(null, { plan: 'esencial', status: 'active' }), spent: spent(12) })
    expect(esencial).toMatchObject({ capEur: env.USER_MONTHLY_SPEND_CAP_EUR, exceeded: true })
  })

  it('a household given more Mimo raises it too; a failed read keeps the general one', async () => {
    env.USER_CAP_OVERRIDES_EUR = ''
    expect((await spendCapStatus(USER, { db: userRow(30, null), spent: spent(0) })).capEur).toBe(30)
    expect((await spendCapStatus(USER, { db: dbAnswering(new Error('caída')), spent: spent(0) })).capEur).toBe(
      Math.max(env.USER_MONTHLY_SPEND_CAP_EUR, env.ADVISOR_MONTHLY_BUDGET_EUR),
    )
  })
})

describe('the admin’s ceiling follows the household’s plan', () => {
  it('3× its plan: 18 € on Esencial (or without a plan), 45 € on Plus', async () => {
    expect(maxMimoCapEur(planMimoCapEur('plus'))).toBe(45)
    const esencial = await setHouseholdMimoCap(HOUSE, 18.01, ADMIN, dbAnswering([{ plan: 'esencial', status: 'active', pastDueSince: null }]))
    expect(esencial).toEqual({ ok: false, code: 'TOO_HIGH', maxEur: maxMimoCapEur(env.ADVISOR_MONTHLY_BUDGET_EUR), planCapEur: env.ADVISOR_MONTHLY_BUDGET_EUR })
    const plus = await setHouseholdMimoCap(HOUSE, 45.01, ADMIN, dbAnswering([{ plan: 'plus', status: 'active', pastDueSince: null }]))
    expect(plus).toEqual({ ok: false, code: 'TOO_HIGH', maxEur: 45, planCapEur: 15 })
    // A failed read of the plan: the ceiling of the general cap.
    const failed = await setHouseholdMimoCap(HOUSE, 18.01, ADMIN, dbAnswering(new Error('caída')))
    expect(failed).toMatchObject({ ok: false, code: 'TOO_HIGH', planCapEur: env.ADVISOR_MONTHLY_BUDGET_EUR })
  })

  it('a Plus household can be given 40 €', async () => {
    const tx = {
      select: () => ({ from: () => ({ where: () => ({ for: async () => [{ id: HOUSE, cap: null }] }) }) }),
      update: () => ({ set: () => ({ where: async () => undefined }) }),
      insert: () => ({ values: () => ({ returning: async () => [{ id: 'audit-1' }] }) }),
    }
    const db = dbAnswering([{ plan: 'plus', status: 'active', pastDueSince: null }])
    db.transaction = async (fn: (t: unknown) => unknown) => fn(tx)
    const r = await setHouseholdMimoCap(HOUSE, 40, ADMIN, db)
    expect(r).toMatchObject({ ok: true, capEur: 40, planCapEur: 15, maxEur: 45, changed: true })
  })
})
