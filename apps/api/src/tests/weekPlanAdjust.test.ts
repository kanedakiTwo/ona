/**
 * 2026-12-09 · «La semana tipo, aplicada»: a week opens already made with the
 * household's semana tipo, and «¿Alguna comida fuera de casa?» / «¿Viene
 * alguien?» are answered over it. The answers change that week in place: the
 * meal out goes, the day with guests gets its diners, every other dish stays.
 */
import { describe, expect, it } from 'vitest'
import { generateMenuSchema, weekPlanAdjustSchema, type DayMenu, type LockedSlots } from '@ona/shared'
import { adjustWeekInPlace } from '../services/weekPlan.js'
import { weekIsUnfilled } from '../services/menuWeek.js'
import { fullWeekTypeDays, type WeekTypeDays } from '@ona/shared'
import { openWeekAction } from '../../../web/src/lib/blankWeek'

const dish = (recipeId: string) => ({ kind: 'recipe' as const, recipeId, recipeName: recipeId, role: 'principal' as const })
const week = (): DayMenu[] =>
  Array.from({ length: 7 }, (_, d) => ({
    lunch: { dishes: [dish(`comida-${d}`)] },
    dinner: { dishes: [dish(`cena-${d}`)] },
  })) as unknown as DayMenu[]

describe('adjustWeekInPlace', () => {
  it('a meal out goes; every other meal keeps its dish', () => {
    const before = week()
    const { days, removed } = adjustWeekInPlace(before, {}, { mealsOut: [{ day: 3, meal: 'dinner' }] })
    expect(days[3].dinner).toBeUndefined()
    expect(removed).toBe(1)
    for (let d = 0; d < 7; d++) {
      expect(days[d].lunch).toEqual(before[d].lunch)
      if (d !== 3) expect(days[d].dinner).toEqual(before[d].dinner)
    }
    // Pure: the week given is not touched.
    expect(before[3].dinner).toBeDefined()
  })

  it('a day out with no meal takes the whole day', () => {
    const { days, removed } = adjustWeekInPlace(week(), {}, { mealsOut: [{ day: 5 }] })
    expect(Object.keys(days[5])).toEqual([])
    expect(removed).toBe(2)
  })

  it('guests set the diners of that day\'s meals («Solo hoy: N»), dishes untouched', () => {
    const before = week()
    const { days, resized } = adjustWeekInPlace(before, {}, { guests: [{ day: 5, diners: 6 }] })
    expect(days[5].lunch?.servings).toBe(6)
    expect(days[5].dinner?.servings).toBe(6)
    expect(days[5].lunch?.dishes).toEqual(before[5].lunch?.dishes)
    expect(days[4].lunch?.servings).toBeUndefined()
    expect(resized).toBe(2)
  })

  it('guests on one meal only touch that meal; on a meal the day lacks, nothing', () => {
    const { days, resized } = adjustWeekInPlace(week(), {}, { guests: [{ day: 6, meal: 'lunch', diners: 8 }, { day: 6, meal: 'breakfast', diners: 8 }] })
    expect(days[6].lunch?.servings).toBe(8)
    expect(days[6].dinner?.servings).toBeUndefined()
    expect(days[6].breakfast).toBeUndefined()
    expect(resized).toBe(1)
  })

  it('a meal that is out gets no guests, and its lock goes with it', () => {
    const locked: LockedSlots = { '2': { dinner: true, lunch: true } }
    const out = adjustWeekInPlace(week(), locked, { mealsOut: [{ day: 2, meal: 'dinner' }], guests: [{ day: 2, diners: 5 }] })
    expect(out.days[2].dinner).toBeUndefined()
    expect(out.days[2].lunch?.servings).toBe(5)
    expect(out.locked).toEqual({ '2': { lunch: true } })
  })

  it('nothing answered, or days that are not there: the same week', () => {
    const before = week()
    expect(adjustWeekInPlace(before, {}, {}).days).toEqual(before)
    expect(adjustWeekInPlace(before, {}, { mealsOut: [{ day: 9 as never, meal: 'lunch' }] }).removed).toBe(0)
  })
})

