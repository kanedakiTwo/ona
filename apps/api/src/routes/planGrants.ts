/**
 * «Plazas regaladas», admin side (11-dic, specs/billing.md). Admin JWT; every
 * change lands in `admin_audit_log`.
 *
 *   GET  /admin/plan-grants              live seats (active or waiting) + «N de 45 en uso»
 *   POST /admin/plan-grants              { email | householdId, note, startsAt? } → 201; 404 no household;
 *                                        409 SEATS_FULL (15 live) or ALREADY_GRANTED (one per household)
 *   POST /admin/plan-grants/:id/revoke   «Quitar»: revoked now (404 if not live)
 */
import { Router, type RequestHandler, type Response } from 'express'
import { z } from 'zod'
import { PLAN_GRANT_SEATS, PLAN_KEYS } from '@ona/shared'
import { authMiddleware, requireAdmin, type AuthRequest } from '../middleware/auth.js'
import { record, type AuditRecord } from '../services/auditLog.js'
import {
  REVOKED_BY_ADMIN_REASON,
  createGrant,
  findGrantHousehold,
  grantDates,
  idleDays,
  listLiveGrants,
  revokeGrant,
  type CreateGrantResult,
  type GrantListItem,
  type GrantRow,
} from '../services/planGrants.js'
import { trackEvent } from '../services/usageEvents.js'

export interface PlanGrantsDeps {
  adminAuth: RequestHandler[]
  now: () => Date
  list: () => Promise<GrantListItem[]>
  findHousehold: typeof findGrantHousehold
  create: (i: Parameters<typeof createGrant>[0]) => Promise<CreateGrantResult>
  revoke: (id: string, reason: string, at: Date) => Promise<GrantRow | null>
  audit: (r: AuditRecord) => Promise<unknown>
  track: (name: 'plan_grant_given' | 'plan_grant_freed', householdId: string) => void
}

const createSchema = z
  .object({
    email: z.string().trim().email().max(320).optional(),
    householdId: z.string().uuid().optional(),
    note: z.string().trim().min(1).max(200),
    startsAt: z.string().datetime({ offset: true }).nullish(),
    // PRO-1594: Esencial by default; Plus and a later end for our own households.
    plan: z.enum(PLAN_KEYS).optional(),
    endsAt: z.string().datetime({ offset: true }).nullish(),
  })
  .refine((b) => !!b.email || !!b.householdId, { message: 'email o householdId' })

const uuid = z.string().uuid()

const REFUSALS = {
  SEATS_FULL: `Ya están las ${PLAN_GRANT_SEATS} plazas repartidas. Quita una antes de regalar otra.`,
  ALREADY_GRANTED: 'Ese hogar ya tiene una plaza regalada.',
  BAD_DATES: 'Esa fecha de inicio no vale: la plaza acabaría antes de hoy.',
} as const

export function view(g: GrantListItem, now: Date) {
  return {
    id: g.id,
    householdId: g.householdId,
    householdName: g.householdName,
    ownerEmail: g.ownerEmail,
    plan: g.plan,
    startsAt: g.startsAt.toISOString(),
    endsAt: g.endsAt.toISOString(),
    note: g.note,
    active: g.startsAt.getTime() <= now.getTime(),
    lastRealUseAt: g.lastRealUseAt?.toISOString() ?? null,
    /** Days since the last real use, counted at most from the start (null while it hasn't started). */
    idleDays: g.startsAt.getTime() <= now.getTime() ? idleDays(g, g.lastRealUseAt, now) : null,
  }
}

