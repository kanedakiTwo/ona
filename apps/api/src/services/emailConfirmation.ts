/**
 * Correo comprobado (specs/auth.md): proving the email without slowing the
 * sign-up down. The account is created and used as always; the welcome email
 * carries «Confirma tu correo» and the account counts as confirmed when that
 * button is pressed or WhatsApp is connected (`users.email_confirmed_at`).
 * Until then: a small Mimo cap (`MIMO_UNCONFIRMED_CAP_EUR`), no emails but the
 * confirmation itself and the password reset (`mayEmailAccount`), and a soft
 * notice on /menu with «Reenviar».
 *
 * Also here: one mailbox, one account. «ana+x@…» (and, in Gmail, «a.na@…»)
 * is «ana@…» (`canonicalEmail`, @ona/shared), so it doesn't open another
 * account nor another free trial; only the aliases of an `ADMIN_EMAILS`
 * address may (the team's test accounts).
 */
import jwt from 'jsonwebtoken'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { BRAND_NAME, canonicalEmail, mailboxDomains } from '@ona/shared'
import { env } from '../config/env.js'
import { db as defaultDb } from '../db/connection.js'
import { users } from '../db/schema.js'
import { renderBrandEmail, type EmailMessage } from './email.js'
import { brandAssets } from './emailBrand.js'
import { trackEvent } from './usageEvents.js'

type Db = typeof defaultDb

/** How long the button in the email works. Past it, «Reenviar» on /menu sends a new one. */
export const CONFIRM_EMAIL_TTL = '30d'
const PURPOSE = 'confirm-email'

/** The signed token of the button: who and which email (a link for another email confirms nothing). */
export function confirmEmailToken(userId: string, email: string, secret: string = env.JWT_SECRET): string {
  return jwt.sign({ purpose: PURPOSE, email: email.trim().toLowerCase() }, secret, { subject: userId, expiresIn: CONFIRM_EMAIL_TTL })
}

/** The token's account and email, or null (bad signature, expired, another purpose). */
export function readConfirmEmailToken(token: string, secret: string = env.JWT_SECRET): { userId: string; email: string } | null {
  try {
    const p = jwt.verify(token, secret) as { purpose?: string; email?: string; sub?: string }
    if (p.purpose !== PURPOSE || !p.sub || !p.email) return null
    return { userId: p.sub, email: p.email }
  } catch {
    return null
  }
}

export function confirmEmailUrl(publicUrl: string, token: string): string {
  return `${publicUrl.replace(/\/+$/, '')}/confirmar-correo?t=${encodeURIComponent(token)}`
}

/**
 * The account may get emails other than the confirmation and the password
 * reset (welcome aside, which carries the button). Rows read without the
 * column (undefined) count as confirmed, like every account from before it.
 */
export function mayEmailAccount(c: { emailConfirmed?: boolean | null }): boolean {
  return c.emailConfirmed !== false
}

/**
 * Mark the account confirmed (once): `via` email (the button) or whatsapp
 * (linking the phone). True when it wasn't before; then the usage event
 * `email_confirmed` goes out (specs/metrics.md).
 */
export async function markEmailConfirmed(userId: string, via: 'email' | 'whatsapp', db: Pick<Db, 'update'> = defaultDb): Promise<boolean> {
  const rows = await db
    .update(users)
    .set({ emailConfirmedAt: new Date() })
    .where(and(eq(users.id, userId), isNull(users.emailConfirmedAt)))
    .returning({ id: users.id })
  if (rows.length === 0) return false
  trackEvent('email_confirmed', { userId, channel: via === 'whatsapp' ? 'whatsapp' : 'web', props: { via } })
  return true
}

export type ConfirmOutcome = 'confirmed' | 'already' | 'invalid'

/** The button's link: a valid token for the account's current email confirms it. */
export async function confirmEmailWithToken(token: string, db: Db = defaultDb): Promise<ConfirmOutcome> {
  const t = readConfirmEmailToken(token)
  if (!t) return 'invalid'
  const [u] = await db
    .select({ email: users.email, confirmedAt: users.emailConfirmedAt })
    .from(users)
    .where(eq(users.id, t.userId))
    .limit(1)
  if (!u || u.email.trim().toLowerCase() !== t.email) return 'invalid'
  if (u.confirmedAt) return 'already'
  return (await markEmailConfirmed(t.userId, 'email', db)) ? 'confirmed' : 'already'
}

/** Whether the account has confirmed its email (an unknown account: true, nothing to hold back). */
export async function isEmailConfirmed(userId: string, db: Db = defaultDb): Promise<boolean> {
  const [u] = await db.select({ at: users.emailConfirmedAt }).from(users).where(eq(users.id, userId)).limit(1)
  return !u || u.at != null
}

/**
 * Pure: another account already uses this mailbox (`canonicalEmail`), so the
 * sign-up is the same person again. Not when the mailbox is an admin's
 * (`ADMIN_EMAILS`): the team signs up test accounts with «+prueba» aliases.
 */
export function sameMailboxTaken(email: string, otherEmails: readonly string[], adminEmails: readonly string[] = env.ADMIN_EMAILS): boolean {
  const mine = canonicalEmail(email)
  if (adminEmails.some((a) => canonicalEmail(a) === mine)) return false
  return otherEmails.some((o) => canonicalEmail(o) === mine)
}

/**
 * The emails of the accounts that could be the same mailbox: same domain
 * (gmail.com and googlemail.com together) and same first letter (neither a
 * «+label» nor Gmail's dots can change it).
 */
export async function sameMailboxCandidates(email: string, db: Db = defaultDb): Promise<string[]> {
  const e = email.trim().toLowerCase()
  const first = e.charAt(0)
  const domains = mailboxDomains(e)
  const rows = await db
    .select({ email: users.email })
    .from(users)
    .where(
      and(
        inArray(sql<string>`split_part(lower(${users.email}), '@', 2)`, domains),
        sql`left(lower(${users.email}), 1) = ${first}`,
      ),
    )
    .limit(500)
  return rows.map((r) => r.email)
}

/** The email «Reenviar» sends (and only that): plain, unsigned, like the password reset. */
export function confirmEmailEmail(i: { email: string; confirmUrl: string; publicUrl: string }): EmailMessage {
  const { html, text } = renderBrandEmail({
    preheader: 'Pulsa el botón y listo.',
    eyebrow: 'Tu cuenta',
    heading: 'Confirma tu *correo*',
    paragraphs: [
      'Hola:',
      `Pulsa el botón para confirmar que este correo es tuyo. Así ${BRAND_NAME} puede escribirte y tienes todos los créditos de Mimo de tu plan.`,
    ],
    button: { label: 'Confirma tu correo', url: i.confirmUrl },
    after: ['El enlace sirve durante 30 días.', `Si no has creado una cuenta en ${BRAND_NAME}, no hagas nada: no te volveremos a escribir.`],
    footer: [`Te escribimos porque se ha creado una cuenta en ${BRAND_NAME} con este correo.`],
    assets: brandAssets(i.publicUrl.replace(/\/+$/, '')),
  })
  return { to: i.email, subject: `Confirma tu correo de ${BRAND_NAME}`, html, text }
}
