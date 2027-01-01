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

/**
 * PRO-1602 (Carmen y Antonio, 2026-12-31): the contramuslos still salted in
 * staging. Their «poca sal» was typed by hand, together with the diabetes
 * or with a reason: each of those forms makes the household one with little
 * salt, and the recipe reads as it should for them.
 */
describe('Carmen and Antonio\'s «poca sal», as it was typed (PRO-1602)', () => {
  const ANTONIO = { id: 'antonio', alias: 'Antonio', ageBand: 'adulto' }
  const CONTRAMUSLOS_CATALOGO = steps([
    'Precalentar el horno a 200 °C.',
    'Cortar la coliflor en ramilletes y laminar los champiñones.',
    'Mezclar la coliflor y los champiñones con aceite, espolvorear la curcuma, la sal y la pimienta negra y repartir en la bandeja.',
    'Salar los contramuslos de pollo, frotarlos con el pimentón de la Vera y ponerlos encima. Hornear 40 minutos.',
  ])

  it.each(['diabetes, poca sal', 'Diabetes y poca sal', 'hipertensión: poca sal', 'Hipertensión (poca sal)'])(
    'the household\'s «%s»',
    (r) => expect(householdLowSalt({ persons: [CARMEN, ANTONIO], facts: [] }, [r])).toBe(true),
  )

  it.each(['poca sal', 'diabetes, poca sal', 'hipertensión: poca sal'])('«%s» only on Antonio\'s ficha (an adult)', (r) =>
    expect(householdLowSalt({ persons: [CARMEN, ANTONIO], facts: [{ subjectPersonId: 'antonio', type: 'restrictions', value: ['diabetes', r] }] }, [])).toBe(true),
  )

  it('«poca sal» on the ficha of a member with an account (no person id)', () => {
    expect(householdLowSalt({ persons: [CARMEN], facts: [{ subjectPersonId: null, type: 'restrictions', value: ['hipertensión: poca sal'] }] }, [])).toBe(true)
  })

  it.each(['salsa de soja', 'sin salsa de soja', 'salmón', 'sin salmón', 'diabetes'])('«%s» does not count', (r) => {
    expect(householdLowSalt({ persons: [CARMEN, ANTONIO], facts: [{ subjectPersonId: 'antonio', type: 'restrictions', value: [r] }] }, [r])).toBe(false)
  })

  it('the catalogue\'s contramuslos: «Sal · muy poca» and «En esta casa, poca sal…» before step 3', () => {
    const lowSalt = householdLowSalt({ persons: [CARMEN, ANTONIO], facts: [] }, ['diabetes, poca sal'])
    const out = withHouseholdSaltSteps(CONTRAMUSLOS_CATALOGO, { babies: [], lowSalt })
    expect(out.map((s) => s.text)).toEqual([
      CONTRAMUSLOS_CATALOGO[0].text,
      CONTRAMUSLOS_CATALOGO[1].text,
      LOW_SALT_STEP,
      CONTRAMUSLOS_CATALOGO[2].text,
      CONTRAMUSLOS_CATALOGO[3].text,
    ])
    expect(withLowSaltLines([{ ingredientName: 'Sal' }])[0].householdAmount).toBe(LOW_SALT_AMOUNT)
  })
})

/**
 * PRO-1607 (Carmen y Antonio, 2027-01-01): two more recipes of the menu, as
 * the catalogue has them — «Chipirones a la plancha…» salts only at the end
 * (step 6), and «Contramuslos de pollo guisados» in step 1 («Salpimentar»).
 * Its salt line is «sal», lowercase.
 */
describe('the menu\'s chipirones and contramuslos guisados, for a household with «poca sal» (PRO-1607)', () => {
  const CHIPIRONES = steps([
    'Secar los chipirones a fondo con papel de cocina. Si quedan mojados, no se tuestan.',
    'Pelar el ajo y picarlo lo más menudo posible.',
    'Juntar en un cuenco el ajo, el perejil fresco picado, el zumo de limón y la mitad del aceite de oliva virgen extra. Remover y reservar este aliño.',
    'Calentar una plancha o una sartén amplia a fuego vivo con el aceite de oliva virgen extra restante.',
    'Colocar los chipirones bien repartidos, sin que se toquen, y dorarlos por la primera cara.',
    'Girarlos y dejarlos un poco más por el otro lado. Añadir la sal justo al terminar.',
    'Pasar los chipirones a una fuente, bañarlos con el aliño y llevarlos a la mesa enseguida.',
  ])
  const GUISADOS = steps([
    'Salpimentar los contramuslos. Dorarlos en aceite a fuego fuerte por ambos lados. Reservar.',
    'En misma cazuela sofreír cebolla, ajo y zanahoria a fuego medio.',
    'Añadir tomate y cocinar 5 minutos.',
    'Verter el vino y dejar evaporar 2 min. Añadir caldo, laurel, tomillo.',
    'Devolver el pollo a la cazuela, tapar y cocer 30 minutos a fuego suave.',
  ])
  const lowSalt = householdLowSalt({ persons: [CARMEN], facts: [] }, ['diabetes, poca sal'])

  it('the chipirones: «En esta casa, poca sal…» right before «Añadir la sal justo al terminar» (the last but one)', () => {
    const out = withHouseholdSaltSteps(CHIPIRONES, { babies: [], lowSalt })
    expect(out.map((s) => s.text)).toEqual([...CHIPIRONES.slice(0, 5).map((s) => s.text), LOW_SALT_STEP, CHIPIRONES[5].text, CHIPIRONES[6].text])
    expect(out[5]).toEqual({ index: 5, text: LOW_SALT_STEP, ingredientRefs: [], forHousehold: true })
    expect(out.map((s) => s.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
  })

  it('the contramuslos guisados: «En esta casa, poca sal…» first, before «Salpimentar los contramuslos»', () => {
    const out = withHouseholdSaltSteps(GUISADOS, { babies: [], lowSalt })
    expect(out.map((s) => s.text)).toEqual([LOW_SALT_STEP, ...GUISADOS.map((s) => s.text)])
    expect(out[0].forHousehold).toBe(true)
    expect(out.map((s) => s.index)).toEqual([0, 1, 2, 3, 4, 5])
  })

  it('their «sal · al gusto» (lowercase) reads «muy poca»; «pimienta negra» as it is', () => {
    const out = withLowSaltLines([{ ingredientName: 'sal' }, { ingredientName: 'pimienta negra' }])
    expect(out[0].householdAmount).toBe(LOW_SALT_AMOUNT)
    expect(out[1].householdAmount).toBeUndefined()
  })
})
