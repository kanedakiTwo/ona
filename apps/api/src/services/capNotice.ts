/**
 * PRO-1302: what Mimo says when the month's cap is used up.
 *
 * Until 23-nov the cap cut dry: «Has alcanzado tu límite mensual…» on every
 * message, also on a button or «¿qué hay hoy?». Now what the code answers
 * keeps working (codeReply.ts, the avisos' buttons, the courtesies) and the
 * notice says so, and where the menu and the list are — ONCE a month (the
 * `cap_hits` row is the mark, capHits.ts). It goes at the end of the turn
 * that reaches the cap (that turn is never cut), or, if the cap came some
 * other way, on the first message that would need the model.
 *
 * Miguel, 2026-12-11: users never see euros. Mimo's cap is told in credits
 * (`mimoCreditsFromEur`); whoever has fewer than Plus's hears, in this
 * once-a-month notice, how many Plus has. The cap on all paid AI goes
 * without a figure.
 */
import { MIMO_PLAN_CREDITS, formatMimoCredits, mimoCreditsFromEur } from '@ona/shared'

/** Pure: the credits the notice tells — Mimo's cap (`asistente`) in credits; the cap on all paid AI (`ia`), none. */
export function capCredits(cap: 'asistente' | 'ia', capEur: number): number | null {
  return cap === 'asistente' ? mimoCreditsFromEur(capEur) : null
}

/** Plus would give more: the one line about it goes. */
const plusWouldHelp = (credits: number | null): credits is number => credits != null && credits < MIMO_PLAN_CREDITS.plus

const en = (n: number) => Math.round(n).toLocaleString('en-US')

function spentLine(credits: number | null, lang: 'es' | 'en'): string {
  if (lang === 'en') {
    return credits == null
      ? 'You’ve reached this month’s AI usage limit; it renews on the 1st.'
      : `You’ve used your ${en(credits)} Mimo credits for this month; they renew on the 1st.`
  }
  return credits == null
    ? 'Este mes ya has llegado al límite de uso de la IA; se renueva el día 1.'
    : `Este mes ya has gastado tus ${formatMimoCredits(credits)} créditos de Mimo; se renuevan el día 1.`
}

function plusLine(credits: number | null, lang: 'es' | 'en'): string[] {
  if (!plusWouldHelp(credits)) return []
  return lang === 'en'
    ? [`With Plus it’s ${en(MIMO_PLAN_CREDITS.plus)} a month; you can change it in Profile → Subscription.`]
    : [`Con Plus son ${formatMimoCredits(MIMO_PLAN_CREDITS.plus)} al mes; se cambia en Perfil → Suscripción.`]
}

/** Pure: the WhatsApp notice, with the links to the menu and the list. `credits` null = the cap on all paid AI. */
export function capNoticeWhatsApp(credits: number | null, webUrl: string, lang: 'es' | 'en' = 'es'): string {
  const base = webUrl.replace(/\/$/, '')
  if (lang === 'en') {
    return [
      spentLine(credits, 'en'),
      'The buttons of my reminders still work.',
      ...plusLine(credits, 'en'),
      'Your menu and your shopping list are always in the app:',
      `Menu: ${base}/menu`,
      `Shopping list: ${base}/shopping`,
    ].join('\n')
  }
  return [
    spentLine(credits, 'es'),
    'Mientras, sigo contestando aquí los botones de mis avisos, «¿qué hay hoy?», «mándame el menú» y «la lista de la compra».',
    ...plusLine(credits, 'es'),
    'Y el menú y la lista los tienes siempre en la app:',
    `Menú: ${base}/menu`,
    `Lista: ${base}/shopping`,
  ].join('\n')
}

/** Pure: the app's notice (Mimo's panel), the first time this month. */
export function capNoticeApp(credits: number | null): string {
  return [
    spentLine(credits, 'es'),
    'Mientras, sigo contestando «¿qué hay hoy?», «mándame el menú», «la lista de la compra» y, en el modo cocina, «siguiente», «anterior» y «repite».',
    'El menú y la lista los tienes siempre en Menú y en Compra.',
    ...plusLine(credits, 'es'),
  ].join(' ')
}

/** Pure: the app's line after that (the panel needs an answer; it says it short, without Plus again). */
export function capNoticeAppShort(credits: number | null): string {
  return credits == null
    ? 'Sigo sin respuestas nuevas este mes; vuelvo el día 1. El menú y la lista, en Menú y en Compra.'
    : 'Ya no te quedan créditos de Mimo este mes; se renuevan el día 1. El menú y la lista, en Menú y en Compra.'
}

/**
 * Pure: did this turn (`added`) take the month's spend to the cap or past it?
 * Null `spentBefore` (not known) → no.
 */
export function reachesCap(spentBefore: number | null, added: number, cap: number): boolean {
  return spentBefore !== null && cap > 0 && spentBefore + added >= cap
}

/** Pure: Mimo's words end asking something (the next message answers it: it belongs to this turn). */
export function asksSomething(text: string | null | undefined): boolean {
  const lines = (text ?? '').split('\n').map((l) => l.trim()).filter(Boolean)
  return (lines.at(-1) ?? '').includes('?')
}

/**
 * Correo comprobado (specs/auth.md): the unconfirmed account's cap
 * (`MIMO_UNCONFIRMED_CREDITS`) is used up. It isn't the month's: confirming
 * the email gives the plan's, so the notice says how, every time.
 */
export function capNoticeUnconfirmed(credits: number | null): string {
  const n = credits != null ? `los ${formatMimoCredits(credits)} créditos` : 'los créditos'
  return [
    `Has usado ${n} de Mimo que tienes hasta confirmar tu correo.`,
    'Pulsa «Confirma tu correo» en el correo de bienvenida (o «Reenviar» en el aviso del menú) y tendrás todos los de tu plan.',
    'El menú y la lista los tienes siempre en Menú y en Compra.',
  ].join(' ')
}

/** The 80 % line for an unconfirmed account. */
export const UNCONFIRMED_WARNING_LINE = 'Te quedan pocos créditos de Mimo. Confirma tu correo (el botón del correo de bienvenida) y tendrás todos los de tu plan.'
