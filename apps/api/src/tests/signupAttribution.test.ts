/**
 * Sign-up attribution kept in the browser (PRO-162, D-1067) — pure rules from
 * @ona/shared: a campaign link to a recipe or an article (`?ref=pinterest`,
 * `utm_*`) still counts when the way in is one of our own buttons
 * (`?ref=receta`, `recetas`, `blog`…); `?invita` works as before.
 */
import { describe, expect, it } from 'vitest'
import {
  OWN_SIGNUP_REFS,
  SIGNUP_ATTRIBUTION_MAX_AGE_MS,
  signupAttributionFromParams,
  signupAttributionToRemember,
  signupAttributionToSend,
  waitlistAttributionToSend,
  type SavedSignupAttribution,
} from '@ona/shared'

const NOW = Date.parse('2027-01-04T10:00:00Z')
const q = (s: string) => new URLSearchParams(s)
const PIN = signupAttributionFromParams(q('?ref=pinterest&utm_source=pinterest&utm_medium=pin&utm_campaign=enero'))!
const saved = (a: object, daysAgo = 1): SavedSignupAttribution => ({ ...a, savedAt: NOW - daysAgo * 86_400_000 })

describe('signupAttributionFromParams', () => {
  it('reads ?ref, utm_* and ?invita, and nothing from a plain URL', () => {
    expect(PIN).toEqual({ signupSource: 'pinterest', utmSource: 'pinterest', utmMedium: 'pin', utmCampaign: 'enero' })
    expect(signupAttributionFromParams(q('?invita=ABCD2345'))).toEqual({ invitedBy: 'abcd2345' })
    expect(signupAttributionFromParams(q(''))).toBeNull()
    expect(signupAttributionFromParams(q('?desde=menu&servings=4'))).toBeNull()
  })
})

describe('signupAttributionToRemember (on landing)', () => {
  it('saves a campaign over nothing, over our own ref and over another campaign', () => {
    expect(signupAttributionToRemember(PIN, null, NOW)).toEqual(PIN)
    expect(signupAttributionToRemember(PIN, saved({ signupSource: 'receta' }), NOW)).toEqual(PIN)
    expect(signupAttributionToRemember(PIN, saved({ signupSource: 'instagram' }), NOW)).toEqual(PIN)
  })

  it('our own buttons’ ref never replaces a campaign from the last 30 days', () => {
    for (const ref of OWN_SIGNUP_REFS) {
      expect(signupAttributionToRemember({ signupSource: ref }, saved(PIN), NOW)).toBeNull()
    }
    // utm_* alone is a campaign too.
    expect(signupAttributionToRemember({ signupSource: 'receta' }, saved({ utmSource: 'tiktok' }), NOW)).toBeNull()
  })

  it('after 30 days, or over only our own ref, our ref is saved as before', () => {
    expect(signupAttributionToRemember({ signupSource: 'receta' }, saved(PIN, 31), NOW)).toEqual({ signupSource: 'receta' })
    expect(signupAttributionToRemember({ signupSource: 'blog' }, saved({ signupSource: 'receta' }), NOW)).toEqual({ signupSource: 'blog' })
  })

  it('a plain visit keeps what was saved; ?invita replaces it as before', () => {
    expect(signupAttributionToRemember(null, saved(PIN), NOW)).toBeNull()
    const invite = signupAttributionFromParams(q('?ref=receta&invita=abcd2345'))
    expect(signupAttributionToRemember(invite, saved(PIN), NOW)).toEqual({ invitedBy: 'abcd2345', signupSource: 'receta' })
  })
})

describe('signupAttributionToSend (/register)', () => {
  it('pin → recipe → «Crea tu cuenta» (/register?ref=receta) sends pinterest and its utm_*', () => {
    const fromUrl = signupAttributionFromParams(q('?ref=receta'))
    expect(signupAttributionToSend(fromUrl, saved(PIN), NOW)).toEqual(PIN)
  })

  it('the URL’s own campaign or invitation wins over what was saved', () => {
    const fromUrl = signupAttributionFromParams(q('?ref=instagram'))
    expect(signupAttributionToSend(fromUrl, saved(PIN), NOW)).toEqual({ signupSource: 'instagram' })
    const invite = signupAttributionFromParams(q('?ref=receta&invita=abcd2345'))
    expect(signupAttributionToSend(invite, saved(PIN), NOW)).toEqual(invite)
  })

  it('a plain /register sends the saved one while fresh; our own ref when nothing better is saved', () => {
    expect(signupAttributionToSend(null, saved(PIN), NOW)).toEqual(PIN)
    expect(signupAttributionToSend(null, { ...PIN, savedAt: NOW - SIGNUP_ATTRIBUTION_MAX_AGE_MS - 1 }, NOW)).toEqual({})
    expect(signupAttributionToSend(null, null, NOW)).toEqual({})
    expect(signupAttributionToSend({ signupSource: 'receta' }, saved(PIN, 31), NOW)).toEqual({ signupSource: 'receta' })
    expect(signupAttributionToSend({ signupSource: 'receta' }, saved({ signupSource: 'blog' }), NOW)).toEqual({ signupSource: 'receta' })
  })
})

describe('waitlistAttributionToSend (the landing’s form)', () => {
  it('/?ref=receta after a pin sends pinterest and its utm_*', () => {
    expect(waitlistAttributionToSend(q('?ref=receta'), saved(PIN), NOW)).toEqual({
      source: 'pinterest',
      referredByCode: null,
      utmSource: 'pinterest',
      utmMedium: 'pin',
      utmCampaign: 'enero',
    })
  })

  it('the URL’s own campaign wins; with nothing saved it is as before', () => {
    expect(waitlistAttributionToSend(q('?ref=instagram'), saved(PIN), NOW).source).toBe('instagram')
    expect(waitlistAttributionToSend(q('?ref=receta'), null, NOW).source).toBe('receta')
    expect(waitlistAttributionToSend(q(''), null, NOW).source).toBe('directo')
    expect(waitlistAttributionToSend(q('?invita=abcd2345'), saved(PIN), NOW)).toMatchObject({ source: 'invita', referredByCode: 'abcd2345' })
  })
})
