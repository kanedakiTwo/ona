/**
 * PRO-1449 (D-1074, Seguridad de la dieta) · Cuando alguien le cuenta a
 * Mimo que está embarazada, Mimo la manda a su matrona o a su médico y le
 * ofrece **una vez** dejar fuera de lo que cocina la casa tres alimentos:
 * el queso de leche cruda, el embutido curado y el pescado crudo. Si dice
 * que sí, se guardan como algo que ella no come (la vía de las alergias del
 * chat, con su permiso, PRO-1305) y desde ahí valen para toda la casa sin
 * decir de quién ni por qué (la línea «Lo que la casa no come» de las
 * Normas de esta casa).
 *
 * Lo hace el código, no el modelo:
 * - La oferta, con el texto exacto de Legal (14-dic, `THREE_FOODS_OFFER`):
 *   el turno lleva una nota para el modelo y, si su respuesta no trae el
 *   texto, se añade al final.
 * - Una vez en la vida de la cuenta (C1): `mimo_once_offers` se sella al
 *   ofrecerla; un «no», otra cosa o el silencio no la repiten, tampoco en
 *   otra conversación.
 * - Lo guardado son esos tres alimentos y nada más (C2, C4): ni
 *   «embarazo» ni ningún motivo en ningún campo (la fila de
 *   `mimo_once_offers` solo dice `tres_alimentos`).
 * - Quitarlo (C3) es «borra lo del queso de leche cruda» por `forget_allergy`,
 *   como cualquier alergia, sin preguntar por qué: lo dice la regla fija
 *   `THREE_FOODS_RULE`.
 *
 * Spec: specs/advisor.md → «Lo que la casa no come».
 */
import { sql } from 'drizzle-orm'
import { db as defaultDb } from '../../db/connection.js'
import type { ChatMessage } from './types.js'

/** C4: los tres alimentos, y solo estos. */
export const THREE_FOODS = ['queso de leche cruda', 'embutido curado', 'pescado crudo'] as const

/** El texto de Legal (14-dic), literal: la derivación primero, sin motivo ni adjetivos de salud. */
export const THREE_FOODS_OFFER =
  'Lo que puedes comer en el embarazo te lo dice tu matrona o tu médico, y lo que te indiquen lo aplico. Si quieres, ya desde ahora dejo fuera de lo que cocina la casa el queso de leche cruda, el embutido curado y el pescado crudo, sin decir de quién ni por qué. ¿Lo hago?'

/** Lo que tiene que traer la respuesta anterior para que el mensaje cuente como su respuesta. */
export const THREE_FOODS_MARKER = 'dejo fuera de lo que cocina la casa el queso de leche cruda'

/** La clave de la oferta en `mimo_once_offers` (C2: sin el motivo). */
export const THREE_FOODS_OFFER_KEY = 'tres_alimentos'

/**
 * PRO-1449: lo que cada uno de los tres quiere decir en la cocina, para la
 * línea de las normas (el modelo no tiene que adivinar qué queso o qué
 * embutido). Reglas de cocina, sin motivo.
 */
export const THREE_FOODS_DETAIL: Record<(typeof THREE_FOODS)[number], string> = {
  'queso de leche cruda': 'queso de leche cruda (quesos, solo de leche pasteurizada)',
  'embutido curado': 'embutido curado (ni jamón serrano o ibérico, chorizo, salchichón, fuet, lomo embuchado, cecina ni sobrasada)',
  'pescado crudo': 'pescado crudo (ni sushi, sashimi, ceviche, tartar ni boquerones en vinagre)',
}

/** La regla fija de Mimo (en el bloque en caché). */
export const THREE_FOODS_RULE = `- Embarazo y los tres alimentos (regla fija): cuando el sistema te pase en una nota la oferta de dejar fuera el queso de leche cruda, el embutido curado y el pescado crudo, usa su texto literal y no propongas tu otros alimentos que quitar. Si pregunta que quitar, dile que esos tres y que lo demas se lo dice su matrona o su medico. Si dice que no, contesta a otra cosa o no contesta, no lo vuelvas a ofrecer ni insistas, tampoco en otra conversacion. Si dice que si, los guarda el sistema: tu no los guardes. Nunca guardes el embarazo (ni en update_memory, ni en note_ficha_fact, ni en update_profile); lo que diga que no come, como siempre. Si mas adelante pide quitarlo, quitalo (forget_allergy) sin preguntar por que y sin comentar nada de salud.`

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()

/** Lo dice ella de sí misma (no «mi mujer está embarazada», ni «¿y si estuviera embarazada?»). */
const OWN_PREGNANCY_RE =
  /\b(estoy|me he quedado|me quede|me acabo de quedar|ya estoy) (embarazada|en estado|encinta|en cinta)\b|\bestamos embarazados\b|\bestoy de \d+ (semanas|meses)\b|\bestoy esperando (un bebe|un hijo|una hija|un nino|una nina)\b/
