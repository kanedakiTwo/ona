import { and, desc, eq, gt, gte, isNull, like, or, inArray } from 'drizzle-orm'
import { markEmailConfirmed } from '../emailConfirmation.js'
import { db } from '../../db/connection.js'
import { users, whatsappLinkCodes, whatsappLinks, whatsappMessages } from '../../db/schema.js'
import type { InboundMessage } from './webhookParser.js'
import type { HistoryRow } from './history.js'
import { generateLinkCode, LINK_CODE_TTL_MS } from './linking.js'

/** DB access for the WhatsApp channel. Kept behind one object so `inbound.ts` can take a fake. */

export interface LinkWithUser {
  userId: string
  phone: string
  notify: boolean
  prefs: Record<string, boolean>
  lastInboundAt: Date | null
  email: string
  username: string
  suspendedAt: Date | null
  /** false → Mimo runs the first steps in the chat (WhatsApp-first sign-up). null = legacy, treated as done. */
  onboardingDone: boolean | null
}

const linkWithUserColumns = {
  userId: whatsappLinks.userId,
  phone: whatsappLinks.phone,
  notify: whatsappLinks.notify,
  prefs: whatsappLinks.prefs,
  lastInboundAt: whatsappLinks.lastInboundAt,
  email: users.email,
  username: users.username,
  suspendedAt: users.suspendedAt,
  onboardingDone: users.onboardingDone,
}

export async function getLinkByPhone(phone: string): Promise<LinkWithUser | null> {
  const [row] = await db
    .select(linkWithUserColumns)
    .from(whatsappLinks)
    .innerJoin(users, eq(users.id, whatsappLinks.userId))
    .where(eq(whatsappLinks.phone, phone))
    .limit(1)
  return row ?? null
}

export async function getLinkByUser(userId: string): Promise<LinkWithUser | null> {
  const [row] = await db
    .select(linkWithUserColumns)
    .from(whatsappLinks)
    .innerJoin(users, eq(users.id, whatsappLinks.userId))
    .where(eq(whatsappLinks.userId, userId))
    .limit(1)
  return row ?? null
}

/** Every linked user who opted into proactive messages. */
export async function listNotifiableLinks(): Promise<LinkWithUser[]> {
  return db
    .select(linkWithUserColumns)
    .from(whatsappLinks)
    .innerJoin(users, eq(users.id, whatsappLinks.userId))
    .where(and(eq(whatsappLinks.notify, true), isNull(users.suspendedAt)))
}

export async function touchInbound(phone: string, at: Date): Promise<void> {
  await db.update(whatsappLinks).set({ lastInboundAt: at }).where(eq(whatsappLinks.phone, phone))
}

/** Returns false when Meta re-delivered a message we already have (dedupe). */
export async function insertInbound(msg: InboundMessage, body: string | null): Promise<boolean> {
  const rows = await db
    .insert(whatsappMessages)
    .values({
      wamid: msg.wamid,
      phone: msg.from,
      direction: 'in',
      kind: msg.kind,
      body,
      status: 'received',
    })
    .onConflictDoNothing({ target: whatsappMessages.wamid })
    .returning({ id: whatsappMessages.id })
  return rows.length > 0
}

export async function updateInbound(
  wamid: string,
  patch: {
    status: string
    body?: string | null
    userId?: string | null
    errorMessage?: string | null
    meta?: { tools?: string[]; corrections?: string[]; ms?: number; toolTrace?: import('../assistant/types.js').ToolTrace[] } & import('./photoSource.js').PhotoSourceMeta
  },
): Promise<void> {
  await db.update(whatsappMessages).set(patch).where(eq(whatsappMessages.wamid, wamid))
}

export async function insertOutbound(row: {
  phone: string
  userId: string | null
  kind: string
  body: string
  status: 'sent' | 'failed'
  wamid?: string | null
  errorMessage?: string | null
  /** PRO-156: `{ guided: 'guide' | 'fallback', guidedReason? }` for messages written from a guide. */
  meta?: { guided?: 'guide' | 'fallback'; guidedReason?: string } | null
}): Promise<void> {
  // The message is already out at this point; a duplicate wamid must not
  // turn a delivered message into a "failed" one.
  await db
    .insert(whatsappMessages)
    .values({
      wamid: row.wamid ?? null,
      phone: row.phone,
      userId: row.userId,
      direction: 'out',
      kind: row.kind,
      body: row.body,
      status: row.status,
      errorMessage: row.errorMessage ?? null,
      ...(row.meta ? { meta: row.meta } : {}),
    })
    .onConflictDoNothing({ target: whatsappMessages.wamid })
}

/**
 * Conversation rows for `phone` that belong to `userId` — a phone that moved
 * from user A to user B must not feed A's recent chat into B's context.
 */
