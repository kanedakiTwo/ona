/**
 * PRO-1034 «Manos libres» across the app (apps/web/src/lib/mimoHandsFree.ts,
 * apps/web/src/lib/mimoChange.ts): outside cook mode hands-free ends after 5
 * minutes without anybody speaking (in cook mode it doesn't); back from the
 * background it's paused, or off after 10 minutes away; «Parar» said out
 * loud ends it; and what Mimo changed becomes the bar's chip.
 */
import { describe, expect, it } from 'vitest'
import {
  HANDS_FREE_AWAY_OFF_MS,
  HANDS_FREE_IDLE_OFF_MS,
  handsFreeAfterSilence,
  handsFreeOnReturn,
  isStopPhrase,
} from '../../../web/src/lib/mimoHandsFree'
import { changeChipFrom } from '../../../web/src/lib/mimoChange'

const COOK = '/recipes/0b7c3a52-1111-4222-8333-944455556666/cook'

describe('5 minutes of silence', () => {
  it('outside cook mode a silence means listen again, until 5 minutes', () => {
    expect(HANDS_FREE_IDLE_OFF_MS).toBe(5 * 60_000)
    for (const path of ['/menu', '/recipes', '/recipes/abc', '/shopping', '/profile', null]) {
      expect(handsFreeAfterSilence(path, null, 0)).toBe('listen-again')
      expect(handsFreeAfterSilence(path, null, HANDS_FREE_IDLE_OFF_MS - 1)).toBe('listen-again')
      expect(handsFreeAfterSilence(path, null, HANDS_FREE_IDLE_OFF_MS)).toBe('stop')
    }
  })

  it('in cook mode it never turns off by silence', () => {
    expect(handsFreeAfterSilence(COOK, null, HANDS_FREE_IDLE_OFF_MS)).toBe('listen-again')
    expect(handsFreeAfterSilence(COOK, null, 10 * HANDS_FREE_IDLE_OFF_MS)).toBe('listen-again')
  })

  it('a mic error stops it anywhere', () => {
    expect(handsFreeAfterSilence('/menu', 'No encuentro ningún micrófono.', 0)).toBe('stop')
  })
})

describe('handsFreeOnReturn', () => {
  it('paused when back within 10 minutes, off after', () => {
    expect(handsFreeOnReturn(1_000)).toBe('paused')
    expect(handsFreeOnReturn(HANDS_FREE_AWAY_OFF_MS - 1)).toBe('paused')
    expect(handsFreeOnReturn(HANDS_FREE_AWAY_OFF_MS)).toBe('off')
  })
})

describe('isStopPhrase', () => {
  it('«Parar» and «Para, Mimo» end hands-free', () => {
    for (const t of ['Parar', 'para', 'Para.', 'Para, Mimo', 'Mimo, para', '¡Párate!', 'Para ya', 'Stop']) {
      expect(isStopPhrase(t), t).toBe(true)
    }
  })

  it('a sentence that only contains «para» is a question for Mimo', () => {
    for (const t of ['Para cenar, ¿qué hay?', 'Algo para el martes', 'Parar la lavadora', '']) {
      expect(isStopPhrase(t), t).toBe(false)
    }
  })
})

describe('changeChipFrom', () => {
  it('a menu change: «Martes, cena: Lentejas», to the menu', () => {
    expect(changeChipFrom('menu', { change: { date: '2026-12-15', meal: 'dinner', dish: 'Lentejas' } })).toEqual({
      label: 'Martes, cena: Lentejas',
      href: '/menu',
    })
    expect(changeChipFrom('menu', { change: { date: '2026-12-13', meal: 'lunch' } })?.label).toBe('Domingo, comida')
  })

  it('no change, no chip', () => {
    expect(changeChipFrom('menu', { days: [] })).toBeNull()
    expect(changeChipFrom('text', { change: { date: '2026-12-15', meal: 'dinner' } })).toBeNull()
    expect(changeChipFrom(undefined, null)).toBeNull()
    expect(changeChipFrom('menu', { change: { date: 'mañana', meal: 'dinner' } })).toBeNull()
  })
})
