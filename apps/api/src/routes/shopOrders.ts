/**
 * "Compra en mis tiendas" REST surface (specs/shop-orders.md).
 *
 *   GET    /shops                       — the household's shops
 *   POST   /shops                       — add a shop
 *   PATCH  /shops/:id                   — edit a shop
 *   DELETE /shops/:id                   — delete a shop (and its drafts)
 *   PATCH  /shops/:id { move }          — { move: up | down | first } alone: reorder within its kind → the shops in their new order
 *
 *   POST   /shop-orders/prepare         — draft one order per shop from the list for the next `days` (default 7);
 *                                          `askPostalCode` true once per household (PRO-1124)
 *   GET    /shop-orders                 — open orders (?all=1 adds closed ones, last 30 days)
 *   GET    /shop-orders/:id
 *   PATCH  /shop-orders/:id             — edit a draft (lines, cap)
 *   POST   /shop-orders/:id/sent        — the user sent the message
 *   POST   /shop-orders/:id/quote       — the shop's reply (pasted / forwarded) → assessed quote
 *   POST   /shop-orders/:id/approve     — the user's decisions → confirmation message
 *   POST   /shop-orders/:id/close       — collected / delivered (ticks the list)
 *   POST   /shop-orders/:id/cancel
 *   POST   /shop-orders/:id/order       — «Pedir» a Red order (the max the household accepted)
 *   POST   /shop-orders/:id/carrefour-click — the user tapped «Hacer este pedido en Carrefour.es» on a súper card (counts the click, 204)
 *   GET    /shop-extension/status          — ¿ve este usuario «Enviar a <cadena>»? (BASKET_EXTENSION_EMAILS) y sus avisos aceptados
 *   POST   /shop-extension/consent         — acepta el aviso de una cadena antes del primer envío (D-154)
 *   DELETE /shop-extension/consent/:cadena — «Desactivar» en Perfil: borra lo aceptado
 *   POST   /shop-orders/:id/extension-result — resultado de la extensión del navegador (súper)
 *   POST   /shop-orders/:id/extension-undo   — deshacer el envío vivo (vuelve a borrador)
 *
 *   GET    /shop-orders/link/:token     — PUBLIC: the wa.me/mailto behind a short link (no side effects)
 */

import { Router, type Response } from 'express'
import { z } from 'zod'
import {
  PLAN_GRATIS_ORDERS_MESSAGE,
  approveShopOrderSchema,
  basketConsentSchema,
  basketSendResultSchema,
  patchShopOrderSchema,
  placeRedOrderSchema,
  shopInputSchema,
} from '@ona/shared'
import { authMiddleware, type AuthRequest } from '../middleware/auth.js'
import { requireSpendCapacity } from '../middleware/spendCap.js'
import { requirePaidPlan } from '../services/accountAccess.js'
import { appApiFor } from '../services/assistant/appApi.js'
import { addDays, madridParts } from '../services/madridTime.js'
import { claimPostalCodeQuestion } from '../services/postalCode.js'
import { basketSentProps, carrefourClickProps, trackEvent } from '../services/usageEvents.js'
import { acceptBasketConsent, basketExtensionEnabledFor, listBasketConsents, revokeBasketConsent } from '../services/basketExtension.js'
import {
  addShop,
  approveOrder,
  cancelOrder,
  closeOrder,
  deleteShop,
  getOrder,
  listOrders,
  listShops,
  markSent,
  moveShop,
  patchOrder,
  patchShop,
  placeRedOrder,
  prepareOrders,
  resolveShortLink,
  saveBasketResult,
  ShopOrderError,
  submitQuote,
  undoBasketSend,
} from '../services/shopOrders/store.js'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const moveSchema = z.object({ move: z.enum(['up', 'down', 'first']) }).strict()
const quoteSchema = z.object({ text: z.string().trim().min(2).max(4000) })
const closeSchema = z.object({ finalTotalEur: z.number().nonnegative().max(5000).nullable().optional() })
const prepareSchema = z.object({
  listId: z.string().uuid().optional(),
  /** Days of menu to buy for, from today (Madrid). Fresh food: a week by default. */
  days: z.number().int().min(1).max(14).optional(),
})

