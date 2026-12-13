/**
 * Reenfoque (2026-12-10): «Lo mínimo · Cosas sencillas: veinte minutos y a
 * la mesa», the first answer to «Entre semana, ¿cómo te gusta cocinar?» in
 * the web sign-up, and the one that comes marked (2026-12-11). It stores 20
 * minutes of work (hands-on time; 15 until 2026-12-11) the seven days,
 * without the «sin prisa» weekend of the other answers. The browser flow is
 * apps/web/e2e/onboarding-cooking-time.spec.ts.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  COOKING_STYLES,
  COOKING_WEEKDAYS,
  MINIMAL_ACTIVE_MINUTES,
  WEEKDAY_COOKING_CHOICES,
  WEEKDAY_COOKING_LABELS,
  onboardingDraftSchema,
  onboardingSchema,
  recipeActiveMinutes,
  timeAvailableForChoice,
  type DayMenu,
  type DayTemplate,
} from '@ona/shared'
import { buildRandomMenu } from '../services/menuGenerator.js'
import { weekTimeBudgets } from '../services/onboardingPreferences.js'
import { routeUsageEvent } from '../services/usageEvents.js'
import { twinProfile } from '../services/menuTwins.js'
import type { RecipeWithCourse } from '../services/matchableRecipes.js'
import { COOKING_DEFAULTS, onboardingSubmitPayload } from '../../../web/src/lib/onboardingSteps'

const recipe = (id: string, activeTime: number, extra: Partial<RecipeWithCourse> = {}) =>
  ({
    id,
    name: `Plato ${id}`,
    meals: ['lunch', 'dinner'],
    seasons: [],
    frequency: null,
    tags: [],
    allergens: [],
    course: null,
    activeTime,
    totalTime: activeTime + 20,
    ingredients: [{ ingredientId: `i-${id}`, ingredientName: `verdura ${id}`, quantity: 100, unit: 'g', allergenTags: [] }],
    ...extra,
  }) as unknown as RecipeWithCourse

const lunchDinner: DayTemplate[] = Array.from({ length: 7 }, () => ({ lunch: true, dinner: true }))
const dishes = (days: DayMenu[]) =>
  days.flatMap((d, day) => Object.entries(d).flatMap(([meal, s]) => (s?.dishes ?? []).flatMap((x) => (x.kind === 'recipe' ? [{ day, meal, id: x.recipeId }] : []))))

/** The weekly draw as generateMenu does it: the stored answer → per-day limits → buildRandomMenu. */
function week(pool: RecipeWithCourse[], restrictions: string[] = []) {
  const budgets = weekTimeBudgets(timeAvailableForChoice('lo_minimo'), {})
  return buildRandomMenu(lunchDinner, pool, 'autumn', restrictions, new Set(), {}, undefined, undefined, undefined, undefined, undefined, budgets).days
}

describe('«Lo mínimo»: the answer and its limit', () => {
  it('is the first answer, with its words', () => {
    expect(WEEKDAY_COOKING_CHOICES[0]).toBe('lo_minimo')
    expect(WEEKDAY_COOKING_LABELS.lo_minimo).toEqual({ label: 'Lo mínimo', desc: 'Cosas sencillas: veinte minutos y a la mesa' })
  })

  it('stores 20 minutes of work the seven days, weekend included', () => {
    expect(MINIMAL_ACTIVE_MINUTES).toBe(20)
    const stored = timeAvailableForChoice('lo_minimo')
    expect(Object.keys(stored)).toEqual([...COOKING_WEEKDAYS])
    for (const d of COOKING_WEEKDAYS) expect(stored[d]).toEqual({ mode: 'activo', minutes: 20 })
    expect(Object.keys(weekTimeBudgets(stored, {})).map(Number)).toEqual([0, 1, 2, 3, 4, 5, 6])
  })

  it('the other answers keep the weekend «sin prisa»', () => {
    expect(Object.keys(timeAvailableForChoice('rapido'))).toEqual(['lunes', 'martes', 'miercoles', 'jueves', 'viernes'])
    expect(timeAvailableForChoice('poco_trabajo').lunes).toEqual({ mode: 'activo', minutes: 20 })
    expect(timeAvailableForChoice('sin_prisa')).toEqual({})
  })

  it('a household that has it is a «Lo mínimo» twin; the same 20 min Monday to Friday only is «poco rato»', () => {
    const base = { adults: 2, kidsCount: 0, restrictions: [], cookingStyle: 'daily', weeklyBudgetEur: null, cuisineBias: null, swappedTypes: [] }
    expect(twinProfile({ ...base, timeAvailable: timeAvailableForChoice('lo_minimo') } as any).weekdayCooking).toBe('lo_minimo')
    expect(twinProfile({ ...base, timeAvailable: timeAvailableForChoice('poco_trabajo') } as any).weekdayCooking).toBe('poco_trabajo')
    expect(twinProfile({ ...base, timeAvailable: { lunes: { mode: 'activo', minutes: 15 } } } as any).weekdayCooking).toBe('poco_trabajo')
  })
})

