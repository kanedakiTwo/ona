/**
 * Closed beta from the visitor's side (PRO-1411, specs/auth.md «Closed beta»).
 * With `REGISTRATION_MODE=invite`, /login and /register say so before anyone
 * fills a form, and whoever goes from /register to the waitlist finds there
 * the email and the Friday box they had already given, with the form in view.
 *
 * The hand-over lives in this tab's sessionStorage, never in the URL (it holds
 * an email), and the waitlist form reads it once.
 */

const HANDOFF_ITEM = "ona.waitlist.prefill"

/** Where a «lista de espera» link from /login or /register goes. */
export const WAITLIST_HREF = "/#lista-de-espera"

export interface WaitlistHandoff {
  email: string
  newsletterOptIn: boolean
}

interface KeyValueStore {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

/** Whether this visit carries an invitation that gets past the closed beta (campaign, waitlist link or household). */
export function hasInvitation(inv: { campaign?: string; waitlistToken?: string; householdInviteToken?: string }): boolean {
  return Boolean(inv.campaign || inv.waitlistToken || inv.householdInviteToken)
}

function sessionStore(): KeyValueStore | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage
  } catch {
    return null
  }
}

/** /login and /register: what the waitlist should find already filled (and that it should come into view). */
export function rememberWaitlistHandoff(data: Partial<WaitlistHandoff>, store: KeyValueStore | null = sessionStore()): void {
  if (!store) return
  const value: WaitlistHandoff = { email: (data.email ?? "").trim(), newsletterOptIn: data.newsletterOptIn === true }
  try {
    store.setItem(HANDOFF_ITEM, JSON.stringify(value))
  } catch {
    // Private mode or full storage: the waitlist just starts empty.
  }
}

/** The waitlist form: the hand-over, if there is one, used up on reading. */
export function takeWaitlistHandoff(store: KeyValueStore | null = sessionStore()): WaitlistHandoff | null {
  if (!store) return null
  try {
    const raw = store.getItem(HANDOFF_ITEM)
    if (raw === null) return null
    store.removeItem(HANDOFF_ITEM)
    const parsed = JSON.parse(raw) as Partial<WaitlistHandoff> | null
    return {
      email: typeof parsed?.email === "string" ? parsed.email.slice(0, 254) : "",
      newsletterOptIn: parsed?.newsletterOptIn === true,
    }
  } catch {
    return null
  }
}
