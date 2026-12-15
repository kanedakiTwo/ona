/**
 * «Tu semana tipo», 2026-12-15 (Miguel): each day keeps both limits at once,
 * each optional — «Preparar» (the cook's own time) and «Total» (to the table)
 * — and the menu keeps to both: a recipe goes in when it fits the two. Until
 * then a day kept one («Preparar 20 min · Total sin límite»).
 *
 * And the households that never answered the time question (they cooked with
 * no limit, «Sin prisa») get «Lo mínimo», the answer the sign-up comes marked
 * with: migration 0129, which only writes it where there is no
 * `time_available` at all.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { fitsTimeBudget, mergeTimeAvailable, timeAvailableForChoice, timeBudgetsByDay, toDayTimeBudget, type DayMenu, type DayTemplate, type DayTimeBudget } from '@ona/shared'
import { buildRandomMenu } from '../services/menuGenerator.js'
import { weekTimeBudgets } from '../services/onboardingPreferences.js'
import type { RecipeWithCourse } from '../services/matchableRecipes.js'

const recipe = (id: string, activeTime: number, totalTime: number) =>
  ({
    id,
    name: `Plato ${id}`,
    meals: ['lunch', 'dinner'],
    seasons: [],
    frequency: null,
    tags: [],
    allergens: [],
    course: 'main',
    activeTime,
    totalTime,
    ingredients: [{ ingredientId: `i-${id}`, ingredientName: `verdura ${id}`, quantity: 100, unit: 'g', allergenTags: [] }],
  }) as unknown as RecipeWithCourse

const lunchDinner: DayTemplate[] = Array.from({ length: 7 }, () => ({ lunch: true, dinner: true }))

function weekIds(recipes: RecipeWithCourse[], budgets: Record<number, DayTimeBudget>): string[] {
  const days: DayMenu[] = buildRandomMenu(lunchDinner, recipes, 'winter', [], new Set(), {}, undefined, undefined, undefined, undefined, undefined, budgets).days
  return days.flatMap((d) => Object.values(d).flatMap((s) => (s?.dishes ?? []).flatMap((x) => (x.kind === 'recipe' ? [x.recipeId] : []))))
}

describe('a day with both limits', () => {
  // 20 min of work and 45 in total, every day.
  const both: Record<number, DayTimeBudget> = Object.fromEntries(Array.from({ length: 7 }, (_, d) => [d, { activo: 20, total: 45 }]))
  const fits = Array.from({ length: 20 }, (_, i) => recipe(`ok${i}`, 15, 40))
  const slowStew = recipe('guiso-lento', 15, 120) // little work, but long to the table
  const quickButBusy = recipe('mucho-trabajo', 40, 40) // soon on the table, but 40 min of work

  it('a recipe that keeps to «preparar» but not to «total» stays out, and the other way round', () => {
    expect(fitsTimeBudget({ activeTime: 15, totalTime: 120 }, { activo: 20, total: 45 })).toBe(false)
    expect(fitsTimeBudget({ activeTime: 40, totalTime: 40 }, { activo: 20, total: 45 })).toBe(false)
    expect(fitsTimeBudget({ activeTime: 15, totalTime: 40 }, { activo: 20, total: 45 })).toBe(true)
    for (let i = 0; i < 10; i++) {
      const ids = weekIds([...fits, slowStew, quickButBusy], both)
      expect(ids.length).toBe(14)
      expect(ids).not.toContain('guiso-lento')
      expect(ids).not.toContain('mucho-trabajo')
    }
  })

  it('each limit alone lets in what only breaks the other', () => {
    expect(fitsTimeBudget({ activeTime: 15, totalTime: 120 }, { activo: 20 })).toBe(true)
    expect(fitsTimeBudget({ activeTime: 40, totalTime: 40 }, { total: 45 })).toBe(true)
    const onlyThese = [slowStew, quickButBusy]
    const prepOnly = weekIds(onlyThese, Object.fromEntries(Array.from({ length: 7 }, (_, d) => [d, { activo: 20 }])))
    expect(prepOnly.filter((id) => id === 'guiso-lento').length).toBeGreaterThan(0)
  })

  it('reads what households saved before: one limit stays that limit', () => {
    expect(toDayTimeBudget({ mode: 'activo', minutes: 20 })).toEqual({ activo: 20 })
    expect(toDayTimeBudget({ mode: 'total', minutes: 30 })).toEqual({ total: 30 })
    expect(toDayTimeBudget(30)).toEqual({ total: 30 })
    expect(toDayTimeBudget({ activo: 20, total: 0 })).toEqual({ activo: 20 })
    expect(toDayTimeBudget({ activo: 0 })).toBeNull()
  })
})

describe('Mimo changes only the day and the limit it names', () => {
  const stored = { jueves: { activo: 20 }, viernes: { activo: 20, total: 45 }, sabado: { mode: 'activo', minutes: 20 } }

  it('«los jueves, una hora en total» keeps Thursday’s 20 min of work, and the other days', () => {
    const next = mergeTimeAvailable(stored, { jueves: { total: 60 } })
    expect(next).toEqual({ jueves: { activo: 20, total: 60 }, viernes: { activo: 20, total: 45 }, sabado: { activo: 20 } })
  })

  it('0 takes one limit away; both at 0, or an older 0, leave the day with none', () => {
    expect(mergeTimeAvailable(stored, { viernes: { total: 0 } }).viernes).toEqual({ activo: 20 })
    expect(mergeTimeAvailable(stored, { viernes: { activo: 0, total: 0 } }).viernes).toBeUndefined()
    expect(mergeTimeAvailable(stored, { viernes: { mode: 'total', minutes: 0 } }).viernes).toBeUndefined()
    // An older shape says one limit: a number is the total.
    expect(mergeTimeAvailable(stored, { jueves: 30 }).jueves).toEqual({ activo: 20, total: 30 })
  })
})

describe('a household that never answered the time question gets «Lo mínimo» (migration 0129)', () => {
  const sql = readFileSync(join(__dirname, '../db/migrations/0129_time_lo_minimo.sql'), 'utf8')
  const value = JSON.parse(sql.match(/'(\{.*\})'::jsonb/)![1])

  it('writes the sign-up’s «Lo mínimo» Monday to Friday (20 min of work) and leaves the weekend with no limit', () => {
    const weekdays = Object.fromEntries(Object.entries(timeAvailableForChoice('lo_minimo')).slice(0, 5))
    expect(value).toEqual(weekdays)
    expect(Object.keys(value)).toEqual(['lunes', 'martes', 'miercoles', 'jueves', 'viernes'])
    expect(timeBudgetsByDay(value)).toEqual(Object.fromEntries([0, 1, 2, 3, 4].map((d) => [d, { activo: 20 }])))
  })

  it('only where nothing is saved (an answer, even «Sin prisa», stays), and no menu is touched', () => {
    expect(sql).toMatch(/NOT EXISTS \(SELECT 1 FROM "user_memories" m WHERE m\."user_id" = u\."id" AND m\."key" = 'time_available'\)/)
    expect(sql).toMatch(/ON CONFLICT \("user_id", "key"\) DO NOTHING/)
    expect(sql).toMatch(/"onboarding_done" = true/)
    const statements = sql.replace(/^--.*$/gm, '')
    expect(statements).not.toMatch(/"menus"/)
    expect(statements).not.toMatch(/\bUPDATE\b|\bDELETE\b/i)
  })

  it('the menu then keeps Monday to Friday to 20 min of work, the weekend free; an explicit «Sin prisa» still has no limit', () => {
    const t = weekTimeBudgets(value, {})
    expect([0, 1, 2, 3, 4, 5, 6].map((d) => t[d])).toEqual([...Array.from({ length: 5 }, () => ({ activo: 20 })), undefined, undefined])
    const days: DayMenu[] = buildRandomMenu(lunchDinner, [...Array.from({ length: 14 }, (_, i) => recipe(`facil${i}`, 15, 90)), recipe('largo', 45, 60)], 'winter', [], new Set(), {}, undefined, undefined, undefined, undefined, undefined, t).days
    const weekday = days.slice(0, 5).flatMap((d) => Object.values(d).flatMap((s) => (s?.dishes ?? []).flatMap((x) => (x.kind === 'recipe' ? [x.recipeId] : []))))
    expect(weekday).not.toContain('largo')
    expect(weekTimeBudgets({}, {})).toEqual({})
  })
})
