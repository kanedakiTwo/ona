/**
 * PRO-1202: the one-line statuses of the /profile rows
 * (apps/web/src/lib/profileSummary.ts).
 */
import { describe, expect, it } from 'vitest'
import { timeAvailableForChoice } from '@ona/shared'
import { cuisinesLine, dislikesOfHouse, listLine, skillLine, timeLine } from '../../../web/src/lib/profileSummary'

describe('profile summary lines', () => {
  it('says the time on weekdays and at the weekend', () => {
    expect(timeLine({ lunes: 30, sabado: { mode: 'total', minutes: 90 } })).toBe('30 min entre semana · 90 min el finde')
    expect(timeLine({ lunes: 30, sabado: { total: 90 } })).toBe('30 min entre semana · 90 min el finde')
    // 2026-12-15: both limits of a day.
    expect(timeLine({ lunes: { activo: 20, total: 45 }, sabado: { activo: 20, total: 45 } })).toBe('20 min de trabajo · 45 min en total todos los días')
    expect(timeLine({ lunes: { activo: 20 } })).toBe('20 min de trabajo entre semana')
    // «Lo mínimo» in the sign-up: the seven days alike.
    expect(timeLine(timeAvailableForChoice('lo_minimo'))).toBe('20 min de trabajo todos los días')
    // «Poco rato de trabajo»: the same 20 minutes, Monday to Friday only.
    expect(timeLine(timeAvailableForChoice('poco_trabajo'))).toBe('20 min de trabajo entre semana')
    expect(timeLine(undefined)).toBeNull()
    expect(timeLine({})).toBeNull()
  })

  it('lists a few things and counts the rest', () => {
    expect(listLine(['horno', 'freidora de aire'])).toBe('Horno, freidora de aire')
    expect(listLine(['a', 'b', 'c', 'd', 'e', 'f'])).toBe('A, b, c, d y 2 más')
    expect(listLine([])).toBeNull()
    expect(listLine('horno')).toBeNull()
  })

  it('names the level', () => {
    expect(skillLine('easy')).toBe('Nivel fácil')
    expect(skillLine('nope')).toBeNull()
  })

  it('orders the cuisines and hearts the loved ones', () => {
    expect(cuisinesLine({ italiana: 60, española: 90, asiática: 20, francesa: 0 })).toBe('Española ♥, Italiana, Asiática')
    expect(cuisinesLine({})).toBeNull()
    expect(cuisinesLine(null)).toBeNull()
  })

  it('puts together what nobody likes, once each', () => {
    expect(dislikesOfHouse([['Pimiento', 'cilantro'], null, ['pimiento ', 'hígado'], undefined])).toEqual(['Pimiento', 'cilantro', 'hígado'])
  })
})