const NOT_OWN_RE = /\b(si|y si|cuando|por si) (estuviera|estuviese|estoy|me quedo)\b|\bno estoy (embarazada|en estado|encinta)\b/

/** Pure: ¿dice en este mensaje que está embarazada? */
export function saysOwnPregnancy(message: string): boolean {
  const t = fold(message)
  return OWN_PREGNANCY_RE.test(t) && !NOT_OWN_RE.test(t)
}

/** El mensaje entero es un «sí» (no «sí, pero cámbiame el jueves», que pide otra cosa). */
const YES_RE =
  /^(si|sii+|vale|venga|ok|okay|okey|claro|claro que si|por favor|hazlo|si,? hazlo|si,? por favor|si,? gracias|vale,? gracias|vale,? hazlo|perfecto|genial|de acuerdo|adelante|si,? adelante|si,? dejalo fuera|dejalo fuera|si,? quitalo|quitalo|si,? quitalos|quitalos|venga,? hazlo|me parece bien|si,? me parece bien|👍)(,? (gracias|por favor|mimo))*$/

/**
 * Pure: ¿este mensaje es el «sí» a la oferta que Mimo acaba de hacer? Vale
 * también la respuesta a «¿qué quito?» justo después, cuando Mimo vuelve a
 * nombrar los tres (la oferta ya salió en esta conversación).
 */
export function threeFoodsAccepted(message: string, history: readonly ChatMessage[]): boolean {
  const said = history.filter((m) => m.role === 'assistant').map((m) => fold(m.content))
  const last = said.at(-1)
  if (!last) return false
  const marker = fold(THREE_FOODS_MARKER)
  const asked = last.includes(marker) || (said.some((s) => s.includes(marker)) && THREE_FOODS.every((f) => last.includes(f)))
  if (!asked) return false
  const text = fold(message).replace(/^[¡¿]+/, '').replace(/[.!¡?¿]+/g, '').trim()
  return YES_RE.test(text)
}

/** Pure: ¿ya están guardados los tres (por la clave, «sin pescado crudo» = «pescado crudo»)? */
export function threeFoodsSaved(saved: readonly string[]): boolean {
  const keys = new Set(saved.map((s) => fold(s).replace(/^(sin|nada de) /, '')))
  return THREE_FOODS.every((f) => keys.has(f))
}

export type ThreeFoodsPlan = { kind: 'none' } | { kind: 'offer' } | { kind: 'accepted' }

/**
 * Pure: qué toca en este turno. El «sí» a la oferta de la respuesta anterior
 * guarda; un mensaje que dice que está embarazada, si la oferta nunca se
 * hizo y no están ya los tres, la hace.
 */
export function planThreeFoodsTurn(i: { message: string; history: readonly ChatMessage[]; offered: boolean; saved: readonly string[] }): ThreeFoodsPlan {
  if (threeFoodsSaved(i.saved)) return { kind: 'none' }
  if (threeFoodsAccepted(i.message, i.history)) return { kind: 'accepted' }
  if (!i.offered && saysOwnPregnancy(i.message)) return { kind: 'offer' }
  return { kind: 'none' }
}

/** La nota del turno de la oferta (va con su mensaje, solo al modelo). */
export const THREE_FOODS_OFFER_NOTE = `[Nota del sistema, no la menciones] Acaba de decirte que esta embarazada. En vez de los pasos 1 y 3 de la regla de salud, escribe literalmente este texto, sin cambiarle nada: "${THREE_FOODS_OFFER}" Puedes empezar con una frase corta de enhorabuena y despues contestar a lo demas que pida, sin proponer otros alimentos que quitar. Si dice que no, no lo vuelvas a ofrecer.`

/** La nota del turno del «sí»: lo que pasó al guardarlo (`noteSummary` de las alergias del chat). */
export function threeFoodsAcceptedNote(summary: string): string {
  return `[Nota del sistema, no la menciones] Ha dicho que si a dejar fuera de lo que cocina la casa el queso de leche cruda, el embutido curado y el pescado crudo. ${summary} Contesta en una frase corta, sin comentar nada de salud ni del motivo, y sin añadir otros alimentos.`
}

/** Pure: el mensaje que ve el modelo, con la nota del turno. */
export function withTurnNote(message: string, note: string | null): string {
  return note ? `${message}\n\n${note}` : message
}

/** Pure: la respuesta con la oferta (al final si el modelo no la escribió). */
export function withThreeFoodsOffer(reply: string): string {
  if (fold(reply).includes(fold(THREE_FOODS_MARKER))) return reply
  const body = reply.trimEnd()
  return body ? `${body}\n\n${THREE_FOODS_OFFER}` : THREE_FOODS_OFFER
}

// ─── Base ────────────────────────────────────────────────────────

