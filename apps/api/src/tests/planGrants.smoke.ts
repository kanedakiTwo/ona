/**
 * Smoke (real API + Postgres) for «Plazas regaladas» (11-dic, specs/billing.md):
 *   - a seat is written with its dates; a second one for the same household is refused;
 *   - the account check and `householdPlan` read it (Esencial, source grant);
 *   - the cap counts every live seat: with 15 live, the next is SEATS_FULL;
 *   - the admin list reads the last real use (a message to Mimo) and ignores passive events;
 *   - revoking frees it.
 *
 *   API_URL=… DATABASE_URL=… pnpm --filter @ona/api exec vitest run src/tests/planGrants.smoke.ts
 */
import { describe, expect, it } from 'vitest'
import { eq, sql } from 'drizzle-orm'
import { PLAN_GRANT_SEATS, TRIAL_DAYS, TRIAL_ENDING_NOTICE_DAYS, grantEndsAt } from '@ona/shared'
import { API_URL, reachable } from './smokeEnv.js'
import { db } from '../db/connection.js'
import { users } from '../db/schema.js'
import { loadAccessFacts } from '../services/accountAccess.js'
import { createDbTrialEmailRepo } from '../services/trialEmails.js'
import { createDbOfferRepo } from '../services/founderOffer.js'
import { createGrant, householdPlan, listLiveGrants, liveGrantFor, revokeGrant } from '../services/planGrants.js'
import { loadRefinerCandidate } from '../services/profile/refiner.js'

const tag = `pg${Date.now()}${Math.random().toString(36).slice(2, 6)}`
const DAY = 24 * 60 * 60 * 1000

async function register(suffix: string) {
  const name = `${tag}${suffix}`
  const r = await fetch(`${API_URL}/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: name, email: `${name}@test.local`, password: 'e2epass123', ageConfirmed: true }),
  })
  const body = await r.json()
  expect(r.status, JSON.stringify(body)).toBe(201)
  const [u] = await db.select({ householdId: users.primaryHouseholdId }).from(users).where(eq(users.id, body.user.id))
  return { userId: body.user.id as string, householdId: u.householdId! }
}

describe.skipIf(!reachable)('plazas regaladas', () => {
  it('give, read, cap, last real use and revoke', async () => {
    const a = await register('a')
    const b = await register('b')
    const now = new Date()
    const startsAt = new Date(now.getTime() - DAY)
    const endsAt = grantEndsAt(startsAt)

    const first = await createGrant({ householdId: a.householdId, startsAt, endsAt, note: 'creadora', grantedBy: a.userId, now })
    expect(first.ok).toBe(true)
    const again = await createGrant({ householdId: a.householdId, startsAt, endsAt, note: 'otra', grantedBy: a.userId, now })
    expect(again).toMatchObject({ ok: false, code: 'ALREADY_GRANTED' })

    const facts = await loadAccessFacts(a.userId)
    expect(facts?.grant?.endsAt.toISOString()).toBe(endsAt.toISOString())
    expect(await householdPlan(a.householdId, now)).toEqual({ plan: 'esencial', source: 'grant' })
    expect(await householdPlan(b.householdId, now)).toBeNull()
    // The ficha's refiner reads a started seat as a subscription (after the beta it skips households without one).
    expect((await loadRefinerCandidate(a.householdId))?.subscriptionStatus).toBe('active')
    expect((await loadRefinerCandidate(b.householdId))?.subscriptionStatus).toBeNull()

    // Last real use: a later passive event doesn't move it, a later message to Mimo does
    // (signing up already counts as use).
    const lastUse = async () => (await listLiveGrants()).find((g) => g.householdId === a.householdId)?.lastRealUseAt ?? null
    const signup = await lastUse()
    await db.execute(sql`INSERT INTO usage_events (user_id, household_id, name, created_at) VALUES (${a.userId}::uuid, ${a.householdId}::uuid, 'autoplan_generated', now() + interval '1 minute')`)
    expect(await lastUse()).toEqual(signup)
    await db.execute(sql`INSERT INTO chat_messages (user_id, household_id, role, body, created_at) VALUES (${a.userId}::uuid, ${a.householdId}::uuid, 'user', 'hola', now() + interval '2 minutes')`)
    expect((await lastUse())!.getTime()).toBeGreaterThan(signup?.getTime() ?? 0)
    const after = (await listLiveGrants()).find((g) => g.householdId === a.householdId)
    expect(after?.ownerEmail).toBe(`${tag}a@test.local`)

    // The cap counts every live seat: fill up to 15 (rows straight in), then b is refused.
    const live = (await listLiveGrants()).length
    const fillers: string[] = []
    for (let k = live; k < PLAN_GRANT_SEATS; k++) {
      const r = await db.execute(sql`
        INSERT INTO plan_grants (household_id, starts_at, ends_at, note)
        VALUES (${a.householdId}::uuid, ${startsAt.toISOString()}::timestamptz, ${endsAt.toISOString()}::timestamptz, 'relleno smoke')
        RETURNING id`)
      fillers.push(String((r.rows[0] as { id: string }).id))
    }
    const full = await createGrant({ householdId: b.householdId, startsAt, endsAt, note: 'usa mucho', grantedBy: a.userId, now })
    expect(full).toMatchObject({ ok: false, code: 'SEATS_FULL' })
    for (const id of fillers) await revokeGrant(id, 'smoke', now)
    const ok = await createGrant({ householdId: b.householdId, startsAt, endsAt, note: 'usa mucho', grantedBy: a.userId, now })
    expect(ok.ok).toBe(true)

    // The trial-ending email and the founder offer leave out a household with a live seat (the SQL runs).
    const c = await register('c')
<<<<<<< f47606b5c97c4d58399fe32883006f94d50c5825
    // The last days of c's trial, counted from today (a fixed 27 December left out
    // a household created after the 16th at 10:00 UTC).
    const lastTrialDays = new Date(Date.now() + (TRIAL_DAYS - TRIAL_ENDING_NOTICE_DAYS) * DAY)
=======
    // 12 days after c's sign-up: inside the trial-ending window (it was a fixed
    // 2026-12-27, which stopped matching anyone who signed up after 2026-12-16 10:00 UTC).
    const lastTrialDays = new Date(Date.now() + 12 * DAY)
>>>>>>> 78e78bb128e87a70607dc603a59e23945dc54fe3
    const trialIds = (await createDbTrialEmailRepo().listCandidates(lastTrialDays)).map((x) => x.householdId)
    const offerIds = (await createDbOfferRepo().listCandidates(lastTrialDays)).map((x) => x.householdId)
    expect(trialIds).toContain(c.householdId)
    expect(trialIds).not.toContain(b.householdId)
    expect(offerIds).toContain(c.householdId)
    expect(offerIds).not.toContain(b.householdId)

    // Revoke: once.
    if (!first.ok || !ok.ok) throw new Error('unreachable')
    expect(await revokeGrant(first.grant.id, 'quitada por admin', now)).not.toBeNull()
    expect(await revokeGrant(first.grant.id, 'quitada por admin', now)).toBeNull()
    expect(await liveGrantFor(a.householdId)).toBeNull()
    await revokeGrant(ok.grant.id, 'smoke', now)
  })
})