export async function loadHistoryRows(phone: string, since: Date, userId: string): Promise<HistoryRow[]> {
  const rows = await db
    .select({
      direction: whatsappMessages.direction,
      kind: whatsappMessages.kind,
      body: whatsappMessages.body,
      status: whatsappMessages.status,
      createdAt: whatsappMessages.createdAt,
      meta: whatsappMessages.meta,
    })
    .from(whatsappMessages)
    .where(
      and(
        eq(whatsappMessages.phone, phone),
        eq(whatsappMessages.userId, userId),
        gte(whatsappMessages.createdAt, since),
      ),
    )
    .orderBy(desc(whatsappMessages.createdAt))
    .limit(60)
  return rows.reverse()
}

export async function hasRecentOutbound(phone: string, kinds: string[], since: Date): Promise<boolean> {
  const [row] = await db
    .select({ id: whatsappMessages.id })
    .from(whatsappMessages)
    .where(
      and(
        eq(whatsappMessages.phone, phone),
        eq(whatsappMessages.direction, 'out'),
        inArray(whatsappMessages.kind, kinds),
        gt(whatsappMessages.createdAt, since),
      ),
    )
    .limit(1)
  return Boolean(row)
}

/** New one-time code; any earlier unused code for the user stops working. */
export async function createLinkCode(userId: string, now: Date = new Date()): Promise<{ code: string; expiresAt: Date }> {
  const expiresAt = new Date(now.getTime() + LINK_CODE_TTL_MS)
  await db
    .delete(whatsappLinkCodes)
    .where(and(eq(whatsappLinkCodes.userId, userId), isNull(whatsappLinkCodes.usedAt)))
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = generateLinkCode()
    const rows = await db
      .insert(whatsappLinkCodes)
      .values({ code, userId, expiresAt })
      .onConflictDoNothing()
      .returning({ code: whatsappLinkCodes.code })
    if (rows.length > 0) return { code, expiresAt }
  }
  throw new Error('No se pudo generar un código de vinculación')
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/**
 * Link `phone ↔ userId` one-to-one inside a transaction. A phone already
 * linked to someone else moves to the new user; a user re-linking replaces
 * their previous phone; messages the phone sent before linking are adopted.
 */
async function linkPhoneToUser(tx: Tx, phone: string, userId: string, profileName: string | null, now: Date) {
  await tx.delete(whatsappLinks).where(or(eq(whatsappLinks.phone, phone), eq(whatsappLinks.userId, userId)))
  // Proactive messages are opt-in: a new link starts with notify off and the
  // inbound flow asks right away (inbound.ts → COPY.optInPrompt).
  await tx.insert(whatsappLinks).values({ userId, phone, profileName, lastInboundAt: now, notify: false })
  // Correo comprobado (specs/auth.md): connecting WhatsApp proves the account is a person.
  await markEmailConfirmed(userId, 'whatsapp', tx as unknown as Parameters<typeof markEmailConfirmed>[2])
  await tx
    .update(whatsappMessages)
    .set({ userId })
    .where(and(eq(whatsappMessages.phone, phone), isNull(whatsappMessages.userId)))
}

/**
 * Consume a code sent from `phone` (profile flow) and link it to the code's
 * owner. Returns null for unknown/used/expired codes. When the number is
 * already linked to the code's owner (`currentUserId`), the code is used up
 * but the link is left as it is (`sameUser`: its notify setting survives).
 * If it was linked to another account, it moves to the code's owner: sending
 * the code from this phone proves both.
 */
export async function consumeLinkCode(
  code: string,
  phone: string,
  profileName: string | null,
  currentUserId: string | null = null,
  now: Date = new Date(),
): Promise<{ userId: string; onboardingDone: boolean; sameUser?: boolean } | null> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(whatsappLinkCodes)
      .set({ usedAt: now })
      .where(
        and(
          eq(whatsappLinkCodes.code, code),
          isNull(whatsappLinkCodes.usedAt),
          gt(whatsappLinkCodes.expiresAt, now),
        ),
      )
      .returning({ userId: whatsappLinkCodes.userId })
    if (!row) return null
    if (currentUserId && row.userId === currentUserId) return { userId: row.userId, onboardingDone: true, sameUser: true }
    await linkPhoneToUser(tx, phone, row.userId, profileName, now)
    const [user] = await tx.select({ onboardingDone: users.onboardingDone }).from(users).where(eq(users.id, row.userId)).limit(1)
    return { userId: row.userId, onboardingDone: user?.onboardingDone === true }
  })
}

export async function unlink(userId: string): Promise<boolean> {
  const rows = await db
    .delete(whatsappLinks)
    .where(eq(whatsappLinks.userId, userId))
    .returning({ id: whatsappLinks.id })
  return rows.length > 0
}

