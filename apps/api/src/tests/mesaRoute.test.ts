/**
 * Routes of La mesa de la Yaya (D-1045, specs/mesa-yaya.md) on a real Express
 * app bound to an ephemeral port. The services are injected fakes (the SQL is
 * in mesa.smoke.ts); body parsing, zod and the real router are the real thing.
 */
import express, { type RequestHandler } from 'express'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { createMesaRouter, type MesaDeps } from '../routes/mesa.js'
import { requireReviewer } from '../middleware/auth.js'

const YAYA = '22222222-2222-4222-8222-222222222222'
const ID = '3f2a8c1e-0d4b-4c2a-9f1e-2b3c4d5e6f70'

const servers: Server[] = []
async function serve(deps: Partial<MesaDeps>, role = 'reviewer'): Promise<string> {
  const as: RequestHandler = (req, _res, next) => {
    ;(req as any).userId = YAYA
    ;(req as any).user = { id: YAYA, role, suspendedAt: null }
    next()
  }
  const app = express()
  app.use(express.json())
  app.use(createMesaRouter({ auth: [as, requireReviewer as RequestHandler], ...deps }))
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s))
  })
  servers.push(server)
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}
afterAll(() => {
  for (const s of servers) {
    s.closeAllConnections()
    s.close()
  }
})

const post = (url: string, body?: unknown, method = 'POST') =>
  fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })

describe('La mesa de la Yaya · rutas', () => {
  it('a household user gets 403 on every route', async () => {
    const loadQueue = vi.fn()
    const url = await serve({ loadQueue }, 'user')
    expect((await fetch(`${url}/mesa/recetas`)).status).toBe(403)
    expect((await post(`${url}/mesa/recetas/${ID}/si`)).status).toBe(403)
    expect(loadQueue).not.toHaveBeenCalled()
  })

  it('GET /mesa/recetas → the queue', async () => {
    const url = await serve({ loadQueue: async () => ({ total: 29, recetas: [] }) })
    const r = await fetch(`${url}/mesa/recetas`)
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ total: 29, recetas: [] })
  })

  it('«Sí, vale» publishes as her; a draft not in her queue is a 404', async () => {
    const approve = vi.fn(async (id: string) => (id === ID ? { ok: true as const, id, name: 'Pollo', batch: 'b' } : { ok: false as const, code: 'NOT_FOUND' as const }))
    const url = await serve({ approve })
    const ok = await post(`${url}/mesa/recetas/${ID}/si`)
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({ id: ID, name: 'Pollo', published: true, waitingPhoto: false })
    expect(approve).toHaveBeenCalledWith(ID, YAYA)
    expect((await post(`${url}/mesa/recetas/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/si`)).status).toBe(404)
    expect((await post(`${url}/mesa/recetas/no-es-un-id/si`)).status).toBe(404)
  })

  it('without its photo yet, «Sí» says it goes out once the photo is made', async () => {
    const url = await serve({ approve: async (id) => ({ ok: true, id, name: 'Pisto', batch: 'b', waitingPhoto: true }) })
    expect(await (await post(`${url}/mesa/recetas/${ID}/si`)).json()).toMatchObject({ published: false, waitingPhoto: true })
  })

  it('«No» needs a reason, and passes it on', async () => {
    const reject = vi.fn(async (id: string) => ({ ok: true as const, id, name: 'Patatas' }))
    const url = await serve({ reject })
    const bad = await post(`${url}/mesa/recetas/${ID}/no`, {})
    expect(bad.status).toBe(400)
    expect((await bad.json()).error).toBe('Dime por qué no.')
    expect(reject).not.toHaveBeenCalled()
    const ok = await post(`${url}/mesa/recetas/${ID}/no`, { motivo: 'no_casera', nota: 'lleva caramelo' })
    expect(ok.status).toBe(200)
    expect(reject).toHaveBeenCalledWith(ID, { motivo: 'no_casera', nota: 'lleva caramelo' }, YAYA)
  })

  it('«Deshacer» a no: 404 when there is nothing to undo', async () => {
    const url = await serve({ undoNo: async () => ({ ok: false, code: 'NOT_FOUND' }) })
    const r = await post(`${url}/mesa/recetas/${ID}/deshacer`)
    expect(r.status).toBe(404)
    expect((await r.json()).error).toBe('No hay nada que deshacer en esa receta.')
  })

  it('a label change: validated, then the fresh card back', async () => {
    const patchTags = vi.fn(async () => ({ ok: true as const, recipe: { id: ID, name: 'Pollo' } as any }))
    const url = await serve({ patchTags })
    expect((await post(`${url}/mesa/recetas/${ID}/etiquetas`, { allergens: [] }, 'PATCH')).status).toBe(400)
    expect(patchTags).not.toHaveBeenCalled()
    const ok = await post(`${url}/mesa/recetas/${ID}/etiquetas`, { frequency: 'weekends_only' }, 'PATCH')
    expect(ok.status).toBe(200)
    expect(patchTags).toHaveBeenCalledWith(ID, { frequency: 'weekends_only' }, YAYA)
  })
})
