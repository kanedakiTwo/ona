/**
 * PRO-1591 (Carmen y Antonio, 2026-12-30; «poca sal» at home): the
 * catalogue's «Contramuslos de pollo al horno con coliflor y champiñones»
 * listed «Sal · al gusto» and salted in steps 3 and 4. Read for a household
 * with little salt, the salt line says «muy poca» and «En esta casa, poca
 * sal…» goes right before the first step that salts.
 */
import { describe, expect, it } from 'vitest'
import type { RecipeStep } from '@ona/shared'
import {
  babySaltStepText,
  householdLowSalt,
  isSaltLine,
  LOW_SALT_AMOUNT,
  LOW_SALT_STEP,
  withHouseholdSaltSteps,
  withLowSaltLines,
} from '../services/babySaltStep.js'

const steps = (texts: string[]): RecipeStep[] => texts.map((text, index) => ({ index, text, ingredientRefs: [] }))

const CONTRAMUSLOS = steps([
  'Precalienta el horno a 200 °C.',
  'Corta la coliflor en ramilletes y lamina los champiñones.',
  'Salar los contramuslos por los dos lados y ponlos en la bandeja.',
  'Añade la coliflor y los champiñones, sazona y riega con aceite. Hornea 40 minutos.',
])

const LEO = { id: 'leo', alias: 'Leo', ageBand: '0-2' }
const CARMEN = { id: 'carmen', alias: 'Carmen', ageBand: '65+' }

describe('the contramuslos, for a household with «poca sal»', () => {
  it('«En esta casa, poca sal…» goes right before step 3, as its own step, and the rest are renumbered', () => {
    const out = withHouseholdSaltSteps(CONTRAMUSLOS, { babies: [], lowSalt: true })
    expect(out.map((s) => s.text)).toEqual([CONTRAMUSLOS[0].text, CONTRAMUSLOS[1].text, LOW_SALT_STEP, CONTRAMUSLOS[2].text, CONTRAMUSLOS[3].text])
    expect(out[2]).toEqual({ index: 2, text: LOW_SALT_STEP, ingredientRefs: [], forHousehold: true })
    expect(out.map((s) => s.index)).toEqual([0, 1, 2, 3, 4])
  })

  it('says no health reasons', () => {
    expect(LOW_SALT_STEP).toBe('En esta casa, poca sal: echa muy poca o nada, y que cada uno añada en su plato.')
    expect(LOW_SALT_AMOUNT).toBe('muy poca: en esta casa, poca sal')
    for (const t of [LOW_SALT_STEP, LOW_SALT_AMOUNT]) expect(t).not.toMatch(/tensi|salud|m[eé]dic|coraz|ri[nñ]/i)
  })

  it('a household without little salt sees them as they are', () => {
    expect(withHouseholdSaltSteps(CONTRAMUSLOS, { babies: [], lowSalt: false })).toEqual(CONTRAMUSLOS)
  })

  it('nothing is added when nothing salts («sin sal», «salsa», «saltear», «salmón»)', () => {
    const plain = steps(['Saltea las setas con la salsa de tomate.', 'Hornea el salmón, sin sal.'])
    expect(withHouseholdSaltSteps(plain, { babies: [], lowSalt: true })).toEqual(plain)
  })

  it('with Leo «sin sal» too: «Aparta la ración de Leo» first, once, then «En esta casa, poca sal…»', () => {
    const out = withHouseholdSaltSteps(CONTRAMUSLOS, { babies: ['Leo'], lowSalt: true })
    expect(out.map((s) => s.text)).toEqual([
      CONTRAMUSLOS[0].text,
      CONTRAMUSLOS[1].text,
      babySaltStepText(['Leo']),
      LOW_SALT_STEP,
      CONTRAMUSLOS[2].text,
      CONTRAMUSLOS[3].text,
    ])
    expect(out.filter((s) => s.text.startsWith('Aparta la ración'))).toHaveLength(1)
    expect(out.map((s) => s.index)).toEqual([0, 1, 2, 3, 4, 5])
  })
})

describe('the salt line', () => {
  it.each(['Sal', 'sal', 'Sal gruesa', 'Sal en escamas', 'Sal fina'])('«%s» is salt added when cooking', (n) => expect(isSaltLine(n)).toBe(true))
  it.each(['Salsa de tomate', 'Salmón', 'Salchicha', 'Salvia', 'Pimienta', '', undefined])('«%s» is not', (n) => expect(isSaltLine(n)).toBe(false))

  it('reads «muy poca: en esta casa, poca sal»; the rest as they are', () => {
    const ings = [
      { id: 'a', ingredientName: 'Contramuslos de pollo', quantity: 800, unit: 'g' },
      { id: 'b', ingredientName: 'Sal', quantity: 0, unit: 'al_gusto' },
    ]
    const out = withLowSaltLines(ings)
    expect(out[0]).toEqual(ings[0])
    expect(out[1]).toEqual({ ...ings[1], householdAmount: LOW_SALT_AMOUNT })
  })
})

describe('the household with little salt', () => {
  it('its own restrictions («poca sal», «sin sal», «bajo en sal»)', () => {
    for (const r of ['poca sal', 'Sin sal', 'bajo en sal']) expect(householdLowSalt(null, [r])).toBe(true)
  })

  it('or someone in it who is not a baby', () => {
    expect(householdLowSalt({ persons: [CARMEN], facts: [{ subjectPersonId: 'carmen', type: 'restrictions', value: ['poca sal'] }] }, [])).toBe(true)
  })

  it('not a baby «sin sal» alone (its ración is set aside instead), nor other restrictions', () => {
    expect(householdLowSalt({ persons: [LEO, CARMEN], facts: [{ subjectPersonId: 'leo', type: 'restrictions', value: ['sin sal'] }] }, [])).toBe(false)
    expect(householdLowSalt({ persons: [CARMEN], facts: [{ subjectPersonId: 'carmen', type: 'restrictions', value: ['sin gluten'] }] }, ['vegetariano'])).toBe(false)
    expect(householdLowSalt(null, [])).toBe(false)
  })
})
