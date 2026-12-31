/**
 * «Manos libres» rules (PRO-55, PRO-1034, specs/voice-mode.md). Pure, so the
 * API's vitest suite can pin them (apps/api/src/tests/mimoHandsFreeCook.test.ts,
 * mimoHandsFreeApp.test.ts).
 *
 * A silence means "nothing to say yet": Mimo listens again, without sending
 * anything to transcribe. Outside cook mode, after 5 minutes without anybody
 * speaking it turns itself off («He apagado el manos libres»); in cook mode
 * (`/recipes/<id>/cook`) your hands are busy, so it never does. It also ends
 * with «Parar» (tap or said), Esc, signing out and, when it was started in
 * cook mode, leaving it. Closing Mimo's panel or moving around the app
 * doesn't end it (PRO-1034): the panel folds into a bar.
 */

export function isCookPath(pathname: string | null): boolean {
  return !!pathname && /^\/recipes\/[^/]+\/cook(\/|$)/.test(pathname)
}

/** Outside cook mode, hands-free turns itself off after this long without anybody speaking (PRO-1034). */
export const HANDS_FREE_IDLE_OFF_MS = 5 * 60_000
/** Away from the app (phone locked, another app) longer than this, hands-free stays off (PRO-1034). */
export const HANDS_FREE_AWAY_OFF_MS = 10 * 60_000
/** What Mimo says when it turns hands-free off by itself. */
export const HANDS_FREE_OFF_NOTICE = 'He apagado el manos libres'

/**
 * Nobody spoke during a hands-free turn. `micError` is set when the mic
 * itself failed (no permission, no device): then hands-free always stops,
 * or it would loop on the error. `idleMs`: time since somebody last spoke
 * (or hands-free was turned on).
 */
export function handsFreeAfterSilence(pathname: string | null, micError: string | null, idleMs = 0): 'listen-again' | 'stop' {
  if (micError) return 'stop'
  if (isCookPath(pathname)) return 'listen-again'
  return idleMs >= HANDS_FREE_IDLE_OFF_MS ? 'stop' : 'listen-again'
}

/** Back to the app after `awayMs` hidden: «Manos libres en pausa · Seguir», or off after too long. */
export function handsFreeOnReturn(awayMs: number): 'paused' | 'off' {
  return awayMs >= HANDS_FREE_AWAY_OFF_MS ? 'off' : 'paused'
}

/** «Parar», «Para, Mimo»… said in hands-free: turns it off without asking Mimo anything. */
export function isStopPhrase(text: string): boolean {
  const t = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return /^(para|parar|parate|stop|basta)( (ya|mimo))?$|^mimo (para|parar|parate)$/.test(t)
}

/** Hands-free started in cook mode stops when you leave it. */
export function leavesCookMode(previous: string | null, next: string | null): boolean {
  return isCookPath(previous) && !isCookPath(next)
}

/** Silence after speech that closes your turn when you tap the mic (PRO-87). */
export const TAP_SILENCE_MS = 1300
/** In hands-free (also in cook mode) Mimo waits longer in a pause (PRO-87). */
export const HANDS_FREE_SILENCE_MS = 2500

export function turnSilenceMs(handsFree: boolean): number {
  return handsFree ? HANDS_FREE_SILENCE_MS : TAP_SILENCE_MS
}
