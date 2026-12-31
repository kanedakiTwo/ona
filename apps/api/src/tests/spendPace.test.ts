/**
 * D-1040 (Miguel, 2026-12-10): the month's API budget as a pace line. The
 * plan's monthly Anthropic credit expires if unused, so while the whole
 * month's spend is under what should be spent by today to end the month on
 * budget, nobody is held to a personal cap (Mimo's or the one on all paid AI),
 * and Mimo doesn't say it is running low. Once the total reaches the line the
 * caps are back for whoever is over theirs.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../db/connection.js', () => ({ db: {}, pool: {} }))

import { env } from '../config/env.js'
import { advisorBudgetStatus, crossesBudgetWarning, currentMonthKey } from '../services/advisorBudget.js'
import { reachesCap } from '../services/capNotice.js'
import { spendCapStatus } from '../services/spendCap.js'
import { NO_CAP_MICROS, loadApiPace, monthAnthropicSpendEur, paceLineEur, underMonthlyPace } from '../services/spendPace.js'

const at = (iso: string) => new Date(iso)
const spent = (eur: number) => async () => eur
const yes = async () => true
const no = async () => false
const original = env.API_MONTHLY_BUDGET_EUR

afterEach(() => { env.API_MONTHLY_BUDGET_EUR = original })

describe('paceLineEur: what should be spent by today', () => {
  it('is the budget times the day of the Madrid month over its days', () => {
    expect(paceLineEur(at('2026-12-10T12:00:00Z'), 200)).toBeCloseTo((200 * 10) / 31, 6)
    expect(paceLineEur(at('2027-02-14T12:00:00Z'), 200)).toBeCloseTo(100, 6)
  })

  it('counts today whole: the 1st already has a day of budget, the last day has all of it', () => {
    // 23:30 UTC on 30-nov is 00:30 on 1-dic in Madrid.
    expect(paceLineEur(at('2026-11-30T23:30:00Z'), 200)).toBeCloseTo(200 / 31, 6)
    expect(paceLineEur(at('2026-12-31T22:00:00Z'), 200)).toBeCloseTo(200, 6)
  })
})

describe('underMonthlyPace', () => {
  const now = at('2026-12-10T12:00:00Z') // line: 64.5 of 200

  it('is true under the line and false on it or over it', async () => {
    expect(await underMonthlyPace({ now, budgetEur: 200, spent: spent(12) })).toBe(true)
    expect(await underMonthlyPace({ now, budgetEur: 200, spent: spent((200 * 10) / 31) })).toBe(false)
    expect(await underMonthlyPace({ now, budgetEur: 200, spent: spent(150) })).toBe(false)
  })

  it('budget 0 turns the rule off without reading the ledger', async () => {
    const read = vi.fn(spent(0))
    expect(await underMonthlyPace({ now, budgetEur: 0, spent: read })).toBe(false)
    expect(read).not.toHaveBeenCalled()
  })

  it('reads the budget from API_MONTHLY_BUDGET_EUR', async () => {
    env.API_MONTHLY_BUDGET_EUR = 200
    expect(await underMonthlyPace({ now, spent: spent(12) })).toBe(true)
    env.API_MONTHLY_BUDGET_EUR = 0
    expect(await underMonthlyPace({ now, spent: spent(12) })).toBe(false)
  })

  it('a ledger error leaves the personal caps on', async () => {
    const boom = async () => { throw new Error('db down') }
    expect(await underMonthlyPace({ now, budgetEur: 200, spent: boom })).toBe(false)
  })
})

describe('monthAnthropicSpendEur', () => {
  it('turns the ledger sum (micro-euros) into euros', async () => {
    const db = { execute: async () => ({ rows: [{ micros: '12300000' }] }) }
    expect(await monthAnthropicSpendEur(at('2026-12-10T12:00:00Z'), db as any)).toBeCloseTo(12.3, 6)
    const empty = { execute: async () => ({ rows: [] }) }
    expect(await monthAnthropicSpendEur(at('2026-12-10T12:00:00Z'), empty as any)).toBe(0)
  })
})

describe('the cap on all paid AI (spendCapStatus)', () => {
  it('over the cap but under the pace: not stopped, and the figures stay', async () => {
    expect(await spendCapStatus('u', { capEur: 10, spent: spent(14), underPace: yes })).toEqual({ exceeded: false, spentEur: 14, capEur: 10 })
  })

  it('over the cap with the month on the line or over it: stopped as before', async () => {
    expect(await spendCapStatus('u', { capEur: 10, spent: spent(14), underPace: no })).toMatchObject({ exceeded: true, capEur: 10 })
  })

  it('under the cap the pace is not even read', async () => {
    const pace = vi.fn(yes)
    expect((await spendCapStatus('u', { capEur: 10, spent: spent(3), underPace: pace })).exceeded).toBe(false)
    expect(pace).not.toHaveBeenCalled()
  })
})

describe("Mimo's cap (advisorBudgetStatus)", () => {
  /** A user with `eur` of Mimo spent this month and no household cap. */
  const dbWith = (eur: number) => ({
    select: () => ({
      from: () => ({
        where: () => ({ limit: async () => [{ key: currentMonthKey(), micros: Math.round(eur * 1_000_000) }] }),
        innerJoin: () => ({ where: () => ({ limit: async () => [] }) }),
      }),
    }),
  })
  const cap = Math.round(env.ADVISOR_MONTHLY_BUDGET_EUR * 1_000_000)
  const turn = 300_000 // 0,30 €

  it('over the cap but under the pace: not stopped, no notice on the next turn', async () => {
    const s = await advisorBudgetStatus('u', dbWith(env.ADVISOR_MONTHLY_BUDGET_EUR + 3) as any, { underPace: yes })
    expect(s).toMatchObject({ exceeded: false, budgetMicros: NO_CAP_MICROS })
    expect(reachesCap(s.spentMicros, turn, s.budgetMicros)).toBe(false)
  })

  it('close to the cap and under the pace: no «te queda poco» and no cap notice', async () => {
    const s = await advisorBudgetStatus('u', dbWith(env.ADVISOR_MONTHLY_BUDGET_EUR * 0.79) as any, { underPace: yes })
    expect(s.exceeded).toBe(false)
    expect(crossesBudgetWarning(s.spentMicros, turn, s.budgetMicros)).toBe(false)
    expect(reachesCap(s.spentMicros, turn, s.budgetMicros)).toBe(false)
  })

  it('with the month on the line or over it the cap is back: stopped, and the warning at 80 %', async () => {
    const over = await advisorBudgetStatus('u', dbWith(env.ADVISOR_MONTHLY_BUDGET_EUR + 3) as any, { underPace: no })
    expect(over).toMatchObject({ exceeded: true, budgetMicros: cap })
    const near = await advisorBudgetStatus('u', dbWith(env.ADVISOR_MONTHLY_BUDGET_EUR * 0.79) as any, { underPace: no })
    expect(near).toMatchObject({ exceeded: false, budgetMicros: cap })
    expect(crossesBudgetWarning(near.spentMicros, turn, near.budgetMicros)).toBe(true)
  })

  it('far from the cap the pace is not even read', async () => {
    const pace = vi.fn(yes)
    const s = await advisorBudgetStatus('u', dbWith(1) as any, { underPace: pace })
    expect(s).toMatchObject({ exceeded: false, budgetMicros: cap })
    expect(pace).not.toHaveBeenCalled()
  })
})

describe('loadApiPace: the block of /admin/metrics', () => {
  it('says the month, the budget, the line, the spend and whether we are under', async () => {
    env.API_MONTHLY_BUDGET_EUR = 184
    const block = await loadApiPace({ now: at('2026-12-10T12:00:00Z'), spent: spent(12.346) })
    expect(block).toEqual({ mes: '2026-12', presupuestoEur: 184, lineaEur: 59.35, gastadoEur: 12.35, porDebajo: true })
  })

  it('rule off: nothing is «under»', async () => {
    env.API_MONTHLY_BUDGET_EUR = 0
    const block = await loadApiPace({ now: at('2026-12-10T12:00:00Z'), spent: spent(12) })
    expect(block).toMatchObject({ presupuestoEur: 0, lineaEur: 0, porDebajo: false })
  })
})