describe('the body', () => {
  it('takes meals out and guests, never the fridge (that redoes the week)', () => {
    const ok = weekPlanAdjustSchema.safeParse({ weekPlan: { mealsOut: [{ day: 3, meal: 'dinner' }], guests: [{ day: 5, diners: 6 }] } })
    expect(ok.success).toBe(true)
    const parsed = weekPlanAdjustSchema.parse({ weekPlan: { mealsOut: [], fridgeText: 'medio calabacín' } })
    expect('fridgeText' in parsed.weekPlan).toBe(false)
    expect(weekPlanAdjustSchema.safeParse({ weekPlan: { guests: [{ day: 5, diners: 99 }] } }).success).toBe(false)
  })
  it('`auto` is part of POST /menu/generate', () => {
    const body = { userId: '00000000-0000-4000-8000-000000000001', weekStart: '2026-12-14', auto: true }
    expect(generateMenuSchema.parse(body).auto).toBe(true)
  })
})

describe('weekIsUnfilled: the empty row a visit left, not a week emptied on purpose', () => {
  const empty = [{ lunch: { dishes: [] }, dinner: { dishes: [] } }] as unknown as DayMenu[]
  it('no row at all, or only empty rows never generated', () => {
    expect(weekIsUnfilled([], false)).toBe(true)
    expect(weekIsUnfilled([{ days: empty }], false)).toBe(true)
  })
  it('an older row with dishes («Vaciar semana» keeps it as history): emptied on purpose', () => {
    expect(weekIsUnfilled([{ days: empty }, { days: week() }], false)).toBe(false)
  })
  it('a week with dishes is not unfilled', () => {
    expect(weekIsUnfilled([{ days: week() }], false)).toBe(false)
  })
  it('a week that was generated once and came out empty is not tried again', () => {
    expect(weekIsUnfilled([{ days: empty }], true)).toBe(false)
  })
})

describe('openWeekAction: what /menu does with a week when it opens it', () => {
  // A household that said something: legumbres on Monday's lunch.
  const withType = ((): WeekTypeDays => {
    const days = fullWeekTypeDays(null)
    days[0].lunch = { options: [{ kind: 'type', type: 'legumbres' }] }
    return days
  })()
  const base = { isPastWeek: false, weekTypeLoading: false, weekType: withType, tried: false }

  it('no menu and a semana tipo → the week is made with it, no button', () => {
    expect(openWeekAction({ ...base, menu: null })).toBe('fill')
  })
  it('the empty row an older visit left is filled too', () => {
    expect(openWeekAction({ ...base, menu: { neverFilled: true, hasDishes: false } })).toBe('fill')
  })
  it('a week emptied on purpose («Vaciar semana») stays blank', () => {
    expect(openWeekAction({ ...base, menu: { hasDishes: false } })).toBe('none')
  })
  it('a week with dishes is left alone', () => {
    expect(openWeekAction({ ...base, menu: { hasDishes: true } })).toBe('none')
  })
  it('without a semana tipo: the empty week to fill, as before', () => {
    expect(openWeekAction({ ...base, weekType: fullWeekTypeDays(null), menu: null })).toBe('scaffold')
    expect(openWeekAction({ ...base, weekType: undefined, menu: null })).toBe('scaffold')
    expect(openWeekAction({ ...base, weekType: fullWeekTypeDays(null), menu: { neverFilled: true, hasDishes: false } })).toBe('none')
  })
  it('waits for the semana tipo before writing anything', () => {
    expect(openWeekAction({ ...base, weekTypeLoading: true, weekType: undefined, menu: null })).toBe('wait')
  })
  it('a past week, or a read that failed, never writes', () => {
    expect(openWeekAction({ ...base, isPastWeek: true, menu: null })).toBe('none')
    expect(openWeekAction({ ...base, menu: undefined })).toBe('none')
  })
  it('tried once in this visit: never again, and no empty week on top', () => {
    expect(openWeekAction({ ...base, tried: true, menu: null })).toBe('none')
    expect(openWeekAction({ ...base, tried: true, menu: { neverFilled: true, hasDishes: false } })).toBe('none')
  })
})
