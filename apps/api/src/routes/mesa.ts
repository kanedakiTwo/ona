/**
 * La mesa de la Yaya (D-1045, specs/mesa-yaya.md): the «revisora» (or an
 * admin) says yes or no to the catalogue drafts from her iPad. Every route:
 * JWT + `requireReviewer`. Every change lands in `admin_audit_log`.
 *
 *   GET   /mesa/recetas                    the next drafts that wait for her yes (10) and how many in all
 *   GET   /mesa/recetas/:id                one she opened from the catalogue («Revisarla»), if it still waits for her
 *   POST  /mesa/recetas/:id/si             her OK: out now, or once its photo is made
 *   POST  /mesa/recetas/:id/no             { motivos, nota? } → never goes out; her reasons stay on it
 *   POST  /mesa/recetas/:id/deshacer       her «No» taken back
 *   PATCH /mesa/recetas/:id/etiquetas      { mealFit?, seasonFit?, frequency?, difficulty?, freezable? }
 *   POST  /mesa/recetas/:id/arreglar       { texto } → the changes Mimo reads in what she says (nothing saved)
 *   POST  /mesa/recetas/:id/arreglar/guardar { texto, cambios } → what she accepted, saved at once; allergen changes held for Miguel
 *
 * A draft that isn't in her queue (judged, an allergen doubt, an audit issue,
 * published, not a draft) is a 404 everywhere.
 */
import { Router, type RequestHandler, type Response } from 'express'
import { z } from 'zod'
import {
  mesaArreglarSchema,
  mesaGuardarArregloSchema,
  mesaNoSchema,
  mesaTagsPatchSchema,
  type MesaGuardarArregloInput,
  type MesaNoInput,
  type MesaQueue,
  type MesaRecipe,
  type MesaTagsPatch,
} from '@ona/shared'
import { authMiddleware, requireReviewer, type AuthRequest } from '../middleware/auth.js'
import type { DraftActionResult } from '../services/catalogReview.js'
import { approveFromMesa, loadMesaQueue, loadQueuedCard, patchMesaTags, rejectFromMesa, undoMesaNo, type MesaActionResult, type MesaTagsResult } from '../services/mesa.js'
import { proposeMesaFix, saveMesaFix, type ProposeResult, type SaveFixResult } from '../services/mesaArreglar.js'

export interface MesaDeps {
  auth: RequestHandler[]
  loadQueue: () => Promise<MesaQueue>
  loadCard: (id: string) => Promise<MesaRecipe | null>
  approve: (id: string, userId: string) => Promise<DraftActionResult>
  reject: (id: string, input: MesaNoInput, userId: string) => Promise<MesaActionResult>
  undoNo: (id: string, userId: string) => Promise<MesaActionResult>
  patchTags: (id: string, patch: MesaTagsPatch, userId: string) => Promise<MesaTagsResult>
  propose: (id: string, texto: string) => Promise<ProposeResult>
  saveFix: (id: string, input: MesaGuardarArregloInput, userId: string) => Promise<SaveFixResult>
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
    loadCard: (id) => loadQueuedCard(id),
    approve: (id, userId) => approveFromMesa(id, userId),
    reject: (id, input, userId) => rejectFromMesa(id, input, userId),
    undoNo: (id, userId) => undoMesaNo(id, userId),
    patchTags: (id, patch, userId) => patchMesaTags(id, patch, userId),
    propose: (id, texto) => proposeMesaFix(id, texto),
    saveFix: (id, input, userId) => saveMesaFix(id, input, userId),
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

  // «Revisarla» from the catalogue (17-dic): that one recipe, if it still waits for her answer.
  router.get('/mesa/recetas/:id', ...d.auth, async (req, res) => {
    if (!uuid.safeParse(req.params.id).success) return void res.status(404).json(NOT_FOUND)
    try {
      const card = await d.loadCard(String(req.params.id))
      if (card) return void res.json(card)
      res.status(404).json({ error: 'Esa receta ya tiene tu respuesta.', code: 'NOT_FOUND' })
    } catch (err) {
      fail(res, 'card', err)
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

  router.post('/mesa/recetas/:id/arreglar', ...d.auth, async (req: AuthRequest, res) => {
    if (!uuid.safeParse(req.params.id).success) return void res.status(404).json(NOT_FOUND)
    const body = mesaArreglarSchema.safeParse(req.body ?? {})
    if (!body.success) return void res.status(400).json({ error: firstIssue(body.error), code: 'INVALID_TEXT' })
    try {
      const r = await d.propose(String(req.params.id), body.data.texto)
      if (r.ok) return void res.json(r.propuesta)
      res.status(404).json(NOT_FOUND)
    } catch (err) {
      fail(res, 'arreglar', err)
    }
  })

  router.post('/mesa/recetas/:id/arreglar/guardar', ...d.auth, async (req: AuthRequest, res) => {
    if (!uuid.safeParse(req.params.id).success) return void res.status(404).json(NOT_FOUND)
    const body = mesaGuardarArregloSchema.safeParse(req.body ?? {})
    if (!body.success) return void res.status(400).json({ error: firstIssue(body.error), code: 'INVALID_FIX' })
    try {
      const r = await d.saveFix(String(req.params.id), body.data, req.userId!)
      if (r.ok) return void res.json(r.arreglo)
      if (r.code === 'NOT_FOUND') return void res.status(404).json(NOT_FOUND)
      if (r.code === 'STALE') return void res.status(409).json({ error: 'La receta ha cambiado mientras tanto. Vuelve a decirme qué le cambiarías.', code: 'STALE' })
      res.status(422).json({ error: `No se ha guardado: ${r.message}`, code: 'LINT' })
    } catch (err) {
      fail(res, 'arreglar/guardar', err)
    }
  })

  return router
}

export default createMesaRouter()
