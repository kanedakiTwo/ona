/**
 * Where a sign-up came from (PRO-162, specs/auth.md): `?invita=`, `?ref=` and
 * `utm_*` of the page someone landed on, kept in their browser for 30 days
 * and sent with the waitlist answers or the account. Pure, so the web and
 * the tests decide the same way; the web keeps it in localStorage.
 *
 * D-1067: a campaign link (`?ref=pinterest`, `utm_*`) often lands on a recipe
 * or an article, and the way in from there is one of our own buttons
 * (`?ref=receta`, `recetas`, `blog`…). The campaign's ref wins over ours.
 */
import { readWaitlistAttribution, type WaitlistAttribution } from './waitlist.js'

export const SIGNUP_ATTRIBUTION_MAX_AGE_MS = 30 * 86_400_000

/** The `?ref` our own calls to action add (their placement): never a campaign. */
export const OWN_SIGNUP_REFS = ['receta', 'recetas', 'blog', 'como-funciona', 'precios'] as const

export interface SignupAttribution {
  invitedBy?: string
  signupSource?: string
  utmSource?: string
  utmMedium?: string
  utmCampaign?: string
}

/** What the browser keeps: the attribution and when it was saved. */
export type SavedSignupAttribution = SignupAttribution & { savedAt?: number }

interface ParamReader {
  get(name: string): string | null
}

/** The attribution in these URL params, or null when there is none. */
export function signupAttributionFromParams(params: ParamReader): SignupAttribution | null {
  const a = readWaitlistAttribution(params)
  const out: SignupAttribution = {}
  if (a.referredByCode) out.invitedBy = a.referredByCode
  if (params.get('ref') && a.source) out.signupSource = a.source
  if (a.utmSource) out.utmSource = a.utmSource
  if (a.utmMedium) out.utmMedium = a.utmMedium
  if (a.utmCampaign) out.utmCampaign = a.utmCampaign
  return Object.keys(out).length ? out : null
}

export function isOwnSignupRef(source: string | undefined): boolean {
  return !!source && (OWN_SIGNUP_REFS as readonly string[]).includes(source)
}

/** Only one of our own buttons' `?ref` (no invitation, no `utm_*`). */
function onlyOwnRef(a: SignupAttribution): boolean {
  return isOwnSignupRef(a.signupSource) && !a.invitedBy && !a.utmSource && !a.utmMedium && !a.utmCampaign
}

/** The saved attribution while it is under 30 days old, else null. */
export function freshSignupAttribution(saved: SavedSignupAttribution | null | undefined, now: number): SignupAttribution | null {
  if (!saved?.savedAt || now - saved.savedAt > SIGNUP_ATTRIBUTION_MAX_AGE_MS) return null
  const { savedAt: _savedAt, ...rest } = saved
  return Object.keys(rest).length ? rest : null
}

/** A fresh saved attribution worth more than our own `?ref`: a campaign, `utm_*` or an invitation. */
function keptOverOwnRef(saved: SavedSignupAttribution | null | undefined, now: number): SignupAttribution | null {
  const fresh = freshSignupAttribution(saved, now)
  return fresh && !onlyOwnRef(fresh) ? fresh : null
}

/**
 * On landing: what to save from this URL, or null to keep what is saved.
 * Anything new replaces it (an `?invita`, another campaign), except our own
 * buttons' `?ref` over a campaign from the last 30 days.
 */
export function signupAttributionToRemember(
  found: SignupAttribution | null,
  saved: SavedSignupAttribution | null | undefined,
  now: number,
): SignupAttribution | null {
  if (!found) return null
  if (onlyOwnRef(found) && keptOverOwnRef(saved, now)) return null
  return found
}

/**
 * What a sign-up sends: the URL's own attribution first, else the saved one;
 * but over only our own `?ref`, a saved campaign from the last 30 days wins.
 */
export function signupAttributionToSend(
  fromUrl: SignupAttribution | null,
  saved: SavedSignupAttribution | null | undefined,
  now: number,
): SignupAttribution {
  if (fromUrl && !onlyOwnRef(fromUrl)) return fromUrl
  if (fromUrl) return keptOverOwnRef(saved, now) ?? fromUrl
  return freshSignupAttribution(saved, now) ?? {}
}

/**
 * The waitlist form's attribution (it sends `source`, `directo` when none):
 * the landing URL's, or the saved campaign when the URL has none or only our
 * own `?ref` (same rule as `signupAttributionToSend`).
 */
export function waitlistAttributionToSend(
  params: ParamReader,
  saved: SavedSignupAttribution | null | undefined,
  now: number,
): WaitlistAttribution {
  const fromUrl = signupAttributionFromParams(params)
  const chosen = signupAttributionToSend(fromUrl, saved, now)
  const own = readWaitlistAttribution(params)
  if (chosen === fromUrl || !Object.keys(chosen).length) return own
  return {
    source: chosen.signupSource ?? (chosen.invitedBy ? 'invita' : own.source),
    referredByCode: chosen.invitedBy ?? null,
    utmSource: chosen.utmSource ?? null,
    utmMedium: chosen.utmMedium ?? null,
    utmCampaign: chosen.utmCampaign ?? null,
  }
}
