/**
 * Smoke (real API + Postgres) for D-1040, the month's API budget as a pace
 * line (services/spendPace.ts):
 *   - the month's total counts every Anthropic row of the Madrid month, of
 *     users and of the system, and nothing else;
 *   - someone over both caps is stopped with the rule off and not stopped
 *     while the month is under its pace.
 *
 * The API these smokes talk to runs with the rule off (API_MONTHLY_BUDGET_EUR=0
 * in CI and scripts/test-smoke.sh), so the rule is turned on here, in-process.
 *
 *   API_URL=… DATABASE_URL=… pnpm --filter @ona/api exec vitest run src/tests/spendPace.smoke.ts
 */
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { API_URL, reachable } from './smokeEnv.js'
import { env } from '../config/env.js'
import { db } from '../db/connection.js'
import { costEvents, users } from '../db/schema.js'
import { advisorBudgetStatus, currentMonthKey } from '../services/advisorBudget.js'
import { spendCapStatus } from '../services/spendCap.js'
import { NO_CAP_MICROS, monthAnthropicSpendEur } from '../services/spendPace.js'

const tag = `pace${Date.now()}${Math.random().toString(36).slice(2, 6)}`
const original = env.API_MONTHLY_BUDGET_EUR

async function register() {
  const r = await fetch(`${API_URL}/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: tag, email: `${tag}@test.local`, password: 'e2epass123', ageConfirmed: true }),
  })
  const body = await r.json()
  expect(r.status, JSON.stringify(body)).toBe(201)
  // Correo comprobado: the pace lifts a confirmed account's cap only.
  await db.update(users).set({ emailConfirmedAt: new Date() }).where(eq(users.id, body.user.id))
  return body.user.id as string
}

afterEach(() => { env.API_MONTHLY_BUDGET_EUR = original })
afterAll(async () => { if (reachable) await db.delete(costEvents).where(eq(costEvents.model, tag)) })

describe.skipIf(!reachable)('the month under its pace (D-1040)', () => {
  it('the month total: every Anthropic row since the 1st in Madrid, users and system, nothing else', async () => {
    // A month nobody else writes in, so other smokes can't move the sum.
    const now = new Date('2099-03-15T12:00:00Z')
    const userId = await register()
    const before = await monthAnthropicSpendEur(now)
    const row = (over: Partial<typeof costEvents.$inferInsert>) => ({ feature: 'assistant_chat', provider: 'anthropic', model: tag, ...over })
    await db.insert(costEvents).values([
      row({ userId, costMicros: 2_000_000, createdAt: new Date('2099-03-10T10:00:00Z') }),
      row({ userId: null, feature: 'whatsapp_review', costMicros: 1_000_000, createdAt: new Date('2099-03-01T00:30:00Z') }),
      row({ userId, provider: 'aikit', feature: 'recipe_image', costMicros: 5_000_000, createdAt: new Date('2099-03-10T10:00:00Z') }),
      // 22:30 UTC on 28-feb is still February in Madrid.
      row({ userId, costMicros: 7_000_000, createdAt: new Date('2099-02-28T22:30:00Z') }),
    ])
    expect((await monthAnthropicSpendEur(now)) - before).toBeCloseTo(3, 6)
  })

  it('over both caps: stopped with the rule off, not stopped while the month is under its pace', async () => {
    const userId = await register().catch(async () => {
      // Same tag already registered by the first test: read it back.
      const [u] = await db.select({ id: users.id }).from(users).where(eq(users.username, tag)).limit(1)
      return u.id
    })
    const cap = env.USER_MONTHLY_SPEND_CAP_EUR
    await db.insert(costEvents).values({ userId, feature: 'assistant_chat', provider: 'anthropic', model: tag, costMicros: Math.round((cap + 40) * 1_000_000) })
    await db.update(users).set({ advisorSpendMicros: 999_000_000, advisorSpendMonthKey: currentMonthKey() }).where(eq(users.id, userId))

    env.API_MONTHLY_BUDGET_EUR = 0
    expect(await spendCapStatus(userId)).toMatchObject({ exceeded: true, capEur: cap })
    expect(await advisorBudgetStatus(userId)).toMatchObject({ exceeded: true })

    // A budget no smoke's ledger rows can reach: the month is under its pace.
    env.API_MONTHLY_BUDGET_EUR = 1e12
    expect(await spendCapStatus(userId)).toMatchObject({ exceeded: false, capEur: cap })
    expect(await advisorBudgetStatus(userId)).toMatchObject({ exceeded: false, budgetMicros: NO_CAP_MICROS })
  })
})
