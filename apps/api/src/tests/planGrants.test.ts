/**
 * «Plazas regaladas» (11-dic, specs/billing.md): 45 seats of Esencial for
 * 3 months without Stripe. Access with a seat (never Gratis, no 402; Stripe
 * wins), the default dates, the cap of 45, the admin routes and the daily
 * rotation at 21 days without real use (with and without use).
 */
import express, { type RequestHandler } from 'express'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { afterAll, describe, expect, it } from 'vitest'
import {
  GRANT_MONTHS,
  PLAN_GRANT_IDLE_DAYS,
  PLAN_GRANT_SEATS,
  grantDefaultStart,
  grantEndsAt,
  grantLastDayLabel,
  grantSummary,
  isGrantActive,
} from '@ona/shared'
import { accessForUser, isOnFreePlan, type AccessFacts } from '../services/accountAccess.js'
import { billingStateFor } from '../services/billing.js'
import {
  FREED_IDLE_REASON,
  grantDates,
  grantRefusal,
  idleDays,
  isGrantEndNoticeDue,
  rotatePlanGrants,
  shouldFreeGrant,
  type GrantListItem,
  type GrantRow,
  type RotationDeps,
} from '../services/planGrants.js'
import { createPlanGrantsRouter, type PlanGrantsDeps } from '../routes/planGrants.js'
import type { EmailMessage } from '../services/email.js'
import { PASSIVE_USAGE_EVENTS, USAGE_EVENTS } from '../services/usageEvents.js'

const DAY = 86_400_000
const BETA_HOUSEHOLD = new Date('2026-10-01T10:00:00Z')
/** 29 December 2026, 00:00 Madrid: the end of the beta's trial. */
const BETA_TRIAL_END = new Date('2026-12-28T23:00:00Z')
const AFTER_TRIAL = new Date('2027-01-20T10:00:00Z')

function grant(over: Partial<GrantListItem> = {}): GrantListItem {
  const startsAt = over.startsAt ?? BETA_TRIAL_END
  return {
    id: 'g1',
    householdId: 'h1',
    plan: 'esencial',
    startsAt,
    endsAt: grantEndsAt(startsAt),
    note: 'creadora',
    createdAt: new Date('2026-12-11T10:00:00Z'),
    revokedAt: null,
    revokedReason: null,
    endNoticeAt: null,
    householdName: 'Casa de prueba',
    ownerEmail: 'titular@example.com',
    lastRealUseAt: null,
    ...over,
  }
}

describe('dates by default', () => {
  it('a beta household: from 29 December (end of its trial) for 3 months; the last day is 28 March', () => {
    const start = grantDefaultStart(BETA_HOUSEHOLD, new Date('2026-12-11T10:00:00Z'))
    expect(start).toEqual(BETA_TRIAL_END)
    const end = grantEndsAt(start)
    expect(GRANT_MONTHS).toBe(3)
    // 29 March 2027, 00:00 Madrid (summer time from 28 March).
    expect(end).toEqual(new Date('2027-03-28T22:00:00Z'))
    expect(grantLastDayLabel(end.toISOString())).toBe('28 de marzo de 2027')
  })

  it('the trial already over: from now', () => {
    expect(grantDefaultStart(BETA_HOUSEHOLD, AFTER_TRIAL)).toEqual(AFTER_TRIAL)
    expect(grantDates({ householdCreatedAt: BETA_HOUSEHOLD, now: AFTER_TRIAL })).toEqual({
      startsAt: AFTER_TRIAL,
      endsAt: new Date('2027-04-19T22:00:00Z'),
    })
  })

  it('a creator household (28 days): from the end of its longer trial', () => {
    expect(grantDefaultStart(BETA_HOUSEHOLD, new Date('2026-12-11T10:00:00Z'), 28)).toEqual(new Date('2027-01-11T23:00:00Z'))
  })

  it('the admin can choose the start; a month without that day ends on its last day', () => {
    const chosen = new Date('2026-11-29T23:00:00Z') // 30 November, Madrid
    expect(grantDates({ householdCreatedAt: BETA_HOUSEHOLD, now: AFTER_TRIAL, startsAt: chosen }).startsAt).toEqual(chosen)
    expect(grantEndsAt(chosen)).toEqual(new Date('2027-02-27T23:00:00Z')) // 28 February 00:00 Madrid
  })
})