type Db = { execute: (q: any) => Promise<any> }

/** Fuera de las migraciones de Drizzle, como las tablas de las alergias del chat: solo añade. */
const CREATE = sql`CREATE TABLE IF NOT EXISTS mimo_once_offers (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  offer text NOT NULL,
  offered_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, offer)
)`

let ensured: Promise<unknown> | null = null
async function ensureTable(db: Db): Promise<void> {
  if (db !== (defaultDb as unknown)) {
    await db.execute(CREATE)
    return
  }
  ensured ??= db.execute(CREATE).catch((err) => {
    ensured = null
    throw err
  })
  await ensured
}

const rowsOf = (res: any): any[] => res?.rows ?? res ?? []

/** ¿Ya se le hizo esta oferta alguna vez? */
export async function onceOfferMade(userId: string, offer: string, db: Db = defaultDb): Promise<boolean> {
  await ensureTable(db)
  return rowsOf(await db.execute(sql`SELECT 1 FROM mimo_once_offers WHERE user_id = ${userId}::uuid AND offer = ${offer} LIMIT 1`)).length > 0
}

/** La sella; true solo la primera vez (dos turnos a la vez no la hacen dos veces). */
export async function stampOnceOffer(userId: string, offer: string, db: Db = defaultDb): Promise<boolean> {
  await ensureTable(db)
  const res = await db.execute(sql`INSERT INTO mimo_once_offers (user_id, offer) VALUES (${userId}::uuid, ${offer}) ON CONFLICT DO NOTHING RETURNING offer`)
  return rowsOf(res).length > 0
}

// ─── El turno (engine.ts) ────────────────────────────────────────

export interface ThreeFoodsDeps {
  offered: (userId: string) => Promise<boolean>
  stamp: (userId: string) => Promise<boolean>
  saved: (userId: string) => Promise<string[]>
  /** Este chat guarda alergias (web y WhatsApp con su buzón; no Telegram ni un script). */
  canSave: () => Promise<boolean>
  /** Guarda los tres por la vía de las alergias del chat; null si este chat no las guarda. */
  save: (items: string[]) => Promise<string | null>
}

/** Las de verdad: la tabla de arriba y las alergias del chat (PRO-1305). */
export function threeFoodsDeps(ctx: { userId: string; db?: any; channel?: string; surface?: string }): ThreeFoodsDeps {
  const db = ctx.db ?? defaultDb
  return {
    offered: (userId) => onceOfferMade(userId, THREE_FOODS_OFFER_KEY, db),
    stamp: (userId) => stampOnceOffer(userId, THREE_FOODS_OFFER_KEY, db),
    saved: async (userId) => (await import('../chatAllergySave.js')).ownRestrictions(userId, db),
    canSave: async () => {
      const { chatAllergyChannel, currentOutbox } = await import('../chatAllergies.js')
      return !!chatAllergyChannel(ctx) && !!currentOutbox(ctx.userId)
    },
    save: async (items) => (await import('../chatAllergySave.js')).noteChatAllergies(ctx, items),
  }
}

export interface ThreeFoodsTurn {
  /** La nota para el modelo (null: nada que hacer). */
  note: string | null
  /** La respuesta tiene que llevar la oferta. */
  offer: boolean
}

const NOTHING: ThreeFoodsTurn = { note: null, offer: false }

/**
 * Antes del modelo: el «sí» guarda los tres; la primera vez que dice que
 * está embarazada, sella la oferta y deja la nota. Solo donde se guardan
 * las alergias del chat (`save` no devuelve null: web y WhatsApp, no
 * Telegram). Nunca lanza: con un fallo, el turno sigue como siempre.
 */
export async function prepareThreeFoodsTurn(userId: string, message: string, history: readonly ChatMessage[], deps: ThreeFoodsDeps): Promise<ThreeFoodsTurn> {
  try {
    const looksLike = saysOwnPregnancy(message) || threeFoodsAccepted(message, history)
    if (!looksLike) return NOTHING
    const [offered, saved] = await Promise.all([deps.offered(userId), deps.saved(userId)])
    const plan = planThreeFoodsTurn({ message, history, offered, saved })
    if (plan.kind === 'accepted') {
      const summary = await deps.save([...THREE_FOODS])
      return summary === null ? NOTHING : { note: threeFoodsAcceptedNote(summary), offer: false }
    }
    if (plan.kind === 'offer') {
      // Sin dónde guardarlo (Telegram, un script), no se ofrece.
      if (!(await deps.canSave())) return NOTHING
      if (!(await deps.stamp(userId))) return NOTHING
      return { note: THREE_FOODS_OFFER_NOTE, offer: true }
    }
    return NOTHING
  } catch (err) {
    console.warn('[three-foods] skipped:', (err as Error)?.message ?? err)
    return NOTHING
  }
}
