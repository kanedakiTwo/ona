/**
 * La mesa de la Yaya (D-1045, specs/mesa-yaya.md): the «revisora» (or an
 * admin) says yes or no to the catalogue drafts from her iPad. Every route:
 * JWT + `requireReviewer`. Every change lands in `admin_audit_log`.
 *
 *   GET   /mesa/recetas                    the next drafts that wait for her yes (10) and how many in all
 *   POST  /mesa/recetas/:id/si             her OK: out now, or once its photo is made
 *   POST  /mesa/recetas/:id/no             { motivo, nota? } → never goes out; her reason stays on it
 *   POST  /mesa/recetas/:id/deshacer       her «No» taken back
 *   PATCH /mesa/recetas/:id/etiquetas      { mealFit?, seasonFit?, frequency?, difficulty?, freezable? }
 *
 * A draft that isn't in her queue (judged, an allergen doubt, an audit issue,
 * published, not a draft) is a 404 everywhere.
 */
import { Router, type RequestHandler, type Response } from 'express'
import { z } from 'zod'
import { mesaNoSchema, mesaTagsPatchSchema, type MesaNoInput, type MesaQueue, type MesaTagsPatch } from '@ona/shared'
import { authMiddleware, requireReviewer, type AuthRequest } from '../middleware/auth.js'
import type { DraftActionResult } from '../services/catalogReview.js'
import { approveFromMesa, loadMesaQueue, patchMesaTags, rejectFromMesa, undoMesaNo, type MesaActionResult, type MesaTagsResult } from '../services/mesa.js'

export interface MesaDeps {
  auth: RequestHandler[]
  loadQueue: () => Promise<MesaQueue>
  approve: (id: string, userId: string) => Promise<DraftActionResult>
  reject: (id: string, input: MesaNoInput, userId: string) => Promise<MesaActionResult>
  undoNo: (id: string, userId: string) => Promise<MesaActionResult>
  patchTags: (id: string, patch: MesaTagsPatch, userId: string) => Promise<MesaTagsResult>
}

const uuid = z.string().uuid()
const NOT_FOUND = { error: 'Esa receta ya no está esperando tu sí.', code: 'NOT_FOUND' }

function fail(res: Response, where: string, err: unknown): void {
  console.error(`[mesa] ${where} failed:`, (err as Error)?.message ?? err)
  res.status(500).json({ error: 'No se ha podido guardar. Prueba otra vez en un momento.' })
}

function firstIssue(err: z.ZodError): string {
  return err.issues[0]?.message ?? 'Datos no válidos.'
}

export function createMesaRouter(overrides: Partial<MesaDeps> = {}): Router {
  const d: MesaDeps = {
    auth: [authMiddleware as RequestHandler, requireReviewer as RequestHandler],
    loadQueue: () => loadMesaQueue(),
    approve: (id, userId) => approveFromMesa(id, userId),
    reject: (id, input, userId) => rejectFromMesa(id, input, userId),
    undoNo: (id, userId) => undoMesaNo(id, userId),
    patchTags: (id, patch, userId) => patchMesaTags(id, patch, userId),
    ...overrides,
  }
  const router = Router()

  router.get('/mesa/recetas', ...d.auth, async (_req, res) => {
    try {
      res.json(await d.loadQueue())
    } catch (err) {
      fail(res, 'queue', err)
    }
  })

  router.post('/mesa/recetas/:id/si', ...d.auth, async (req: AuthRequest, res) => {
    if (!uuid.safeParse(req.params.id).success) return void res.status(404).json(NOT_FOUND)
    try {
      const r = await d.approve(String(req.params.id), req.userId!)
      if (r.ok) return void res.json({ id: r.id, name: r.name, published: !r.waitingPhoto, waitingPhoto: !!r.waitingPhoto })
      res.status(404).json(NOT_FOUND)
    } catch (err) {
      fail(res, 'si', err)
    }
  })

  router.post('/mesa/recetas/:id/no', ...d.auth, async (req: AuthRequest, res) => {
    if (!uuid.safeParse(req.params.id).success) return void res.status(404).json(NOT_FOUND)
    const body = mesaNoSchema.safeParse(req.body ?? {})
    if (!body.success) return void res.status(400).json({ error: 'Dime por qué no.', code: 'INVALID_REASON' })
    try {
      const r = await d.reject(String(req.params.id), body.data, req.userId!)
      if (r.ok) return void res.json({ id: r.id, name: r.name })
      res.status(404).json(NOT_FOUND)
    } catch (err) {
      fail(res, 'no', err)
    }
  })

  router.post('/mesa/recetas/:id/deshacer', ...d.auth, async (req: AuthRequest, res) => {
    if (!uuid.safeParse(req.params.id).success) return void res.status(404).json(NOT_FOUND)
    try {
      const r = await d.undoNo(String(req.params.id), req.userId!)
      if (r.ok) return void res.json({ id: r.id, name: r.name })
      res.status(404).json({ error: 'No hay nada que deshacer en esa receta.', code: 'NOT_FOUND' })
    } catch (err) {
      fail(res, 'deshacer', err)
    }
  })

  router.patch('/mesa/recetas/:id/etiquetas', ...d.auth, async (req: AuthRequest, res) => {
    if (!uuid.safeParse(req.params.id).success) return void res.status(404).json(NOT_FOUND)
    const body = mesaTagsPatchSchema.safeParse(req.body ?? {})
    if (!body.success) return void res.status(400).json({ error: firstIssue(body.error), code: 'INVALID_TAGS' })
    try {
      const r = await d.patchTags(String(req.params.id), body.data, req.userId!)
      if (r.ok) return void res.json(r.recipe)
      res.status(404).json(NOT_FOUND)
    } catch (err) {
      fail(res, 'etiquetas', err)
    }
  })

  return router
}

export default createMesaRouter()
