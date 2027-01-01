/**
 * PRO-1570 · «Alergias y dieta» of a person with nine things (Leo, the baby
 * of Marta and Jorge: sin sal, sin azúcar, sin miel, sin embutidos…) takes a
 * tenth: `POST /user/:id/restrictions/read` with the nine and «sin picante»
 * answers 200 with the ten read, not the 400 «at most 8». The cap is the one
 * of the person's list (`MAX_RESTRICTIONS`). Real users router on an
 * ephemeral port; no database (the catalogue comes back empty) and no model
 * (the reading by rules).
 */
import express from 'express'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { MAX_RESTRICTIONS } from '@ona/shared'

vi.mock('../db/connection.js', () => {
  const rows = Object.assign(Promise.resolve([]), { where: () => rows, limit: async () => [] })
  const db = {
    execute: async () => ({ rows: [] }),
    select: () => ({ from: () => rows }),
    insert: () => ({ values: async () => {} }),
  }
  return { db, pool: {} }
})
vi.mock('../middleware/auth.js', () => ({
  authMiddleware: (req: any, _res: any, next: any) => {
    req.userId = 'u-1'
    next()
  },
}))
vi.mock('../services/healthConsent.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/healthConsent.js')>()),
  hasHealthConsent: async () => true,
}))

const { env } = await import('../config/env.js')
const { default: usersRouter } = await import('../routes/users.js')

let server: Server
let base = ''
const previousKey = env.ANTHROPIC_API_KEY

beforeAll(async () => {
  ;(env as { ANTHROPIC_API_KEY?: string }).ANTHROPIC_API_KEY = ''
  const app = express()
  app.use(express.json())
  app.use(usersRouter)
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s))
  })
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(() => {
  ;(env as { ANTHROPIC_API_KEY?: string }).ANTHROPIC_API_KEY = previousKey
  server?.closeAllConnections()
  server?.close()
})

const LEO = ['sin sal', 'sin azúcar', 'sin miel', 'sin embutidos', 'sin frutos secos enteros', 'sin uvas enteras', 'sin palomitas', 'sin pescado crudo', 'sin huevo crudo']

async function read(texts: unknown) {
  return fetch(`${base}/user/u-1/restrictions/read`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ texts }),
  })
}

describe('POST /user/:id/restrictions/read — more than eight (PRO-1570)', () => {
  it('nine saved and «sin picante»: 200, the ten read', async () => {
    const res = await read([...LEO, 'sin picante'])
    expect(res.status).toBe(200)
    const body: any = await res.json()
    expect(body.readings).toHaveLength(10)
    expect(body.readings.map((r: any) => r.text)).toContain('sin picante')
  })

  it('only the new one, as the web sends it now: 200', async () => {
    const res = await read(['sin picante'])
    expect(res.status).toBe(200)
    const body: any = await res.json()
    expect(body.readings.map((r: any) => r.text)).toEqual(['sin picante'])
  })

  it('takes as many as a person can keep, and says the cap past it', async () => {
    const many = Array.from({ length: MAX_RESTRICTIONS }, (_, i) => `sin cosa ${i}`)
    expect((await read(many)).status).toBe(200)
    const res = await read([...many, 'una más'])
    expect(res.status).toBe(400)
    expect(((await res.json()) as any).error).toContain(`at most ${MAX_RESTRICTIONS}`)
  })
})
