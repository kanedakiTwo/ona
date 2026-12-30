/**
 * PRO-1194 · The creator's recipes in the first menu of whoever comes with her
 * link: which link counts for which recipe, how they go into the week, and
 * the count of `/admin/usage`. The generator end to end (a `cr-` sign-up,
 * an allergy) is in `creatorFirstMenu.smoke.ts`.
 */
import { describe, expect, it } from 'vitest'
import type { DayMenu, RecipeDish } from '@ona/shared'
import { buildCreatorRecipeReport, creatorRefMatches, ensureCreatorRecipes, normalizeCreatorRef } from '../services/creatorRecipes.js'

const dish = (recipeId: string, extra: Partial<RecipeDish> = {}): RecipeDish => ({ kind: 'recipe', recipeId, recipeName: recipeId, course: 'main', ...extra })
const week = (): DayMenu[] =>
  Array.from({ length: 7 }, (_, i) => ({ lunch: { dishes: [dish(`l${i}`)] }, dinner: { dishes: [dish(`d${i}`)] } }))
const idsOf = (days: DayMenu[]) => days.flatMap((d) => Object.values(d).flatMap((s) => (s?.dishes ?? []).map((x) => (x.kind === 'recipe' ? x.recipeId : ''))))

describe('creatorRefMatches', () => {
  it('her own link, and the link with the network, count; another creator does not', () => {
    expect(creatorRefMatches('cr-maria', ['cr-maria'])).toBe(true)
    expect(creatorRefMatches('cr-maria', ['cr-maria-ig'])).toBe(true)
    expect(creatorRefMatches('CR-Maria ', ['cr-maria'])).toBe(true)
    expect(creatorRefMatches('cr-maria', ['cr-mariana'])).toBe(false)
    expect(creatorRefMatches('cr-maria', ['cr-ana'])).toBe(false)
    expect(creatorRefMatches('cr-maria', [])).toBe(false)
  })

  it('without a recipe ref or with something that is not a creator link, nothing', () => {
    expect(creatorRefMatches(null, ['cr-maria'])).toBe(false)
    expect(creatorRefMatches('crema', ['crema'])).toBe(false)
    expect(normalizeCreatorRef('cr-')).toBeNull()
    expect(normalizeCreatorRef(' Cr-Irene_Family_Home ')).toBe('cr-irene_family_home')
  })
})

describe('ensureCreatorRecipes', () => {
  const ids = new Set(['c1', 'c2', 'c3', 'c4'])
  const pool = ['c1', 'c2', 'c3', 'c4']
  const pickFirst = (_d: number, _m: string, used: Set<string>) => {
    const id = pool.find((p) => !used.has(p))
    return id ? { id, name: id, course: 'main' as const } : undefined
  }

  it('puts up to three, one per day, Monday first and dinner before lunch', () => {
    const { days, placed } = ensureCreatorRecipes(week(), { ids, want: 3, pick: pickFirst })
    expect(placed).toBe(3)
    expect(days[0].dinner!.dishes[0]).toMatchObject({ recipeId: 'c1' })
    expect(days[1].dinner!.dishes[0]).toMatchObject({ recipeId: 'c2' })
    expect(days[2].dinner!.dishes[0]).toMatchObject({ recipeId: 'c3' })
    expect(idsOf(days).filter((id) => ids.has(id))).toHaveLength(3)
  })

  it('the ones already drawn count, and their day is not used again', () => {
    const start = week()
    start[3].lunch = { dishes: [dish('c4')] }
    const { days, placed } = ensureCreatorRecipes(start, { ids, want: 3, pick: pickFirst })
    expect(placed).toBe(2)
    expect(days[3].dinner!.dishes[0]).toMatchObject({ recipeId: 'd3' })
    expect(idsOf(days).filter((id) => ids.has(id))).toHaveLength(3)
  })

  it('none fits the slot (pick finds nothing) → the week stays as it was', () => {
    const start = week()
    const { days, placed } = ensureCreatorRecipes(start, { ids, want: 3, pick: () => undefined })
    expect(placed).toBe(0)
    expect(days).toBe(start)
  })

  it('never a skipped slot, a skipped day, a táper, a batch dish or a dish the household chose', () => {
    const start = week()
    start[0].dinner = { dishes: [dish('fav')] }
    start[1].dinner = { dishes: [dish('d1', { variant: 'freezer' })] }
    start[1].lunch = { dishes: [dish('l1', { batchDate: '2026-11-30' })] }
    const { days } = ensureCreatorRecipes(start, {
      ids,
      want: 3,
      pick: pickFirst,
      keep: (d) => d.recipeId === 'fav',
      skipSlot: (dayIndex) => dayIndex === 2,
      skippedDays: new Set([3]),
    })
    expect(days[0].dinner!.dishes[0]).toMatchObject({ recipeId: 'fav' })
    expect(days[0].lunch!.dishes[0]).toMatchObject({ recipeId: 'c1' })
    expect(days[1].dinner!.dishes[0]).toMatchObject({ recipeId: 'd1' })
    expect(days[1].lunch!.dishes[0]).toMatchObject({ recipeId: 'l1' })
    expect(days[2].dinner!.dishes[0]).toMatchObject({ recipeId: 'd2' })
    expect(days[3].dinner!.dishes[0]).toMatchObject({ recipeId: 'd3' })
    expect(days[4].dinner!.dishes[0]).toMatchObject({ recipeId: 'c2' })
    expect(days[5].dinner!.dishes[0]).toMatchObject({ recipeId: 'c3' })
  })

  it('want 0 (the first week already took them) → nothing', () => {
    expect(ensureCreatorRecipes(week(), { ids, want: 0, pick: pickFirst }).placed).toBe(0)
  })
})

describe('buildCreatorRecipeReport', () => {
  it('her recipes against the rest of the catalogue, counts only', () => {
    const report = buildCreatorRecipeReport(2, [
      { kind: 'creator', metric: 'inMenu', count: 5 },
      { kind: 'creator', metric: 'cooked', count: 2 },
      { kind: 'catalogue', metric: 'inMenu', count: 20 },
      { kind: 'catalogue', metric: 'swappedOut', count: 4 },
      { kind: 'catalogue', metric: 'cooked', count: 3 },
    ])
    expect(report).toEqual({
      households: 2,
      creator: { inMenu: 5, swappedOut: 0, cooked: 2 },
      catalogue: { inMenu: 20, swappedOut: 4, cooked: 3 },
    })
  })
})