function fail(res: Response, err: unknown, where: string) {
  if (err instanceof ShopOrderError) {
    res.status(err.status).json({ error: err.message, code: err.code })
    return
  }
  console.error(`${where} error:`, err)
  res.status(500).json({ error: 'Internal server error' })
}

function badRequest(res: Response, issues: z.ZodIssue[]) {
  res.status(400).json({ error: issues[0]?.message ?? 'Datos inválidos', issues })
}

// Public router: mounted before any auth middleware.
export const publicShopOrdersRouter = Router()

publicShopOrdersRouter.get('/shop-orders/link/:token', async (req, res) => {
  try {
    const which = req.query.m === 'ok' ? 'confirmation' : 'order'
    const url = await resolveShortLink(req.params.token, which)
    if (!url) {
      res.status(404).json({ error: 'Enlace caducado o no válido.' })
      return
    }
    res.json({ url })
  } catch (err) {
    fail(res, err, 'GET /shop-orders/link')
  }
})

const router = Router()
router.use(['/shops', '/shop-orders', '/shop-extension'], authMiddleware)

router.get('/shops', async (req: AuthRequest, res) => {
  try {
    res.json(await listShops(req.userId!))
  } catch (err) {
    fail(res, err, 'GET /shops')
  }
})

router.post('/shops', async (req: AuthRequest, res) => {
  const parsed = shopInputSchema.safeParse(req.body)
  if (!parsed.success) return badRequest(res, parsed.error.issues)
  try {
    res.status(201).json(await addShop(req.userId!, parsed.data))
  } catch (err) {
    fail(res, err, 'POST /shops')
  }
})

router.patch('/shops/:id', async (req: AuthRequest, res) => {
  if (!UUID_RE.test(String(req.params.id))) return void res.status(404).json({ error: 'Tienda no encontrada.' })
  // { move: up | down | first } alone reorders the shop within its kind (PRO-287) → all shops.
  if (req.body && typeof req.body === 'object' && 'move' in req.body) {
    const move = moveSchema.safeParse(req.body)
    if (!move.success) return badRequest(res, move.error.issues)
    try {
      const shops = await moveShop(req.userId!, String(req.params.id), move.data.move)
      if (!shops) return void res.status(404).json({ error: 'Tienda no encontrada.' })
      return void res.json(shops)
    } catch (err) {
      return fail(res, err, 'PATCH /shops/:id (move)')
    }
  }
  // Full-form PATCH: the web sends the whole shop, so validate it whole.
  const parsed = shopInputSchema.safeParse(req.body)
  if (!parsed.success) return badRequest(res, parsed.error.issues)
  try {
    const shop = await patchShop(req.userId!, String(req.params.id), parsed.data)
    if (!shop) return void res.status(404).json({ error: 'Tienda no encontrada.' })
    res.json(shop)
  } catch (err) {
    fail(res, err, 'PATCH /shops/:id')
  }
})

router.delete('/shops/:id', async (req: AuthRequest, res) => {
  if (!UUID_RE.test(String(req.params.id))) return void res.status(404).json({ error: 'Tienda no encontrada.' })
  try {
    const ok = await deleteShop(req.userId!, String(req.params.id))
    if (!ok) return void res.status(404).json({ error: 'Tienda no encontrada.' })
    res.status(204).end()
  } catch (err) {
    fail(res, err, 'DELETE /shops/:id')
  }
})

// Shop orders aren't in the Gratis plan (PRO-385, D-158): new orders and reading a reply.
const paidPlanForOrders = requirePaidPlan({ message: PLAN_GRATIS_ORDERS_MESSAGE })

