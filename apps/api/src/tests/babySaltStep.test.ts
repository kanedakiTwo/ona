/**
 * PRO-1582 (Marta y Jorge, 2026-12-30; Leo, 10 months, «sin sal»): the
 * catalogue's «Filetes de lomo a la plancha con tomate aliñado» salts the
 * tomato in step 1 and the fillets in step 2, and never said to set Leo's
 * ración aside. With a baby «sin sal» at home, every recipe read for the
 * household gets «Aparta la ración de Leo» right before the first salt.
 */
import { describe, expect, it } from 'vitest'
import type { RecipeStep } from '@ona/shared'
import { babiesWithoutSalt, babySaltStepText, stepSalts, withBabySaltStep } from '../services/babySaltStep.js'

const steps = (texts: string[]): RecipeStep[] => texts.map((text, index) => ({ index, text, ingredientRefs: [] }))

const LOMO = steps([
  'Corta el tomate en rodajas, ponle sal, un chorrito de aceite y orégano.',
  'Seca los filetes de lomo con papel de cocina. Ponles sal por los dos lados.',
  'Calienta la plancha a fuego fuerte y hazlos 2 minutos por cada lado.',
  'Sirve los filetes con el tomate aliñado al lado.',
])

const LEO = { id: 'leo', alias: 'Leo', ageBand: '0-2' }

describe('a catalogue recipe that salts in step 1, for a household with Leo «sin sal»', () => {
  it('puts «Aparta la ración de Leo» first, as its own step, and renumbers the rest', () => {
    const out = withBabySaltStep(LOMO, ['Leo'])
    expect(out).toHaveLength(5)
    expect(out[0]).toEqual({ index: 0, text: 'Aparta la ración de Leo antes de echar la sal: la sal, solo para el resto.', ingredientRefs: [], forHousehold: true })
    expect(out.slice(1).map((s) => s.text)).toEqual(LOMO.map((s) => s.text))
    expect(out.map((s) => s.index)).toEqual([0, 1, 2, 3, 4])
  })

  it('goes right before the first step that salts, not at the start', () => {
    const out = withBabySaltStep(steps(['Pela y corta las patatas.', 'Cuécelas en agua con sal 20 minutos.', 'Sirve.']), ['Leo'])
    expect(out.map((s) => s.text)).toEqual(['Pela y corta las patatas.', babySaltStepText(['Leo']), 'Cuécelas en agua con sal 20 minutos.', 'Sirve.'])
  })

  it('leaves the recipe as it is when nothing salts, without a baby, or when it already sets the ración aside (Mimo, PRO-174)', () => {
    const plain = steps(['Saltea el calabacín con la salsa de tomate.', 'Sirve con salmón, sin sal.'])
    expect(withBabySaltStep(plain, ['Leo'])).toEqual(plain)
    expect(withBabySaltStep(LOMO, [])).toEqual(LOMO)
    const mimo = steps(['Hornea la merluza.', 'Aparta la ración del bebé, sin piel ni espinas, en lascas.', 'Al resto, sal y pimienta.'])
    expect(withBabySaltStep(mimo, ['Leo'])).toEqual(mimo)
  })
})

describe('what salts', () => {
  it.each([
    'Ponle sal.', 'Salpimienta los filetes.', 'Sazona al gusto.', 'Rectifica de sal.', 'Sala la carne.', 'Una pizca de SAL.',
  ])('«%s» salts', (t) => expect(stepSalts(t)).toBe(true))
  it.each([
    'Añade la salsa.', 'Saltea las setas.', 'Hornea el salmón.', 'Sale mejor en sartén grande.', 'Hazlo sin sal.', 'Mezcla la ensalada.',
  ])('«%s» does not', (t) => expect(stepSalts(t)).toBe(false))
})

describe('the babies whose ración goes without salt', () => {
  it('a baby with «sin sal» on their own restrictions', () => {
    const ficha = { persons: [LEO, { id: 'ana', alias: 'Ana', ageBand: '6-12' }], facts: [{ subjectPersonId: 'leo', type: 'restrictions', value: ['sin sal'] }] }
    expect(babiesWithoutSalt(ficha, [])).toEqual(['Leo'])
  })

  it('every baby when the household is «sin sal»', () => {
    expect(babiesWithoutSalt({ persons: [LEO], facts: [] }, ['Poca sal'])).toEqual(['Leo'])
  })

  it('nobody without a baby, or with a baby without «sin sal»', () => {
    expect(babiesWithoutSalt({ persons: [{ id: 'ana', alias: 'Ana', ageBand: '6-12' }], facts: [] }, ['sin sal'])).toEqual([])
    expect(babiesWithoutSalt({ persons: [LEO], facts: [{ subjectPersonId: 'leo', type: 'restrictions', value: ['sin miel'] }] }, [])).toEqual([])
    expect(babiesWithoutSalt(null, ['sin sal'])).toEqual([])
  })

  it('names two babies, or «del bebé» without a name', () => {
    expect(babySaltStepText(['Leo', 'Sara'])).toMatch(/^Aparta la ración de Leo y Sara /)
    expect(babySaltStepText([''])).toMatch(/^Aparta la ración del bebé /)
  })
})

/**
 * PRO-1595 (Marta y Jorge, 2026-12-31): the three catalogue recipes of the
 * menu that salted without a word of Leo. Each gets «Aparta la ración de
 * Leo» right before its first salt, in the ficha and the cooking mode (both
 * read these steps).
 */
describe('the catalogue recipes of Marta and Jorge\'s menu (PRO-1595)', () => {
  const ASIDE = babySaltStepText(['Leo'])

  it.each([
    ['Tallarines con pollo y champiñones', ['Pon a hervir agua con sal para la pasta. Pon sal y pimienta al pollo y dóralo en una sartén con aceite.', 'Añade los champiñones laminados.', 'Cuece los tallarines y mézclalo todo.']],
    ['Filetes de lomo a la plancha con tomate aliñado', LOMO.map((s) => s.text)],
    ['Arroz con pollo', ['Sala el pollo y dóralo en la cazuela con aceite.', 'Añade el sofrito y el arroz.', 'Cubre con el caldo y cuece 18 minutos.']],
  ])('«%s» sets Leo\'s ración aside before step 1', (_name, texts) => {
    const out = withBabySaltStep(steps(texts), ['Leo'])
    expect(out.map((s) => s.text)).toEqual([ASIDE, ...texts])
    expect(out[0].forHousehold).toBe(true)
  })

  it.each(['sin sal', 'Sin sal (bebé)', 'sin sal ni azúcar', 'Sal', 'sin sal añadida', 'bajo en sodio', 'Poca sal'])(
    'Leo with «%s» is a baby without salt',
    (r) => expect(babiesWithoutSalt({ persons: [LEO], facts: [{ subjectPersonId: 'leo', type: 'restrictions', value: ['sin miel', r] }] }, [])).toEqual(['Leo']),
  )

  it.each(['sin salsa de soja', 'sin salmón', 'sin miel'])('«%s» is not salt', (r) =>
    expect(babiesWithoutSalt({ persons: [LEO], facts: [{ subjectPersonId: 'leo', type: 'restrictions', value: [r] }] }, [])).toEqual([]),
  )
})
