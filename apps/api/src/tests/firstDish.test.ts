/**
 * Reenfoque (2026-12-11; specs/menus.md): who signs up at night lands on a
 * «Hoy» with no dish, because the first menu starts with the next meal. The
 * day says «Hoy no hay nada que cocinar. Tu primer plato es mañana.» and
 * takes you there; never on a day the household doesn't cook, nor when
 * today has a dish. Pure logic of apps/web/src/lib/firstDish.ts.
 */
import { describe, expect, it } from 'vitest'
import { dayHasDish, firstDishLine, nextDishAfterToday } from '../../../web/src/lib/firstDish'

const dish = { dishes: [{ kind: 'recipe', recipeId: 'r1' }] }
const emptySlot = { dishes: [] }
const empty = {}
const withDinner = { dinner: dish } as any
const week = (filled: number[]) => Array.from({ length: 7 }, (_, i) => (filled.includes(i) ? withDinner : empty)) as any[]

describe('«Hoy» without dishes says when the first one comes', () => {
  it('a day with an empty slot has no dish; a written dish or a recipe counts', () => {
    expect(dayHasDish({ lunch: emptySlot } as any)).toBe(false)
    expect(dayHasDish({ lunch: { dishes: [{ kind: 'note', text: 'Pizza' }] } } as any)).toBe(true)
    expect(dayHasDish(undefined)).toBe(false)
  })

  it('Thursday empty, dishes from Friday: «Tu primer plato es mañana»', () => {
    const next = nextDishAfterToday(week([4, 5, 6]), [], 3)
    expect(next).toEqual({ weekOffset: 0, day: 4, daysAway: 1, afterEarlierDishes: false })
    expect(firstDishLine(next!, 'viernes')).toBe('Tu primer plato es mañana.')
  })

  it('further away it names the day; with dishes earlier in the week it is the «próximo»', () => {
    const next = nextDishAfterToday(week([0, 5]), [], 2)
    expect(next).toEqual({ weekOffset: 0, day: 5, daysAway: 3, afterEarlierDishes: true })
    expect(firstDishLine(next!, 'sábado')).toBe('Tu próximo plato es el sábado.')
    expect(firstDishLine({ daysAway: 3, afterEarlierDishes: false }, 'sábado')).toBe('Tu primer plato es el sábado.')
  })

  it('nothing left this week: the next week counts (Sunday → Monday is «mañana»)', () => {
    const next = nextDishAfterToday(week([]), [], 6, { days: week([0, 1]) })
    expect(next).toEqual({ weekOffset: 1, day: 0, daysAway: 1, afterEarlierDishes: false })
  })

  it('no line when today has a dish, is a day the household doesn\'t cook, or nothing comes', () => {
    expect(nextDishAfterToday(week([3, 4]), [], 3)).toBeNull()
    expect(nextDishAfterToday(week([4]), [3], 3)).toBeNull()
    expect(nextDishAfterToday(week([]), [], 3, { days: week([]) })).toBeNull()
    expect(nextDishAfterToday(week([4]), [], -1)).toBeNull()
  })

  it('skips the days marked «no cocino» when looking ahead', () => {
    expect(nextDishAfterToday(week([4, 5]), [4], 3)?.day).toBe(5)
  })
})