describe('access with a seat', () => {
  const facts = (over: Partial<AccessFacts> = {}): AccessFacts => ({ householdCreatedAt: BETA_HOUSEHOLD, latestStatus: null, ...over })
  const active = { startsAt: BETA_TRIAL_END, endsAt: grantEndsAt(BETA_TRIAL_END) }

  it('after the trial, an active seat is a plan: subscribed, never Gratis (so no 402)', async () => {
    expect((await accessForUser('u', AFTER_TRIAL, async () => facts())).state).toBe('gratis')
    expect((await accessForUser('u', AFTER_TRIAL, async () => facts({ grant: active }))).state).toBe('subscribed')
    expect(await isOnFreePlan('u', AFTER_TRIAL, async () => facts({ grant: active }))).toBe(false)
  })

  it('a revoked, finished or not yet started seat gives nothing', async () => {
    const at = (g: AccessFacts['grant']) => accessForUser('u', AFTER_TRIAL, async () => facts({ grant: g }))
    expect((await at({ ...active, revokedAt: new Date('2027-01-10T10:00:00Z') })).state).toBe('gratis')
    expect((await at({ startsAt: new Date('2026-09-01T10:00:00Z'), endsAt: new Date('2026-12-01T10:00:00Z') })).state).toBe('gratis')
    expect((await at({ startsAt: new Date('2027-02-01T10:00:00Z'), endsAt: new Date('2027-05-01T10:00:00Z') })).state).toBe('gratis')
  })

  it('nothing changes during the beta', async () => {
    expect((await accessForUser('u', new Date('2026-12-11T10:00:00Z'), async () => facts({ grant: active }))).state).toBe('beta')
  })

  it('GET /billing: Esencial · regalado, no founder offer; a paid Stripe subscription wins', () => {
    const g = { plan: 'esencial' as const, ...active }
    const s = billingStateFor(null, { enabled: true, canManage: true, now: AFTER_TRIAL, householdCreatedAt: BETA_HOUSEHOLD, grant: g })
    expect(s.access.state).toBe('subscribed')
    expect(s.grant).toEqual({ plan: 'esencial', startsAt: active.startsAt.toISOString(), endsAt: active.endsAt.toISOString() })
    expect(s.founder.offer).toBe(false)
    expect(grantSummary(s.grant!)).toEqual({
      hub: 'Esencial · regalado',
      badge: 'Regalado',
      line: 'Tienes Esencial gratis hasta el 28 de marzo de 2027, un regalo de Mimoia. No hace falta tarjeta; si quieres seguir después, te avisamos antes.',
    })
    // In the trial, waiting to start: still the trial, and the seat shows.
    const waiting = billingStateFor(null, { enabled: true, canManage: true, now: new Date('2026-12-20T10:00:00Z'), householdCreatedAt: BETA_HOUSEHOLD, grant: g })
    expect(waiting.access.state).toBe('trial')
    expect(waiting.grant).not.toBeNull()
    expect(waiting.founder.offer).toBe(false)
    const stripe = billingStateFor(
      {
        householdId: 'h1',
        userId: 'u',
        stripeCustomerId: 'cus_1',
        stripeSubscriptionId: 'sub_1',
        plan: 'plus',
        period: 'mensual',
        status: 'active',
        currentPeriodEnd: new Date('2027-02-20T10:00:00Z'),
        trialEnd: null,
        cancelAtPeriodEnd: false,
        canceledAt: null,
      } as never,
      { enabled: true, canManage: true, now: AFTER_TRIAL, householdCreatedAt: BETA_HOUSEHOLD, grant: g },
    )
    expect(stripe.subscription?.plan).toBe('plus')
    expect(stripe.grant).toBeNull()
  })

  it('isGrantActive: start included, end excluded', () => {
    expect(isGrantActive(active, BETA_TRIAL_END)).toBe(true)
    expect(isGrantActive(active, new Date(BETA_TRIAL_END.getTime() - 1))).toBe(false)
    expect(isGrantActive(active, active.endsAt)).toBe(false)
  })
})

