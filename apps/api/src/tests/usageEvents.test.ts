/**
 * Product analytics (specs/metrics.md "Usage events"): which request or skill
 * becomes which event, that props never carry free text, and that the
 * assistant's own loopback calls are not counted twice.
 */
import { describe, expect, it } from 'vitest'
import {
  INTERNAL_CALL_HEADER,
  USAGE_EVENTS,
  channelOfMode,
  routeUsageEvent,
  sanitizeProps,
  skillUsageEvents,
  trackEvent,
  urlImportProps,
} from '../services/usageEvents.js'

const req = (method: string, path: string, body: any = {}, headers: Record<string, string> = {}) => ({
  method,
  path,
  body,
  get: (h: string) => headers[h.toLowerCase()],
})

describe('sanitizeProps', () => {
  it('keeps slugs, finite numbers and booleans only', () => {
    expect(sanitizeProps({ source: 'url', orders: 2, withSource: true })).toEqual({ source: 'url', orders: 2, withSource: true })
  })

  it('drops free text, URLs, emails, phones, nested objects and odd keys', () => {
    expect(
      sanitizeProps({
        note: 'le sube el azúcar a Antonio',
        url: 'https://example.com/receta',
        email: 'ana@example.com',
        phone: '+34 600 111 222',
        nested: { a: 1 },
        'Bad Key': 'x',
        n: Number.NaN,
      }),
    ).toBeNull()
  })

  it('caps the number of keys', () => {
    const many = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`k${i}`, i]))
    expect(Object.keys(sanitizeProps(many) ?? {})).toHaveLength(8)
  })
})