export function createPlanGrantsRouter(overrides: Partial<PlanGrantsDeps> = {}): Router {
  const d: PlanGrantsDeps = {
    adminAuth: [authMiddleware as RequestHandler, requireAdmin as RequestHandler],
    now: () => new Date(),
    list: () => listLiveGrants(),
    findHousehold: (q) => findGrantHousehold(q),
    create: (i) => createGrant(i),
    revoke: (id, reason, at) => revokeGrant(id, reason, at),
    audit: (r) => record(r),
    track: (name, householdId) => trackEvent(name, { householdId, props: name === 'plan_grant_freed' ? { reason: 'admin' } : null }),
    ...overrides,
  }
  const router = Router()

  router.get('/admin/plan-grants', ...d.adminAuth, async (_req, res: Response) => {
    try {
      const now = d.now()
      const grants = await d.list()
      res.json({ seats: PLAN_GRANT_SEATS, inUse: grants.length, grants: grants.map((g) => view(g, now)) })
    } catch (err: any) {
      console.error('[plan-grants] list failed:', err?.message ?? err)
      res.status(500).json({ error: 'Internal server error' })
    }
  })

  router.post('/admin/plan-grants', ...d.adminAuth, async (req: AuthRequest, res: Response) => {
    const parsed = createSchema.safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({ error: 'Pon el correo del titular (o el hogar) y el motivo.', code: 'INVALID' })
      return
    }
    try {
      const now = d.now()
      const h = await d.findHousehold({ email: parsed.data.email, householdId: parsed.data.householdId })
      if (!h) {
        res.status(404).json({ error: 'No hay ningún hogar con ese correo.', code: 'NOT_FOUND' })
        return
      }
      const dates = grantDates({
        householdCreatedAt: h.createdAt,
        trialDays: h.trialDays,
        now,
        startsAt: parsed.data.startsAt ? new Date(parsed.data.startsAt) : null,
        endsAt: parsed.data.endsAt ? new Date(parsed.data.endsAt) : null,
      })
      const r = await d.create({ householdId: h.householdId, plan: parsed.data.plan, ...dates, note: parsed.data.note, grantedBy: req.userId!, now })
      if (!r.ok) {
        res.status(r.code === 'BAD_DATES' ? 400 : 409).json({ error: REFUSALS[r.code], code: r.code })
        return
      }
      await d.audit({
        adminId: req.userId!,
        action: 'plan_grant.give',
        targetType: 'household',
        targetId: h.householdId,
        payload: { grantId: r.grant.id, plan: r.grant.plan, startsAt: r.grant.startsAt, endsAt: r.grant.endsAt, note: r.grant.note },
      })
      d.track('plan_grant_given', h.householdId)
      res.status(201).json({
        id: r.grant.id,
        householdId: r.grant.householdId,
        plan: r.grant.plan,
        startsAt: r.grant.startsAt.toISOString(),
        endsAt: r.grant.endsAt.toISOString(),
        note: r.grant.note,
      })
    } catch (err: any) {
      console.error('[plan-grants] create failed:', err?.message ?? err)
      res.status(500).json({ error: 'Internal server error' })
    }
  })

  router.post('/admin/plan-grants/:id/revoke', ...d.adminAuth, async (req: AuthRequest, res: Response) => {
    if (!uuid.safeParse(req.params.id).success) {
      res.status(404).json({ error: 'Esa plaza no existe.', code: 'NOT_FOUND' })
      return
    }
    try {
      const g = await d.revoke(String(req.params.id), REVOKED_BY_ADMIN_REASON, d.now())
      if (!g) {
        res.status(404).json({ error: 'Esa plaza no existe o ya estaba quitada.', code: 'NOT_FOUND' })
        return
      }
      await d.audit({
        adminId: req.userId!,
        action: 'plan_grant.revoke',
        targetType: 'household',
        targetId: g.householdId,
        payload: { grantId: g.id, reason: REVOKED_BY_ADMIN_REASON },
      })
      d.track('plan_grant_freed', g.householdId)
      res.json({ revoked: true })
    } catch (err: any) {
      console.error('[plan-grants] revoke failed:', err?.message ?? err)
      res.status(500).json({ error: 'Internal server error' })
    }
  })

  return router
}

export default createPlanGrantsRouter()