describe('cap of 45', () => {
  const dates = { startsAt: BETA_TRIAL_END, endsAt: grantEndsAt(BETA_TRIAL_END), now: new Date('2026-12-11T10:00:00Z') }
  it('the 46th is refused; one per household', () => {
    expect(PLAN_GRANT_SEATS).toBe(45)
    expect(grantRefusal({ liveSeats: 44, householdHasLive: false, ...dates })).toBeNull()
    expect(grantRefusal({ liveSeats: 45, householdHasLive: false, ...dates })).toBe('SEATS_FULL')
    expect(grantRefusal({ liveSeats: 3, householdHasLive: true, ...dates })).toBe('ALREADY_GRANTED')
    expect(grantRefusal({ liveSeats: 3, householdHasLive: false, ...dates, startsAt: new Date('2026-01-01'), endsAt: new Date('2026-04-01') })).toBe('BAD_DATES')
  })
})

// ─── Admin routes ────────────────────────────────────────────

const servers: Server[] = []
afterAll(() => {
  for (const s of servers) {
    s.closeAllConnections()
    s.close()
  }
})

const fakeAdmin: RequestHandler = (req, res, next) => {
  if (req.get('x-admin') !== 'yes') return void res.status(403).json({ error: 'forbidden' })
  ;(req as unknown as { userId: string }).userId = '00000000-0000-4000-8000-000000000001'
  next()
}

async function adminApp(over: Partial<PlanGrantsDeps> = {}) {
  const created: Array<Parameters<PlanGrantsDeps['create']>[0]> = []
  const audits: unknown[] = []
  const events: string[] = []
  const a = express()
  a.use(express.json())
  a.use(
    createPlanGrantsRouter({
      adminAuth: [fakeAdmin],
      now: () => new Date('2026-12-11T10:00:00Z'),
      list: async () => [grant({ lastRealUseAt: new Date('2026-12-10T10:00:00Z') })],
      findHousehold: async (q) => (q.email === 'titular@example.com' ? { householdId: 'h1', createdAt: BETA_HOUSEHOLD, trialDays: 14 } : null),
      create: async (i) => {
        created.push(i)
        return { ok: true, grant: { ...grant(), startsAt: i.startsAt, endsAt: i.endsAt, note: i.note } }
      },
      revoke: async (id) => (id === '00000000-0000-4000-8000-0000000000aa' ? grant() : null),
      audit: async (r) => void audits.push(r),
      track: (name) => void events.push(name),
      ...over,
    }),
  )
  const server = await new Promise<Server>((resolve) => {
    const s = a.listen(0, '127.0.0.1', () => resolve(s))
  })
  servers.push(server)
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const call = (method: string, path: string, body?: unknown, admin = true) =>
    fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', ...(admin ? { 'x-admin': 'yes' } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  return { call, created, audits, events }
}