describe('routeUsageEvent (web requests)', () => {
  it('«Cocinar ahora»: proposal, choose and a cook from the menu', () => {
    expect(routeUsageEvent(req('POST', '/cook-now/proposal', { minutes: 30, servings: 2, canBuy: false }))).toEqual({ name: 'cook_now_proposed', props: { canBuy: false }, channel: 'web' })
    // The «Con lo que tienes» card asks the same route: not a proposal anyone asked for.
    expect(routeUsageEvent(req('POST', '/cook-now/proposal', { minutes: null, servings: 2, canBuy: false, requirePantryUse: true }))).toBeNull()
    expect(routeUsageEvent(req('POST', '/cook-now/choose', { recipeId: 'r', servings: null, displacedTo: 2 }))).toEqual({ name: 'cook_now_chosen', props: { displaced: true }, channel: 'web' })
    expect(routeUsageEvent(req('POST', '/cook-logs', { recipeId: 'r', menuId: 'm' }))).toEqual({ name: 'meal_cooked', props: { fromMenu: true }, channel: 'web' })
    expect(routeUsageEvent(req('POST', '/cook-logs', { recipeId: 'r' }))).toEqual({ name: 'meal_cooked', props: { fromMenu: false }, channel: 'web' })
  })

  it('PRO-106: «Por WhatsApp» in onboarding counts; the code from Perfil does not', () => {
    expect(routeUsageEvent(req('POST', '/whatsapp/link-code', { from: 'onboarding' }))).toEqual({ name: 'onboarding_whatsapp_chosen', channel: 'web' })
    expect(routeUsageEvent(req('POST', '/whatsapp/link-code'))).toBeNull()
    expect(routeUsageEvent(req('POST', '/whatsapp/link-code', { from: 'perfil' }))).toBeNull()
  })

  it('maps the tracked routes to their events, channel web', () => {
    // PRO-1024: with the «antes de planificar» counts (zero without a weekPlan).
    expect(routeUsageEvent(req('POST', '/menu/generate'))).toEqual({ name: 'menu_generated', channel: 'web', props: { mealsOut: 0, guests: 0, fridge: 0 } })
    // 2026-12-09: the week that filled itself with the semana tipo on opening, and the answers over it.
    expect(routeUsageEvent(req('POST', '/menu/generate', { auto: true }))?.props).toEqual({ mealsOut: 0, guests: 0, fridge: 0, auto: true })
    expect(routeUsageEvent(req('POST', '/menu/m1/week-plan', { weekPlan: { mealsOut: [{ day: 3, meal: 'dinner' }], guests: [{ day: 5, diners: 6 }] } }))).toEqual({
      name: 'meal_adjusted',
      channel: 'web',
      props: { what: 'week_plan', mealsOut: 1, guests: 1 },
    })
    expect(routeUsageEvent(req('POST', '/user/u1/onboarding'))?.name).toBe('onboarding_completed')
    expect(routeUsageEvent(req('GET', '/shopping-list'))?.name).toBe('shopping_list_viewed')
    expect(routeUsageEvent(req('GET', '/shopping-list/m1'))?.name).toBe('shopping_list_viewed')
    expect(routeUsageEvent(req('POST', '/cook-logs'))?.name).toBe('meal_cooked')
    // PRO-188: opening cook mode on the web.
    expect(routeUsageEvent(req('POST', '/usage/cook-mode-started'))).toEqual({ name: 'cook_mode_started', channel: 'web' })
    expect(routeUsageEvent(req('POST', '/shop-orders/prepare'))?.name).toBe('shop_order_prepared')
    expect(routeUsageEvent(req('POST', '/recipes', { sourceUrl: 'https://x' }))).toEqual({ name: 'recipe_created', channel: 'web', props: { withSource: true } })
  })

  it('a meal swap says whether the user picked the recipe', () => {
    expect(routeUsageEvent(req('PUT', '/menu/m1/day/2/meal/dinner', { recipeId: 'r1' }))?.props).toEqual({ target: 'meal', how: 'picked' })
    expect(routeUsageEvent(req('PUT', '/menu/m1/day/2/meal/dinner'))?.props).toEqual({ target: 'meal', how: 'auto' })
    expect(routeUsageEvent(req('POST', '/menu/m1/day/2/meal/dinner/dish/0/regenerate'))?.props).toEqual({ target: 'dish', how: 'auto' })
  })

  it('recipe imports carry the source, never the URL', () => {
    expect(routeUsageEvent(req('POST', '/recipes/extract-from-image'))?.props).toEqual({ source: 'photo' })
    expect(routeUsageEvent(req('POST', '/recipes/extract-from-url', { url: 'https://www.instagram.com/p/abc' }))?.props).toEqual({ source: 'social', kind: 'instagram' })
    expect(routeUsageEvent(req('POST', '/recipes/extract-from-url', { url: 'https://youtu.be/xyz' }))?.props).toEqual({ source: 'url', kind: 'youtube' })
  })

  it('the web chat counts a Mimo message, voice when spoken', () => {
    expect(routeUsageEvent(req('POST', '/assistant/u1/chat', { mode: 'text' }))).toEqual({ name: 'mimo_message', channel: 'web' })
    expect(routeUsageEvent(req('POST', '/assistant/u1/chat', { mode: 'voice' }))?.channel).toBe('voice')
  })

  it('first steps: completed vs skipped from the body; an old client without it is not counted', () => {
    expect(routeUsageEvent(req('POST', '/user/u1/first-steps', { outcome: 'completed' }))?.name).toBe('first_steps_completed')
    expect(routeUsageEvent(req('POST', '/user/u1/first-steps', { outcome: 'skipped' }))?.name).toBe('first_steps_skipped')
    expect(routeUsageEvent(req('POST', '/user/u1/first-steps', {}))).toBeNull()
  })

  it('first steps: the step it was left or finished on (2026-12-15), only a known one', () => {
    expect(routeUsageEvent(req('POST', '/user/u1/first-steps', { outcome: 'skipped', step: 'recetas' }))).toMatchObject({ name: 'first_steps_skipped', props: { step: 'recetas' } })
    expect(routeUsageEvent(req('POST', '/user/u1/first-steps', { outcome: 'completed', step: 'mimo' }))).toMatchObject({ name: 'first_steps_completed', props: { step: 'mimo' } })
    // An unknown step (or an old client without one) still counts, without it.
    const unknown = routeUsageEvent(req('POST', '/user/u1/first-steps', { outcome: 'skipped', step: 'cualquier cosa' }))
    expect(unknown?.name).toBe('first_steps_skipped')
    expect(unknown?.props).toBeUndefined()
  })

  it('ignores reads and routes that are not tracked', () => {
    expect(routeUsageEvent(req('GET', '/menu/u1/2026-10-12'))).toBeNull()
    expect(routeUsageEvent(req('GET', '/shopping-list/l1/totals'))).toBeNull()
    expect(routeUsageEvent(req('POST', '/recipes/r1/copy'))).toBeNull()
  })

  it("skips the assistant's own loopback calls (counted by the skill runner instead)", () => {
    expect(routeUsageEvent(req('GET', '/shopping-list', {}, { [INTERNAL_CALL_HEADER]: '1' }))).toBeNull()
    expect(routeUsageEvent(req('POST', '/cook-logs', {}, { [INTERNAL_CALL_HEADER]: '1' }))).toBeNull()
  })
})

// The product-action events only: every tool with data also leaves `mimo_skill_used` (PRO-1022, mimoSkillUsed.test.ts).
const actionEvents = (...args: Parameters<typeof skillUsageEvents>) => skillUsageEvents(...args).filter((e) => e.name !== 'mimo_skill_used')

