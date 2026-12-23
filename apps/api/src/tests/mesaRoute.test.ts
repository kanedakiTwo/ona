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
    // 17-dic: several at once.
    const two = await post(`${url}/mesa/recetas/${ID}/no`, { motivos: ['complicada', 'repetida'] })
    expect(two.status).toBe(200)
    expect(reject).toHaveBeenLastCalledWith(ID, { motivos: ['complicada', 'repetida'] }, YAYA)
    expect((await post(`${url}/mesa/recetas/${ID}/no`, { motivos: [] })).status).toBe(400)
  })

  it('«Revisarla» from the catalogue: the card if it still waits for her, else a 404 that says so', async () => {
    const loadCard = vi.fn(async (id: string) => (id === ID ? ({ id, name: 'Escudella' } as any) : null))
    const url = await serve({ loadCard })
    const ok = await fetch(`${url}/mesa/recetas/${ID}`)
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({ id: ID, name: 'Escudella' })
    const gone = await fetch(`${url}/mesa/recetas/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa`)
    expect(gone.status).toBe(404)
    expect((await gone.json()).error).toBe('Esa receta ya tiene tu respuesta.')
    expect((await fetch(`${url}/mesa/recetas/no-es-un-id`)).status).toBe(404)
    expect((await fetch(`${(await serve({ loadCard }, 'user'))}/mesa/recetas/${ID}`)).status).toBe(403)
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

  it('«Arreglar»: what she says → the proposal (nothing saved); empty text is a 400', async () => {
    const propuesta = { cambios: [{ cambio: { tipo: 'tiempo', campo: 'cookTime', minutos: 40 }, que: 'Tiempo de cocción', antes: '20 min', despues: '40 min' }], nota: null }
    const propose = vi.fn(async (id: string) => (id === ID ? { ok: true as const, propuesta } : { ok: false as const, code: 'NOT_FOUND' as const }))
    const saveFix = vi.fn()
    const url = await serve({ propose, saveFix })
    const ok = await post(`${url}/mesa/recetas/${ID}/arreglar`, { texto: ' son 40 minutos, no 20 ' })
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual(propuesta)
    expect(propose).toHaveBeenCalledWith(ID, 'son 40 minutos, no 20')
    expect(saveFix).not.toHaveBeenCalled()
    expect((await post(`${url}/mesa/recetas/${ID}/arreglar`, { texto: '' })).status).toBe(400)
    expect((await post(`${url}/mesa/recetas/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/arreglar`, { texto: 'menos sal' })).status).toBe(404)
  })

  it('«Arreglar» saves as her what she accepted; a stale change is a 409; a household user never reaches it', async () => {
    const arreglo = { guardados: ['Tiempo de cocción: 40 min'], parados: [], recipe: null }
    const saveFix = vi.fn(async (_id: string, input: { cambios: Array<{ tipo: string }> }) =>
      input.cambios[0].tipo === 'quitar_paso' ? ({ ok: false as const, code: 'STALE' as const }) : ({ ok: true as const, arreglo }),
    )
    const url = await serve({ saveFix })
    const body = { texto: 'son 40 minutos', cambios: [{ tipo: 'tiempo', campo: 'cookTime', minutos: 40 }] }
    const ok = await post(`${url}/mesa/recetas/${ID}/arreglar/guardar`, body)
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual(arreglo)
    expect(saveFix).toHaveBeenCalledWith(ID, body, YAYA)
    expect((await post(`${url}/mesa/recetas/${ID}/arreglar/guardar`, { texto: 'quita el paso', cambios: [{ tipo: 'quitar_paso', paso: 9 }] })).status).toBe(409)
    expect((await post(`${url}/mesa/recetas/${ID}/arreglar/guardar`, { texto: 'nada', cambios: [] })).status).toBe(400)
    expect((await post(`${url}/mesa/recetas/${ID}/arreglar/guardar`, { texto: 'x y', cambios: [{ tipo: 'nombre', texto: 'Otro' }] })).status).toBe(400)
    const household = await serve({ saveFix }, 'user')
    expect((await post(`${household}/mesa/recetas/${ID}/arreglar/guardar`, body)).status).toBe(403)
    expect(saveFix).toHaveBeenCalledTimes(2)
  })
})