describe('admin routes', () => {
  it('admins only', async () => {
    const { call } = await adminApp()
    expect((await call('GET', '/admin/plan-grants', undefined, false)).status).toBe(403)
  })

  it('GET: «N de 45 en uso» and each seat with its days without use', async () => {
    const { call } = await adminApp()
    const body = await (await call('GET', '/admin/plan-grants')).json()
    expect(body).toMatchObject({ seats: 45, inUse: 1 })
    expect(body.grants[0]).toMatchObject({ householdName: 'Casa de prueba', ownerEmail: 'titular@example.com', plan: 'esencial', note: 'creadora', active: false, idleDays: null })
  })

  it('POST: by the owner’s email, starting when its trial ends, 3 months; audited and counted', async () => {
    const { call, created, audits, events } = await adminApp()
    const r = await call('POST', '/admin/plan-grants', { email: 'titular@example.com', note: 'creadora' })
    expect(r.status).toBe(201)
    expect(created[0]).toMatchObject({ householdId: 'h1', startsAt: BETA_TRIAL_END, endsAt: new Date('2027-03-28T22:00:00Z'), note: 'creadora' })
    expect(audits[0]).toMatchObject({ action: 'plan_grant.give', targetType: 'household', targetId: 'h1' })
    expect(events).toEqual(['plan_grant_given'])
  })

  it('POST: the admin’s start date wins', async () => {
    const { call, created } = await adminApp()
    await call('POST', '/admin/plan-grants', { email: 'titular@example.com', note: 'usa mucho', startsAt: '2026-12-15T00:00:00+01:00' })
    expect(created[0].startsAt).toEqual(new Date('2026-12-14T23:00:00Z'))
    expect(created[0].endsAt).toEqual(new Date('2027-03-14T23:00:00Z'))
  })

  it('POST: Plus and a later end for our own households (PRO-1594); Esencial by default; an unknown plan is 400', async () => {
    const { call, created } = await adminApp()
    const r = await call('POST', '/admin/plan-grants', { email: 'titular@example.com', note: 'casa de Miguel', plan: 'plus', endsAt: '2036-12-31T00:00:00+01:00' })
    expect(r.status).toBe(201)
    expect(created[0]).toMatchObject({ plan: 'plus', startsAt: BETA_TRIAL_END, endsAt: new Date('2036-12-30T23:00:00Z') })
    await call('POST', '/admin/plan-grants', { email: 'titular@example.com', note: 'creadora' })
    expect(created[1].plan).toBeUndefined()
    expect((await call('POST', '/admin/plan-grants', { email: 'titular@example.com', note: 'x', plan: 'oro' })).status).toBe(400)
  })

  it('POST: 409 with a clear message when the 45 are given; 404 unknown email; 400 without a reason', async () => {
    const full = await adminApp({ create: async () => ({ ok: false, code: 'SEATS_FULL', liveSeats: 45 }) })
    const r = await full.call('POST', '/admin/plan-grants', { email: 'titular@example.com', note: 'creadora' })
    expect(r.status).toBe(409)
    expect(await r.json()).toEqual({ error: 'Ya están las 45 plazas repartidas. Quita una antes de regalar otra.', code: 'SEATS_FULL' })
    const twice = await adminApp({ create: async () => ({ ok: false, code: 'ALREADY_GRANTED', liveSeats: 3 }) })
    expect((await twice.call('POST', '/admin/plan-grants', { email: 'titular@example.com', note: 'x' })).status).toBe(409)
    const { call } = await adminApp()
    expect((await call('POST', '/admin/plan-grants', { email: 'nadie@example.com', note: 'creadora' })).status).toBe(404)
    expect((await call('POST', '/admin/plan-grants', { email: 'titular@example.com' })).status).toBe(400)
  })

  it('revoke: 200 once, 404 otherwise', async () => {
    const { call, audits, events } = await adminApp()
    expect((await call('POST', '/admin/plan-grants/00000000-0000-4000-8000-0000000000aa/revoke', {})).status).toBe(200)
    expect(audits[0]).toMatchObject({ action: 'plan_grant.revoke' })
    expect(events).toEqual(['plan_grant_freed'])
    expect((await call('POST', '/admin/plan-grants/00000000-0000-4000-8000-0000000000bb/revoke', {})).status).toBe(404)
    expect((await call('POST', '/admin/plan-grants/nope/revoke', {})).status).toBe(404)
  })
})

// ─── The daily rotation ──────────────────────────────────────

function rotationDeps(grants: GrantListItem[], over: Partial<RotationDeps> = {}) {
  const sent: EmailMessage[] = []
  const revoked: Array<{ id: string; reason: string }> = []
  const tracked: string[] = []
  const notices = new Set<string>()
  const deps: RotationDeps = {
    list: async () => grants,
    revoke: async (id, reason) => {
      revoked.push({ id, reason })
      return grants.find((g) => g.id === id) ?? null
    },
    claimEndNotice: async (id) => (notices.has(id) ? false : (notices.add(id), true)),
    unclaimEndNotice: async (id) => void notices.delete(id),
    sendEmail: async (m) => (sent.push(m), { status: 'sent', id: 'e1' }),
    track: (name) => void tracked.push(name),
    adminEmails: ['admin@example.com'],
    publicUrl: 'https://mimoia.com',
    ...over,
  }
  return { deps, sent, revoked, tracked, notices }
}

