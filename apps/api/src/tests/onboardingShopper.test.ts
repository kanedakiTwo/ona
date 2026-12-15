/**
 * PRO-383 (D-158): «¿Quién hace la compra?» in the sign-up, only with 2
 * adults or more, and «Invítale y le llegará la lista cada semana» after
 * «Otra persona de casa» or «Nos turnamos». The answer is a `shopper` fact in
 * the household's ficha (D-064). Mimo's side is firstMenuWhatsApp.test.ts and
 * whatsappOnboarding.test.ts; the browser, e2e/onboarding-shopper.spec.ts.
 */
import { describe, expect, it } from 'vitest'
import {
  PROFILE_FACT_VALUE_SCHEMAS,
  SHOPPER_LABELS,
  asksShopper,
  onboardingSchema,
  shopperInviteText,
  shopperInvites,
} from '@ona/shared'
import { factSentence, factTopic } from '../services/profile/view.js'
import { onboardingOrder, resumeStep } from '../../../web/src/lib/onboardingSteps'

describe('the question', () => {
  it('three answers, word for word, and only for 2 adults or more', () => {
    expect(SHOPPER_LABELS).toEqual({ me: 'Yo', other: 'Otra persona de casa', shared: 'Nos turnamos' })
    expect(asksShopper(1)).toBe(false)
    expect(asksShopper(2)).toBe(true)
    expect(asksShopper(4)).toBe(true)
  })

  it('«Otra persona» and «Nos turnamos» lead to the invitation; «Yo» does not', () => {
    expect(shopperInvites('other')).toBe(true)
    expect(shopperInvites('shared')).toBe(true)
    expect(shopperInvites('me')).toBe(false)
    expect(shopperInvites(null)).toBe(false)
  })

  it('the invitation\'s message, with the link at the end', () => {
    expect(shopperInviteText('https://mimoia.com/invites/abc')).toBe(
      'Te he metido en nuestra casa de Mimoia: ahí tendrás el menú y la lista de la compra de cada semana. Entra aquí: https://mimoia.com/invites/abc',
    )
  })
})

describe('the web steps (2026-12-11: out of the sign-up)', () => {
  it('the sign-up no longer asks it nor offers the invitation, with any number of adults', () => {
    expect(onboardingOrder()).not.toContain(7)
    expect(onboardingOrder()).not.toContain(8)
  })

  it('a draft left on the question or the invitation resumes on how they cook', () => {
    expect(resumeStep({ step: 7 })).toBe(4)
    expect(resumeStep({ step: 8 })).toBe(4)
  })
})

describe('the answer', () => {
  it('goes in the sign-up payload, and nothing else is accepted', () => {
    const web = { adults: 2, kidsCount: 0, restrictions: [], cookingStyle: 'daily' }
    expect(onboardingSchema.parse({ ...web, shopper: 'shared' }).shopper).toBe('shared')
    expect(onboardingSchema.parse(web).shopper).toBeUndefined()
    expect(onboardingSchema.safeParse({ ...web, shopper: 'mi pareja' }).success).toBe(false)
  })

  it('is a fact of the ficha about the household, in «Tiempo y compra»', () => {
    expect(PROFILE_FACT_VALUE_SCHEMAS.shopper.safeParse({ who: 'other' }).success).toBe(true)
    expect(PROFILE_FACT_VALUE_SCHEMAS.shopper.safeParse({ who: 'nadie' }).success).toBe(false)
    expect(factSentence('shopper', { who: 'me' }, 'casa')).toBe('La compra la hace quien se dio de alta')
    expect(factSentence('shopper', { who: 'other' }, 'casa')).toBe('La compra la hace otra persona de casa')
    expect(factSentence('shopper', { who: 'shared' }, 'casa')).toBe('La compra la hacéis por turnos')
    expect(factTopic('shopper')).toBe('tiempo_y_compra')
  })
})
