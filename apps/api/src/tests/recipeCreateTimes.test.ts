/**
 * PRO-1114 — a recipe written in /recipes/new without times gets them from
 * its steps on POST /recipes, like Mimo's `create_recipe`, marked as
 * estimated; a time the author gave is kept.
 */
import { describe, expect, it } from 'vitest'
import { withEstimatedTimes } from '../routes/recipes.js'
import { TIMES_ESTIMATED_TAG } from '../services/householdRecipeTimes.js'

const steps = [
  { index: 0, text: 'Pica la cebolla y el pimiento.' },
  { index: 1, text: 'Sofríe la cebolla 10 minutos.' },
  { index: 2, text: 'Añade las lentejas y deja a fuego lento 30 minutos.' },
]

describe('withEstimatedTimes', () => {
  it('no times → preparación, cocción and trabajo from the steps, tagged as estimated', () => {
    const out = withEstimatedTimes({ steps, internalTags: [] })
    expect(out.prepTime).toBeGreaterThan(0)
    expect(out.cookTime).toBeGreaterThanOrEqual(30)
    expect(out.activeTime).toBe(out.prepTime)
    expect(out.internalTags).toEqual([TIMES_ESTIMATED_TAG])
  })

  it('a time given is kept as it is, without the tag', () => {
    const body = { steps, prepTime: 15, internalTags: [] }
    expect(withEstimatedTimes(body)).toBe(body)
  })

  it('no steps and no times → nothing to estimate', () => {
    const body = { steps: [], internalTags: [] }
    expect(withEstimatedTimes(body)).toBe(body)
  })
})
