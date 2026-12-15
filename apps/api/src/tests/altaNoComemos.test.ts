/**
 * The new sign-up (2026-12-11): «¿Hay algo que no coméis?» and «¿Cómo
 * cocináis entre semana?». Each answer has a use, and nothing of health is
 * saved without its permission (Legal, 2026-12-11):
 *
 * - «vegetarianos», «veganos», «sin alcohol» are saved with no permission;
 *   halal with its own; allergies and intolerances with the short health one.
 * - What they don't like is a dislike (no permission) that the menu avoids;
 *   an allergen typed there asks «¿Es alergia o intolerancia?» first.
 * - Withdrawing the short permission keeps what didn't need it.
 *
 * The browser flow is apps/web/e2e/onboarding-alta.spec.ts.
 */
import { describe, expect, it } from 'vitest'
import { dislikeKind, isNoConsentDiet, needsHealthConsent, timeAvailableForAnswers, HEALTH_CONSENT_SHORT_VERSION, consentCoversPhysical, consentCoversReligiousDiet } from '@ona/shared'
import { allowedRestrictions, consentScope, filterHealthProfileFields, restrictionAllowed, withdrawalKeeps } from '../services/healthConsent.js'
import { mergeDislikes, onboardingTimeAvailable } from '../services/onboarding.js'
import { restrictionsToSave, pendingDislike, otherDiet } from '../../../web/src/lib/noComemos'

const none = { health: false, religion: false, physical: false }
const past = new Date('2026-12-01')

describe('«En casa somos…» and the permissions', () => {
  it('the three diets need no permission; halal and the allergies do', () => {
    for (const d of ['vegetariano', 'Vegana', 'sin alcohol']) expect(isNoConsentDiet(d)).toBe(true)
    expect(needsHealthConsent('vegetariano')).toBe(false)
    expect(needsHealthConsent('halal')).toBe(false) // its own permission, not the health one
    expect(needsHealthConsent('sin gluten')).toBe(true)
  })

  it('without any permission only the diets are stored', () => {
    expect(allowedRestrictions(['vegetariano', 'halal', 'sin gluten', 'sin alcohol'], none)).toEqual(['vegetariano', 'sin alcohol'])
  })

  it('the short permission covers the allergies, not halal nor the physical data', () => {
    const scope = consentScope({ consentAt: past, version: HEALTH_CONSENT_SHORT_VERSION, withdrawnAt: null })
    expect(scope).toEqual({ health: true, religion: false, physical: false })
    expect(restrictionAllowed('sin gluten', scope)).toBe(true)
    expect(restrictionAllowed('halal', scope)).toBe(false)
    expect(consentCoversReligiousDiet(HEALTH_CONSENT_SHORT_VERSION)).toBe(false)
    expect(consentCoversPhysical(HEALTH_CONSENT_SHORT_VERSION)).toBe(false)
  })

  it('halal with its own permission, with no health one', () => {
    const scope = consentScope({ consentAt: null, version: null, withdrawnAt: null, religionAt: past })
    expect(allowedRestrictions(['halal', 'sin gluten', 'vegano'], scope)).toEqual(['halal', 'vegano'])
  })

  it('the long text in force (v3) keeps covering everything', () => {
    expect(consentScope({ consentAt: past, version: 'v3', withdrawnAt: null })).toMatchObject({ health: true, physical: true })
  })

  it('the profile save drops what the permissions don’t cover, and keeps the diets', () => {
    const body = { restrictions: ['vegetariano', 'sin gluten'], weight: 70, adults: 2 }
    expect(filterHealthProfileFields(body, none)).toEqual({ restrictions: ['vegetariano'], adults: 2 })
    expect(filterHealthProfileFields(body, { health: true, religion: false, physical: false })).toEqual({ restrictions: ['vegetariano', 'sin gluten'], adults: 2 })
  })

  it('withdrawing the short permission keeps the diets, halal with its own and the physical data with theirs; the long text, nothing', () => {
    const u = { version: HEALTH_CONSENT_SHORT_VERSION, restrictions: ['vegano', 'sin gluten', 'halal'], religionAt: past, physicalAt: past }
    expect(withdrawalKeeps(u)).toEqual({ restrictions: ['vegano', 'halal'], physical: true })
    expect(withdrawalKeeps({ ...u, religionAt: null, physicalAt: null })).toEqual({ restrictions: ['vegano'], physical: false })
    expect(withdrawalKeeps({ ...u, version: 'v3' })).toEqual({ restrictions: [], physical: false })
  })
})

