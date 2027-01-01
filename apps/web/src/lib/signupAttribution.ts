/**
 * «Invitar a otro hogar» and campaign attribution (PRO-162, specs/auth.md):
 * `?invita=<code>`, `?ref=` and `utm_*` from the page someone landed on travel
 * to `/register`, which sends them with the sign-up. Kept in this browser
 * for 30 days so a visit today and a sign-up next week still count. Only the
 * inviter's code is kept, never anything personal.
 *
 * D-1067: the landing, the public recipes and the blog remember it; our own
 * buttons' `?ref` (`receta`, `blog`…) never replaces a campaign's (the rules,
 * pure, in @ona/shared → types/signupAttribution.ts).
 */
import {
  signupAttributionFromParams,
  signupAttributionToRemember,
  signupAttributionToSend,
  waitlistAttributionToSend,
  type SavedSignupAttribution,
  type SignupAttribution,
  type WaitlistAttribution,
} from "@ona/shared"

export type { SignupAttribution }

const KEY = "ona.signupAttribution"

function readSaved(): SavedSignupAttribution | null {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as SavedSignupAttribution) : null
  } catch {
    return null
  }
}

/** Remember the current URL's attribution (the landing, recipes and blog call this). */
export function rememberSignupAttribution(): void {
  if (typeof window === "undefined") return
  const found = signupAttributionFromParams(new URLSearchParams(window.location.search))
  const next = signupAttributionToRemember(found, readSaved(), Date.now())
  if (!next) return
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...next, savedAt: Date.now() }))
  } catch {
    // Private mode: the URL of /register itself still works.
  }
}

/** What `/register` sends: its own URL first, else what the landing remembered. */
export function signupAttributionForRegister(): SignupAttribution {
  if (typeof window === "undefined") return {}
  const fromUrl = signupAttributionFromParams(new URLSearchParams(window.location.search))
  return signupAttributionToSend(fromUrl, readSaved(), Date.now())
}

/** What the landing's waitlist form sends (same rule as `/register`). */
export function waitlistAttributionForSignup(): WaitlistAttribution {
  return waitlistAttributionToSend(new URLSearchParams(window.location.search), readSaved(), Date.now())
}
