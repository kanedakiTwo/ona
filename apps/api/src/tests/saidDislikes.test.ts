/**
 * PRO-1506: the microphone of «¿Y algo que no os guste nada?» (sign-up, step
 * 3). What is said becomes the tags of what they don't like; the browser
 * flow is apps/web/e2e/onboarding-no-gusta-voz.spec.ts.
 */
import { describe, expect, it } from 'vitest'
import { saidDislikes } from '../../../web/src/lib/noComemos'

describe('saidDislikes', () => {
  it('«nada de coliflor» is coliflor', () => {
    expect(saidDislikes('Nada de coliflor.')).toEqual(['coliflor'])
  })

  it('splits a list and drops how it is said', () => {
    expect(saidDislikes('No nos gusta la coliflor ni el hígado')).toEqual(['coliflor', 'hígado'])
    expect(saidDislikes('Coliflor, hígado y champiñones.')).toEqual(['coliflor', 'hígado', 'champiñones'])
    expect(saidDislikes('Odiamos los champiñones')).toEqual(['champiñones'])
    expect(saidDislikes('nada de coliflor ni de hígado')).toEqual(['coliflor', 'hígado'])
  })

  it('«nada» is none', () => {
    expect(saidDislikes('Nada.')).toEqual([])
    expect(saidDislikes('  ')).toEqual([])
  })

  it('a diet said whole stays one (the screen marks its chip)', () => {
    expect(saidDislikes('Nada de carne ni pescado')).toEqual(['nada de carne ni pescado'])
  })

  it('an allergen is kept as said (the screen asks about it)', () => {
    expect(saidDislikes('nada de gambas y coliflor')).toEqual(['gambas', 'coliflor'])
  })
})