router.post('/shop-orders/prepare', paidPlanForOrders, async (req: AuthRequest, res) => {
  const parsed = prepareSchema.safeParse(req.body ?? {})
  if (!parsed.success) return badRequest(res, parsed.error.issues)
  try {
    let listId = parsed.data.listId
    if (!listId) {
      // Rebuild the rolling list first (same endpoint the app uses) so the
      // orders reflect the menu as it is now — and only the next `days` of
      // it: fresh fish for the week after next isn't bought today.
      const from = madridParts(new Date()).isoDate
      const to = addDays(from, (parsed.data.days ?? 7) - 1)
      const list = await appApiFor(req.userId!)<{ id: string }>('GET', `/shopping-list?from=${from}&to=${to}`)
      listId = list?.id
    }
    const result = await prepareOrders(req.userId!, { listId })
    // PRO-1124 (D-179): the postal code question, once per household (web and Mimo).
    // Not while the Red asks for it in its own words (red.needsPostalCode): that would spend the once.
    const askPostalCode = result.hasShops && !result.red?.needsPostalCode ? await claimPostalCodeQuestion(req.userId!).catch(() => false) : false
    res.json({ ...result, askPostalCode })
  } catch (err) {
    fail(res, err, 'POST /shop-orders/prepare')
  }
})

router.get('/shop-orders', async (req: AuthRequest, res) => {
  try {
    res.json(await listOrders(req.userId!, { includeClosed: req.query.all === '1' }))
  } catch (err) {
    fail(res, err, 'GET /shop-orders')
  }
})

function withOrder(handler: (req: AuthRequest, res: Response) => Promise<void>, where: string) {
  return async (req: AuthRequest, res: Response) => {
    if (!UUID_RE.test(String(req.params.id))) return void res.status(404).json({ error: 'Pedido no encontrado.' })
    try {
      await handler(req, res)
    } catch (err) {
      fail(res, err, where)
    }
  }
}

router.get('/shop-orders/:id', withOrder(async (req, res) => {
  res.json(await getOrder(req.userId!, String(req.params.id)))
}, 'GET /shop-orders/:id'))

router.patch('/shop-orders/:id', withOrder(async (req, res) => {
  const parsed = patchShopOrderSchema.safeParse(req.body)
  if (!parsed.success) return badRequest(res, parsed.error.issues)
  res.json(await patchOrder(req.userId!, String(req.params.id), parsed.data))
}, 'PATCH /shop-orders/:id'))

router.post('/shop-orders/:id/sent', withOrder(async (req, res) => {
  res.json(await markSent(req.userId!, String(req.params.id)))
}, 'POST /shop-orders/:id/sent'))

// Reading the shop's reply is a paid model call → monthly AI spend cap.
router.post('/shop-orders/:id/quote', paidPlanForOrders, requireSpendCapacity(), withOrder(async (req, res) => {
  const parsed = quoteSchema.safeParse(req.body)
  if (!parsed.success) return badRequest(res, parsed.error.issues)
  res.json(await submitQuote(req.userId!, String(req.params.id), parsed.data.text))
}, 'POST /shop-orders/:id/quote'))

router.post('/shop-orders/:id/approve', withOrder(async (req, res) => {
  const parsed = approveShopOrderSchema.safeParse(req.body ?? {})
  if (!parsed.success) return badRequest(res, parsed.error.issues)
  res.json(await approveOrder(req.userId!, String(req.params.id), parsed.data))
}, 'POST /shop-orders/:id/approve'))

router.post('/shop-orders/:id/close', withOrder(async (req, res) => {
  const parsed = closeSchema.safeParse(req.body ?? {})
  if (!parsed.success) return badRequest(res, parsed.error.issues)
  res.json(await closeOrder(req.userId!, String(req.params.id), parsed.data))
}, 'POST /shop-orders/:id/close'))

