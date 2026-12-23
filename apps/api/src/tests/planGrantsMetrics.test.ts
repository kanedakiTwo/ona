/**
 * «Plazas regaladas» in GET /admin/metrics (`planGrants`): what the nightly
 * snapshot (data/metrics/latest.json) carries to the HQ brief — total, in use,
 * free and a short list (household id prefix, first and last day, days without
 * use). No names, emails or reasons. The database is a stub that answers the
 * live-seats query with fixed rows and every other one with none.
 */
import express from 'express'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { PgDialect } from 'drizzle-orm/pg-core'
import { PLAN_GRANT_SEATS } from '@ona/shared'

const DAY = 86_400_000
const NOW = Date.now()
const START = new Date(NOW - 10 * DAY)
const END = new Date('2027-03-29T22:00:00.000Z') // 30-mar 00:00 Madrid → last day 29-mar
const LATER = new Date(NOW + 5 * DAY)

vi.mock('../db/connection.js', () => {
  const dialect = new PgDialect()
  const execute = async (q: any) => {
    const text = dialect.sqlToQuery(q).sql
    if (text.includes('FROM plan_grants g') && text.includes('JOIN households h')) {
      return {
        rows: [
          {
            id: 'g1', householdId: 'aaaaaaaa-1111-4111-8111-111111111111', plan: 'esencial', startsAt: START, endsAt: END,
            note: 'creadora de Valencia', createdAt: START, revokedAt: null, revokedReason: null, endNoticeAt: null,
            householdName: 'Casa Lucía', ownerEmail: 'lucia@example.com', lastRealUseAt: new Date(NOW - 3 * DAY - 60_000),
          },
          {
            id: 'g2', householdId: 'bbbbbbbb-2222-4222-8222-222222222222', plan: 'esencial', startsAt: LATER, endsAt: new Date(LATER.getTime() + 90 * DAY),
            note: 'usa mucho', createdAt: START, revokedAt: null, revokedReason: null, endNoticeAt: null,
            householdName: 'Los García', ownerEmail: 'garcia@example.com', lastRealUseAt: null,
          },
        ],
      }
    }
    return { rows: [] }
  }
  return { db: { execute } }
})

const { env } = await import('../config/env.js')
const { default: metricsRouter } = await import('../routes/metrics.js')
const { buildPlanGrantsSummary } = await import('../services/planGrants.js')

let server: Server
let base = ''
const previousToken = env.METRICS_READ_TOKEN

beforeAll(async () => {
  env.METRICS_READ_TOKEN = 'plan-grants-test-token'
  const app = express()
  app.use(metricsRouter)
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s))
  })
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(() => {
  env.METRICS_READ_TOKEN = previousToken
  server?.closeAllConnections()
  server?.close()
})

describe('buildPlanGrantsSummary', () => {
  it('counts the free seats', () => {
    const s = buildPlanGrantsSummary([], new Date(NOW))
    expect(s).toEqual({ total: PLAN_GRANT_SEATS, enUso: 0, libres: PLAN_GRANT_SEATS, lista: [] })
  })

  it('never goes below zero free', () => {
    const g = { householdId: 'cccccccc-0000', startsAt: START, endsAt: END, lastRealUseAt: null }
    const s = buildPlanGrantsSummary(Array.from({ length: PLAN_GRANT_SEATS + 1 }, () => g), new Date(NOW))
    expect(s.libres).toBe(0)
  })
})

describe('GET /admin/metrics — planGrants', () => {
  it('carries total, in use, free and the short list', async () => {
    const res = await fetch(`${base}/admin/metrics?weeks=1`, { headers: { 'x-metrics-token': 'plan-grants-test-token' } })
    expect(res.status).toBe(200)
    const body: any = await res.json()
    expect(body.planGrants.total).toBe(PLAN_GRANT_SEATS)
    expect(body.planGrants.enUso).toBe(2)
    expect(body.planGrants.libres).toBe(PLAN_GRANT_SEATS - 2)
    expect(body.planGrants.lista).toEqual([
      { hogar: 'aaaaaaaa', desde: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), hasta: '2027-03-29', activa: true, diasSinUso: 3 },
      { hogar: 'bbbbbbbb', desde: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), hasta: expect.any(String), activa: false, diasSinUso: null },
    ])
  })

  it('no names, emails or reasons', async () => {
    const res = await fetch(`${base}/admin/metrics?weeks=1`, { headers: { 'x-metrics-token': 'plan-grants-test-token' } })
    const text = JSON.stringify(await res.json())
    expect(text).not.toMatch(/Lucía|García|example\.com|creadora|usa mucho/)
  })
})