describe('the screen: nothing of health leaves before «Sí, doy mi permiso»', () => {
  const v = { diets: ['vegetariano', 'halal'], allergies: ['sin gluten', 'kiwi'], dislikes: ['coliflor'] }

  it('without the permission, only the diets go; with each permission, its part', () => {
    expect(restrictionsToSave(v, { health: false, religion: false })).toEqual(['vegetariano'])
    expect(restrictionsToSave(v, { health: true, religion: false })).toEqual(['vegetariano', 'sin gluten', 'kiwi'])
    expect(restrictionsToSave(v, { health: true, religion: true })).toEqual(['vegetariano', 'halal', 'sin gluten', 'kiwi'])
  })
  it('«Otra…» in «En casa somos…»: a diet of its own goes only with the health permission, like the API', () => {
    const o = { diets: ['vegano', 'sin cerdo'], allergies: [], dislikes: [] }
    expect(restrictionsToSave(o, { health: false, religion: false })).toEqual(['vegano'])
    expect(restrictionsToSave(o, { health: true, religion: false })).toEqual(['vegano', 'sin cerdo'])
    expect(allowedRestrictions(['vegano', 'sin cerdo'], { health: false, religion: false, physical: false })).toEqual(['vegano'])
  })

  it('«Otra…»: a chip diet marks its chip, halal its own, an allergen asks first, the rest is its own diet', () => {
    expect(otherDiet('Veganos')).toEqual({ kind: 'chip', diet: 'vegano' })
    expect(otherDiet('musulmanes')).toEqual({ kind: 'chip', diet: 'halal' })
    expect(otherDiet('marisco')).toEqual({ kind: 'asks', text: 'marisco', preset: 'marisco' })
    expect(otherDiet('Sin cerdo.')).toEqual({ kind: 'own', text: 'sin cerdo' })
    expect(otherDiet('  ')).toBeNull()
  })
})

describe('«¿Y algo que no os guste nada?»', () => {
  it('a food is a dislike; a diet marks its chip; halal goes to its line', () => {
    expect(dislikeKind('coliflor')).toEqual({ kind: 'dislike' })
    expect(dislikeKind('hígado')).toEqual({ kind: 'dislike' })
    expect(dislikeKind('Somos veganos')).toEqual({ kind: 'diet', diet: 'vegano' })
    expect(dislikeKind('comemos halal')).toEqual({ kind: 'religion' })
  })

  it('an allergen or a health word asks «¿Es alergia o intolerancia?» first, never a dislike by itself', () => {
    expect(dislikeKind('gambas')).toEqual({ kind: 'allergy', preset: 'marisco' })
    expect(dislikeKind('nueces')).toEqual({ kind: 'allergy', preset: 'frutos secos' })
    expect(dislikeKind('intolerancia a la fructosa')).toEqual({ kind: 'allergy', preset: null })
    expect(pendingDislike('gambas')).toEqual({ add: null, asks: true })
    expect(pendingDislike('Coliflor.')).toEqual({ add: 'coliflor', asks: false })
  })

  it('the dislikes join what Mimo already knew, without repeating', () => {
    expect(mergeDislikes(['Coliflor'], ['coliflor', ' hígado ', ''])).toEqual(['Coliflor', 'hígado'])
    expect(mergeDislikes([42, 'pimiento'], ['Pimiento'])).toEqual(['pimiento'])
  })
})

describe('«¿Cómo cocináis entre semana?»: each answer has a use', () => {
  it('the time and «¿Puede quedarse algo haciéndose solo?» are each weekday’s limit; the weekend, without one', () => {
    expect(onboardingTimeAvailable({ cookMinutes: 30, leaveCooking: true })).toEqual(timeAvailableForAnswers(30, true))
    expect(onboardingTimeAvailable({ cookMinutes: 20, leaveCooking: false })?.martes).toEqual({ total: 20 })
    expect(onboardingTimeAvailable({ cookMinutes: 60, leaveCooking: true })?.viernes).toEqual({ activo: 60 })
    expect(onboardingTimeAvailable({ cookMinutes: 60, leaveCooking: true })?.domingo).toBeUndefined()
  })

  it('an older app’s answer still works, and with nothing what was saved stays', () => {
    expect(onboardingTimeAvailable({ weekdayCooking: 'rapido' })?.lunes).toBeDefined()
    expect(onboardingTimeAvailable({})).toBeNull()
  })
})