/** Merge per-kind proactive switches ({ daily_brief: false }). */
export async function setPrefs(userId: string, patch: Record<string, boolean>): Promise<Record<string, boolean> | null> {
  const link = await getLinkByUser(userId)
  if (!link) return null
  const prefs = { ...(link.prefs ?? {}), ...patch }
  await db.update(whatsappLinks).set({ prefs }).where(eq(whatsappLinks.userId, userId))
  return prefs
}

/** Outbound kinds sent to `phone` since `since`, with their latest time. */
/** Bodies of the last `limit` messages of `kind` sent to `phone`, newest first (PRO-156: so the writer doesn't repeat itself). */
export async function recentOutboundBodies(phone: string, kind: string, limit = 5): Promise<string[]> {
  const rows = await db
    .select({ body: whatsappMessages.body })
    .from(whatsappMessages)
    .where(and(eq(whatsappMessages.phone, phone), eq(whatsappMessages.direction, 'out'), eq(whatsappMessages.kind, kind), eq(whatsappMessages.status, 'sent')))
    .orderBy(desc(whatsappMessages.createdAt))
    .limit(limit)
  return rows.map((r) => r.body ?? '').filter(Boolean)
}

/** PRO-274: the last bodies sent to this number among `kinds` (any of them), newest first. */
export async function recentOutboundBodiesOfKinds(phone: string, kinds: readonly string[], limit = 3): Promise<string[]> {
  if (kinds.length === 0) return []
  const rows = await db
    .select({ body: whatsappMessages.body })
    .from(whatsappMessages)
    .where(and(eq(whatsappMessages.phone, phone), eq(whatsappMessages.direction, 'out'), inArray(whatsappMessages.kind, [...kinds]), eq(whatsappMessages.status, 'sent')))
    .orderBy(desc(whatsappMessages.createdAt))
    .limit(limit)
  return rows.map((r) => r.body ?? '').filter(Boolean)
}

export async function recentOutboundKinds(phone: string, since: Date): Promise<Map<string, Date>> {
  const rows = await db
    .select({ kind: whatsappMessages.kind, createdAt: whatsappMessages.createdAt })
    .from(whatsappMessages)
    .where(and(eq(whatsappMessages.phone, phone), eq(whatsappMessages.direction, 'out'), gt(whatsappMessages.createdAt, since)))
  const out = new Map<string, Date>()
  for (const r of rows) {
    const prev = out.get(r.kind)
    if (!prev || r.createdAt > prev) out.set(r.kind, r.createdAt)
  }
  return out
}

export async function setNotify(userId: string, notify: boolean): Promise<boolean> {
  const rows = await db
    .update(whatsappLinks)
    .set({ notify })
    .where(eq(whatsappLinks.userId, userId))
    .returning({ id: whatsappLinks.id })
  return rows.length > 0
}

/**
 * 19-nov (fatigue.ts): every message to and from `phone` since `since`
 * (no bodies), plus the «¿Te sigo avisando…?» questions of any date.
 */
export async function avisoActivity(phone: string, since: Date): Promise<Array<{ wamid: string | null; direction: string; kind: string; status: string; createdAt: Date }>> {
  return db
    .select({ wamid: whatsappMessages.wamid, direction: whatsappMessages.direction, kind: whatsappMessages.kind, status: whatsappMessages.status, createdAt: whatsappMessages.createdAt })
    .from(whatsappMessages)
    .where(and(eq(whatsappMessages.phone, phone), or(gte(whatsappMessages.createdAt, since), like(whatsappMessages.kind, 'pausa:%'))))
}

/** 19-nov (language.ts): the bodies of the last messages this number wrote, newest first. */
export async function recentInboundTexts(phone: string, limit = 15): Promise<string[]> {
  const rows = await db
    .select({ body: whatsappMessages.body })
    .from(whatsappMessages)
    .where(and(eq(whatsappMessages.phone, phone), eq(whatsappMessages.direction, 'in')))
    .orderBy(desc(whatsappMessages.createdAt))
    .limit(limit)
  return rows.map((r) => r.body ?? '').filter(Boolean)
}

/** PRO-1300: the language saved at the sign-up for this number (null: none). */
export async function linkLanguage(phone: string): Promise<'es' | 'en' | null> {
  const [row] = await db.select({ language: whatsappLinks.language }).from(whatsappLinks).where(eq(whatsappLinks.phone, phone)).limit(1)
  return row?.language === 'en' || row?.language === 'es' ? row.language : null
}

/** PRO-1300: saves the language the household writes in (no link → nothing). */
export async function setLinkLanguage(phone: string, language: 'es' | 'en'): Promise<void> {
  await db.update(whatsappLinks).set({ language }).where(eq(whatsappLinks.phone, phone))
}