describe('skillUsageEvents (Mimo)', () => {
  it('maps the skills that do something to events', () => {
    expect(actionEvents('generate_weekly_menu', { data: {} }, 'whatsapp')).toEqual([{ name: 'menu_generated', props: { mealsOut: 0, guests: 0, fridge: 0 } }])
    expect(actionEvents('complete_onboarding', { data: {} }, 'whatsapp').map((e) => e.name)).toEqual(['onboarding_completed', 'menu_generated'])
    // Reenfoque (2026-12-11): the WhatsApp sign-up says which time it saved and whether it was the default «Lo mínimo».
    expect(actionEvents('complete_onboarding', { data: { weekdayCooking: 'lo_minimo', timeDefault: true } }, 'whatsapp')[0]).toEqual({ name: 'onboarding_completed', props: { weekdayCooking: 'lo_minimo', timeDefault: true } })
    expect(actionEvents('complete_onboarding', { data: { weekdayCooking: 'sin_prisa', timeDefault: false } }, 'whatsapp')[0]).toEqual({ name: 'onboarding_completed', props: { weekdayCooking: 'sin_prisa' } })
    expect(actionEvents('complete_onboarding', { data: { weekdayCooking: null, timeDefault: false } }, 'whatsapp')[0]).toEqual({ name: 'onboarding_completed' })
    expect(actionEvents('start_cooking_mode', { data: { recipeId: 'r' } }, 'voice')).toEqual([{ name: 'cook_mode_started' }])
    expect(actionEvents('log_cooked', { data: {} }, 'web')).toEqual([{ name: 'meal_cooked' }])
    expect(actionEvents('swap_meal', { data: {} }, 'web', { recipeName: 'lentejas' })).toEqual([{ name: 'meal_swapped', props: { target: 'meal', how: 'picked' } }])
  })

  it('PRO-188: «ya lo hemos comido» (mark_meal_eaten, eaten: true) counts as cooked; un-marking does not', () => {
    expect(actionEvents('mark_meal_eaten', { data: {} }, 'whatsapp', { meal: 'lunch', eaten: true })).toEqual([{ name: 'meal_cooked', props: { via: 'eaten' } }])
    expect(actionEvents('mark_meal_eaten', { data: {} }, 'web', { meal: 'lunch', eaten: false })).toEqual([])
    expect(skillUsageEvents('mark_meal_eaten', { data: null }, 'web', { meal: 'lunch', eaten: true })).toEqual([])
  })

  it('a recipe link sent over WhatsApp is whatsapp_url; a reel is social', () => {
    expect(actionEvents('import_recipe_from_url', { data: {} }, 'whatsapp', { url: 'https://cocina.example/receta' })[0].props).toEqual({ source: 'whatsapp_url', kind: 'article' })
    expect(actionEvents('import_recipe_from_url', { data: {} }, 'whatsapp', { url: 'https://vm.tiktok.com/abc' })[0].props).toEqual({ source: 'social', kind: 'tiktok' })
  })

  it('"not found" results (data: null) and shop orders with nothing prepared do not count', () => {
    expect(skillUsageEvents('swap_meal', { data: null }, 'web')).toEqual([])
    expect(actionEvents('prepare_shop_orders', { data: { navigateTo: '/compra/tiendas' } }, 'whatsapp')).toEqual([])
    expect(actionEvents('prepare_shop_orders', { data: { orderIds: ['a', 'b'] } }, 'whatsapp')).toEqual([{ name: 'shop_order_prepared', props: { orders: 2 } }])
    expect(actionEvents('get_todays_menu', { data: {} }, 'web')).toEqual([])
  })
})

describe('helpers', () => {
  it('channelOfMode', () => {
    expect(channelOfMode('whatsapp')).toBe('whatsapp')
    expect(channelOfMode('voice')).toBe('voice')
    expect(channelOfMode('text')).toBe('web')
    expect(channelOfMode('onboarding')).toBe('web')
    expect(channelOfMode(undefined)).toBe('web')
  })

  it('urlImportProps survives garbage', () => {
    expect(urlImportProps('not a url', 'web')).toEqual({ source: 'url', kind: 'unknown' })
  })

  it('trackEvent never throws, even with an unknown event name or junk', () => {
    expect(() => trackEvent('nope' as any, { userId: 'x', props: { a: 'b' } })).not.toThrow()
    expect(() => trackEvent(USAGE_EVENTS[0], { props: null })).not.toThrow()
  })
})