router.post('/shop-orders/:id/cancel', withOrder(async (req, res) => {
  res.json(await cancelOrder(req.userId!, String(req.params.id)))
}, 'POST /shop-orders/:id/cancel'))

router.post('/shop-orders/:id/order', withOrder(async (req, res) => {
  const parsed = placeRedOrderSchema.safeParse(req.body ?? {})
  if (!parsed.success) return badRequest(res, parsed.error.issues)
  res.json(await placeRedOrder(req.userId!, String(req.params.id), parsed.data))
}, 'POST /shop-orders/:id/order'))

// PRO-84: demand test for ordering the súper card on carrefour.es. Counts the
// click only (`carrefour_click`, props.items = lines); no affiliation.
router.post('/shop-orders/:id/carrefour-click', withOrder(async (req, res) => {
  const order = await getOrder(req.userId!, String(req.params.id))
  if (order.shop.kind !== 'supermercado') {
    res.status(400).json({ error: 'Solo para el pedido del súper.' })
    return
  }
  trackEvent('carrefour_click', { userId: req.userId!, channel: 'web', props: carrefourClickProps(order.lines) })
  res.status(204).end()
}, 'POST /shop-orders/:id/carrefour-click'))

router.get('/shop-extension/status', async (req: AuthRequest, res) => {
  try {
    const [enabled, consents] = await Promise.all([basketExtensionEnabledFor(req.userId!), listBasketConsents(req.userId!)])
    res.json({ enabled, consents })
  } catch (err) {
    fail(res, err, 'GET /shop-extension/status')
  }
})

router.post('/shop-extension/consent', async (req: AuthRequest, res) => {
  try {
    if (!(await basketExtensionEnabledFor(req.userId!))) return void res.status(403).json({ error: 'No disponible.' })
    const parsed = basketConsentSchema.safeParse(req.body)
    if (!parsed.success) return void res.status(400).json({ error: 'Aviso no válido.' })
    res.json({ consent: await acceptBasketConsent(req.userId!, parsed.data) })
  } catch (err) {
    fail(res, err, 'POST /shop-extension/consent')
  }
})

router.delete('/shop-extension/consent/:cadena', async (req: AuthRequest, res) => {
  try {
    // Sin mirar la lista de emails: desactivar siempre se puede.
    res.json({ removed: await revokeBasketConsent(req.userId!, String(req.params.cadena)) })
  } catch (err) {
    fail(res, err, 'DELETE /shop-extension/consent/:cadena')
  }
})

router.post('/shop-orders/:id/extension-result', withOrder(async (req, res) => {
  if (!(await basketExtensionEnabledFor(req.userId!))) return void res.status(403).json({ error: 'No disponible.' })
  const parsed = basketSendResultSchema.safeParse(req.body)
  if (!parsed.success) return badRequest(res, parsed.error.issues)
  const { guardado, ...saved } = await saveBasketResult(req.userId!, String(req.params.id), parsed.data)
  // Una vez por envío: un POST reintentado o un repetido del mismo envioId no se guarda y no cuenta;
  // el primer POST que llega como repetido (tras quedarse sin respuesta) sí se guarda y sí cuenta.
  if (guardado) trackEvent('basket_extension_sent', { userId: req.userId!, channel: 'web', props: basketSentProps(parsed.data) })
  res.json(saved)
}, 'POST /shop-orders/:id/extension-result'))

// Deshacer no mira el interruptor: si se apaga el experimento, lo ya enviado se tiene que poder deshacer.
router.post('/shop-orders/:id/extension-undo', withOrder(async (req, res) => {
  const order = await undoBasketSend(req.userId!, String(req.params.id))
  trackEvent('basket_extension_undo', { userId: req.userId!, channel: 'web', props: { manual: req.body?.manual === true } })
  res.json(order)
}, 'POST /shop-orders/:id/extension-undo'))

export default router