describe('«Lo mínimo»: the sign-up form against the schema (contract)', () => {
  const form = readFileSync(new URL('../../../web/src/components/onboarding/OnboardingFlow.tsx', import.meta.url), 'utf8')
  /** The answers «¿Cómo cocináis en casa?» opens with, untouched: only «Siguiente» pressed. */
  const untouched = { adults: 2, kidsCount: 0, freezesMeatFish: null, shopper: null, cookingNote: '', ...COOKING_DEFAULTS }

  it('the form draws its answers from the schema’s own list, so every answer it sends is valid', () => {
    expect(form).toMatch(/WEEKDAY_COOKING_CHOICES\.map\(/)
    expect(form).toContain('WEEKDAY_COOKING_LABELS[value]')
    expect(form).toContain('onboardingSubmitPayload(data,')
  })

  it('«Lo mínimo» and «Cocino cada día» come marked, and a draft’s own answers win (reenfoque, one screen)', () => {
    expect(COOKING_DEFAULTS).toEqual({ weekdayCooking: 'lo_minimo', cookingStyle: 'daily' })
    expect(form).toContain('weekdayCooking: draft?.weekdayCooking ?? COOKING_DEFAULTS.weekdayCooking')
    expect(form).toContain('cookingStyle: draft?.cookingStyle ?? COOKING_DEFAULTS.cookingStyle')
  })

  it('only «Siguiente» on the merged screen: the real payload passes the schema with the same fields and values as before', () => {
    const payload = onboardingSubmitPayload(untouched, { consent: false, restrictions: [] })
    const parsed = onboardingSchema.parse(payload)
    expect(parsed).toMatchObject({ adults: 2, kidsCount: 0, restrictions: [], healthConsent: false, weekdayCooking: 'lo_minimo', cookingStyle: 'daily' })
    expect(Object.keys(payload).sort()).toEqual(
      ['adults', 'cookingNote', 'cookingStyle', 'freezesMeatFish', 'healthConsent', 'kidsCount', 'restrictions', 'shopper', 'weekdayCooking'],
    )
    // Freezing starts unanswered: nothing sent for it.
    expect(payload.freezesMeatFish).toBeUndefined()
  })

  it('every answer of the screen, the note, freezing, allergies with consent and the shopper pass too', () => {
    for (const weekdayCooking of WEEKDAY_COOKING_CHOICES) {
      for (const cookingStyle of COOKING_STYLES) {
        const payload = onboardingSubmitPayload(
          { ...untouched, weekdayCooking, cookingStyle, freezesMeatFish: 'sometimes', shopper: 'other', cookingNote: '  pasta los miércoles ' },
          { consent: true, restrictions: ['gluten'] },
        )
        expect(onboardingSchema.parse(payload)).toMatchObject({ weekdayCooking, cookingStyle, freezesMeatFish: 'sometimes', shopper: 'other', cookingNote: 'pasta los miércoles', restrictions: ['gluten'] })
      }
    }
    // Without the consent, what Mimo already saved stays (PRO-1042); 1 adult sends no shopper (PRO-383).
    const solo = onboardingSubmitPayload({ ...untouched, adults: 1, shopper: 'other' }, { consent: false, restrictions: ['gluten'], known: ['lactosa'] })
    expect(solo).toMatchObject({ restrictions: ['lactosa'], healthConsent: false })
    expect(solo.shopper).toBeUndefined()
  })

  it('the sign-up and its draft accept every answer, «lo_minimo» included', () => {
    const base = { adults: 2, kidsCount: 0, restrictions: [], cookingStyle: 'daily' }
    for (const weekdayCooking of WEEKDAY_COOKING_CHOICES) {
      expect(onboardingSchema.parse({ ...base, weekdayCooking }).weekdayCooking).toBe(weekdayCooking)
      const draft = { step: 4, adults: 2, kidsCount: 0, cookingStyle: 'daily', weekdayCooking, cookingNote: '' }
      expect(onboardingDraftSchema.parse(draft).weekdayCooking).toBe(weekdayCooking)
    }
    expect(onboardingSchema.safeParse({ ...base, weekdayCooking: 'minimo' }).success).toBe(false)
  })
})

describe('«Lo mínimo»: the week it makes', () => {
  it('with enough short recipes, every dish of the seven days asks 20 minutes of work or less', () => {
    const short = Array.from({ length: 20 }, (_, i) => recipe(`s${i}`, 5 + (i % 4) * 5))
    const long = Array.from({ length: 20 }, (_, i) => recipe(`l${i}`, 25 + i))
    const pool = [...short, ...long]
    const byId = new Map(pool.map((r) => [r.id, r]))
    for (let run = 0; run < 5; run++) {
      const got = dishes(week(pool))
      expect(got).toHaveLength(14)
      for (const d of got) expect(recipeActiveMinutes(byId.get(d.id)!)).toBeLessThanOrEqual(20)
      expect(got.some((d) => d.day >= 5)).toBe(true)
    }
  })

  it('with few short recipes the week is still complete: the closest ones first (≤ 30 min), never one that breaks an allergy', () => {
    const short = Array.from({ length: 4 }, (_, i) => recipe(`s${i}`, 10))
    const nearly = Array.from({ length: 12 }, (_, i) => recipe(`n${i}`, 25))
    const long = Array.from({ length: 12 }, (_, i) => recipe(`l${i}`, 90))
    const gluten = Array.from({ length: 6 }, (_, i) => recipe(`g${i}`, 5, { allergens: ['gluten'] }))
    const pool = [...short, ...nearly, ...long, ...gluten]
    for (let run = 0; run < 5; run++) {
      const got = dishes(week(pool, ['gluten']))
      expect(got).toHaveLength(14)
      expect(got.some((d) => d.id.startsWith('g'))).toBe(false)
      // 4 short + 10 of the 30-minute ones: the 90-minute dishes stay out.
      expect(got.some((d) => d.id.startsWith('l'))).toBe(false)
      expect(got.filter((d) => d.id.startsWith('s'))).toHaveLength(4)
    }
  })
})

describe('«Lo mínimo»: the growth line (alta → primer menú)', () => {
  it('onboarding_completed carries the answer, and only a known one', () => {
    const req = (body?: unknown) => ({ method: 'POST', path: '/user/u1/onboarding', body, headers: {} }) as any
    expect(routeUsageEvent(req({ weekdayCooking: 'lo_minimo' }))).toEqual({ name: 'onboarding_completed', props: { weekdayCooking: 'lo_minimo' }, channel: 'web' })
    expect(routeUsageEvent(req({ weekdayCooking: 'algo raro' }))).toEqual({ name: 'onboarding_completed', channel: 'web' })
    expect(routeUsageEvent(req())).toEqual({ name: 'onboarding_completed', channel: 'web' })
  })
})