describe('rotation: 21 days without real use frees the seat', () => {
  const started = new Date('2027-01-01T09:00:00Z')

  it('21 days without use → freed, «sin uso 21 días», and the admins get the email', async () => {
    const now = new Date(started.getTime() + PLAN_GRANT_IDLE_DAYS * DAY + 60_000)
    const g = grant({ startsAt: started, lastRealUseAt: new Date('2026-12-20T10:00:00Z') })
    const others = Array.from({ length: 4 }, (_, k) => grant({ id: `o${k}`, householdId: `h${k + 2}`, startsAt: started, lastRealUseAt: now }))
    const { deps, sent, revoked, tracked } = rotationDeps([g, ...others])
    expect(await rotatePlanGrants(now, deps)).toEqual({ freed: 1, endNotices: 0 })
    expect(revoked).toEqual([{ id: 'g1', reason: FREED_IDLE_REASON }])
    expect(FREED_IDLE_REASON).toBe('sin uso 21 días')
    expect(tracked).toEqual(['plan_grant_freed'])
    expect(sent).toHaveLength(1)
    expect(sent[0].to).toBe('admin@example.com')
    expect(sent[0].subject).toBe('Plaza libre: Casa de prueba')
    expect(sent[0].text).toContain(`Plaza libre: Casa de prueba (titular@example.com) llevaba 21 días sin usar Mimoia. Quedan ${PLAN_GRANT_SEATS - 4} plazas libres.`)
  })

  it('with real use in the last 21 days → kept', async () => {
    const now = new Date(started.getTime() + 40 * DAY)
    const g = grant({ startsAt: started, lastRealUseAt: new Date(now.getTime() - 5 * DAY) })
    const { deps, revoked, sent } = rotationDeps([g])
    expect(await rotatePlanGrants(now, deps)).toEqual({ freed: 0, endNotices: 0 })
    expect(revoked).toEqual([])
    expect(sent).toEqual([])
  })

  it('counted from the seat’s start: 20 days after starting it stays, even with no use ever; a seat not started yet is never freed', () => {
    const g = grant({ startsAt: started, lastRealUseAt: null })
    expect(shouldFreeGrant(g, null, new Date(started.getTime() + 20 * DAY))).toBe(false)
    expect(shouldFreeGrant(g, null, new Date(started.getTime() + 21 * DAY))).toBe(true)
    expect(idleDays(g, new Date('2026-10-01T10:00:00Z'), new Date(started.getTime() + 3 * DAY))).toBe(3)
    const waiting = grant({ startsAt: new Date('2027-03-01T00:00:00Z') })
    expect(shouldFreeGrant(waiting, null, new Date('2027-02-28T00:00:00Z'))).toBe(false)
  })

  it('what counts as real use: the passive events (and the seats themselves) don’t', () => {
    for (const e of ['autoplan_generated', 'notifications_off', 'alerts_changed', 'plan_grant_given', 'plan_grant_freed']) {
      expect(PASSIVE_USAGE_EVENTS.has(e)).toBe(true)
    }
    expect((USAGE_EVENTS as readonly string[]).includes('plan_grant_given')).toBe(true)
    expect(PASSIVE_USAGE_EVENTS.has('menu_generated')).toBe(false)
  })
})

describe('«te avisamos antes»: the owner hears it 7 days before the end, once', () => {
  it('sends once; a skipped send (no Resend key) is retried another day', async () => {
    const g = grant({ startsAt: new Date('2027-01-01T09:00:00Z'), lastRealUseAt: new Date('2027-03-25T10:00:00Z') })
    const now = new Date(g.endsAt.getTime() - 6 * DAY)
    expect(isGrantEndNoticeDue(g as GrantRow, now)).toBe(true)
    expect(isGrantEndNoticeDue(g as GrantRow, new Date(g.endsAt.getTime() - 9 * DAY))).toBe(false)
    const { deps, sent } = rotationDeps([g])
    expect(await rotatePlanGrants(now, deps)).toEqual({ freed: 0, endNotices: 1 })
    expect(sent[0]).toMatchObject({ to: 'titular@example.com', subject: 'Tu Esencial regalado acaba el 31 de marzo de 2027' })
    expect(sent[0].text).toContain('pasas al plan Gratis')
    expect((await rotatePlanGrants(now, deps)).endNotices).toBe(0)

    const skipped = rotationDeps([g], { sendEmail: async () => ({ status: 'skipped', reason: 'not_configured' }) })
    await rotatePlanGrants(now, skipped.deps)
    expect(skipped.notices.size).toBe(0)
  })
})
