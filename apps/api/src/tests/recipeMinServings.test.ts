/** recipe_notes.min_servings: what the API stores for "siempre la cocino para al menos N". */
import { describe, expect, it, vi } from 'vitest'

vi.mock('../db/connection.js', () => ({ db: {}, pool: {} }))

import { applyNotesPatch, sanitizeMinServings } from '../services/recipeNotesStore.js'
import { minServingsFloor, minServingsStart, stepMinServings } from '@ona/shared'

describe('sanitizeMinServings', () => {
  it('keeps whole servings 1..24, otherwise null', () => {
    expect(sanitizeMinServings(6)).toBe(6)
    expect(sanitizeMinServings(4.4)).toBe(4)
    expect(sanitizeMinServings(0)).toBeNull()
    expect(sanitizeMinServings(25)).toBeNull()
    expect(sanitizeMinServings('6')).toBeNull()
    expect(sanitizeMinServings(null)).toBeNull()
  })
})

describe('applyNotesPatch', () => {
  const base = { notes: null, rating: null, substitutions: null, customTags: [], ingredientOverrides: [], minServings: null }
  it('sets and clears the minimum without touching the rest', () => {
    const set = applyNotesPatch({ ...base, rating: 4 }, { minServings: 6 })
    expect(set).toMatchObject({ minServings: 6, rating: 4 })
    expect(applyNotesPatch(set, { minServings: null }).minServings).toBeNull()
    expect(applyNotesPatch(set, { notes: 'x' }).minServings).toBe(6)
  })
})

/**
 * The recipe detail's counter (2026-12-15, «¿La haces siempre en cantidad
 * para guardar?»): «Sí» starts at the household's servings + 2 and it never
 * goes below + 1 — a minimum at or under what the household eats does nothing.
 */
describe('the minimum-servings counter', () => {
  it('starts at the household + 2', () => {
    expect(minServingsStart(1)).toBe(3)
    expect(minServingsStart(2)).toBe(4)
    expect(minServingsStart(4)).toBe(6)
  })
  it('never goes below the household + 1, nor above 24', () => {
    expect(minServingsFloor(2)).toBe(3)
    expect(stepMinServings(4, -1, 2)).toBe(3)
    expect(stepMinServings(3, -1, 2)).toBe(3)
    expect(stepMinServings(4, 1, 2)).toBe(5)
    expect(stepMinServings(24, 1, 2)).toBe(24)
    expect(minServingsStart(23)).toBe(24)
  })
  it('an old minimum under the floor goes up to it with +', () => {
    expect(stepMinServings(1, 1, 2)).toBe(3)
  })
  it('an unknown household counts as 1', () => {
    expect(minServingsFloor(Number.NaN)).toBe(2)
    expect(minServingsFloor(0)).toBe(2)
  })
})
