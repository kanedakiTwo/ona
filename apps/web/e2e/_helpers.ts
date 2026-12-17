/**
 * Shared helpers for the Playwright E2E suite.
 */

import { expect, type Locator, type Page } from '@playwright/test'
import { listSafeDay, madridMondayIn, pinnedDay } from './_clock'

/**
 * The web sign-up (2026-12-11) up to «¿Hay algo que no coméis?»: household
 * and «¿Cómo cocináis entre semana?» as they come (the simplest marked).
 * With `registerFreshUser` the cards count as shown, so «¿Hay algo que no
 * coméis?» is the last screen and its button says «Empezar». Call it on
 * /onboarding.
 */
export async function walkAltaToRestrictions(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: /cuántos coméis en casa/i })).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: /^siguiente$/i }).click()
  await expect(page.getByTestId('onboarding-cooking')).toBeVisible()
  await page.getByRole('button', { name: /^siguiente$/i }).click()
  await expect(page.getByTestId('onboarding-restrictions')).toBeVisible()
}

/**
 * «Empezar» on the last screen of the sign-up, then the wait: with nothing
 * to read it goes to /menu by itself; with what it understood (a diet, an
 * allergy, a dislike) it waits for «Ver mi menú».
 */
export async function finishAlta(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^empezar$/i }).click()
  const view = page.getByTestId('onboarding-wait').getByRole('button', { name: 'Ver mi menú' })
  await expect
    .poll(async () => /\/menu/.test(page.url()) || (await view.isVisible()), { timeout: 60_000 })
    .toBe(true)
<<<<<<< a612557b46a856bac0e8a93268c781b49c5f005c
  // The wait can re-render the button or go to /menu by itself mid-click (the
  // button gets detached and a plain click waits out the test): tap again
  // with a short timeout until the route changes.
  await expect(async () => {
    if (!/\/menu/.test(page.url())) await view.click({ timeout: 5_000 }).catch(() => {})
    await expect(page).toHaveURL(/\/menu/, { timeout: 5_000 })
  }).toPass({ timeout: 45_000 })
=======
  // The wait can still go to /menu by itself right then: the button is gone, and that is fine.
  if (!/\/menu/.test(page.url())) await view.click({ timeout: 10_000 }).catch(() => {})
  await expect(page).toHaveURL(/\/menu/, { timeout: 30_000 })
>>>>>>> 78e78bb128e87a70607dc603a59e23945dc54fe3
}

/** Unique-per-run identifier — keeps DB state from colliding between specs. */
export function uniqueId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

/**
 * Fill a controlled form and keep re-filling until its submit button enables.
 *
 * `next dev` serves the SSR HTML before React has hydrated. A `fill()` that
 * lands in that window sets the DOM value but not React state, so the
 * auth forms (whose submit is `disabled` while any field is empty) stay
 * disabled forever — the spec then dies on a 30 s click timeout. Re-filling
 * until React reflects the values makes the step deterministic instead of
 * timing-dependent.
 */
export async function fillUntilEnabled(
  submit: Locator,
  fill: () => Promise<void>,
  timeout = 15_000,
): Promise<void> {
  await expect(async () => {
    await fill()
    await expect(submit).toBeEnabled({ timeout: 1_000 })
  }).toPass({ timeout })
}

export interface TestCreds {
  username: string
  email: string
  password: string
}

export function freshCreds(): TestCreds {
  const id = uniqueId()
  const username = `e2e_${id}`
  return { username, email: `${username}@test.local`, password: 'e2epass123' }
}

/**
 * Fill /register (already loaded) and click "Crear cuenta". Does not wait
 * for the redirect — callers assert where they expect to land.
 *
 * Inputs are targeted by position/type (the first input is the username),
 * which keeps working whatever the labels say.
 */
export async function submitRegisterForm(page: Page, creds: TestCreds): Promise<void> {
  // Closed beta (PRO-27): sign up through the e2e campaign link (global-setup.ts).
  await useE2ECampaign(page)
  const form = page.locator('form')
  const submit = form.getByRole('button', { name: /^crear cuenta/i })
  await fillUntilEnabled(submit, async () => {
    await form.locator('input').nth(0).fill(creds.username)
    await form.locator('input[type="email"]').fill(creds.email)
    await form.locator('input[type="password"]').fill(creds.password)
    await form.getByRole('checkbox', { name: 'Tengo 14 años o más' }).check()
  })
  await submit.click()
}

/** Fill /login (already loaded) and click "Entrar". */
export async function submitLoginForm(page: Page, creds: Pick<TestCreds, 'username' | 'password'>): Promise<void> {
  const form = page.locator('form')
  const submit = form.getByRole('button', { name: /^entrar/i })
  await fillUntilEnabled(submit, async () => {
    await form.locator('input').nth(0).fill(creds.username)
    await form.locator('input[type="password"]').fill(creds.password)
  })
  await submit.click()
}

/**
 * Generate a fresh test user and register them via the UI.
 *
 * New accounts get the «Primeros pasos» guide over /menu (PRO-07). It would
 * cover the screen in every spec that isn't about it, so it is marked as
 * seen here; `first-steps.spec.ts` passes `{ keepFirstSteps: true }`.
 *
 * /menu shows one notice at a time, safety first (`lib/menuNotices.ts`): a new
 * account without the health-data consent gets «No tenemos tus alergias…»,
 * which would hold back the notice each spec is about. It is marked as seen
 * on this browser; `health-consent.spec.ts` passes `{ keepHealthNotice: true }`.
 *
 * The account starts with its email unconfirmed (Correo comprobado,
 * specs/auth.md), so /menu would also offer «Confirma tu correo»; it is
 * hidden on this browser as «Ahora no» does; `email-confirm.spec.ts` passes
 * `{ keepEmailNotice: true }`.
 */
export async function registerFreshUser(
  page: Page,
  opts: { keepFirstSteps?: boolean; keepTaste?: boolean; keepHealthNotice?: boolean; keepEmailNotice?: boolean; emailDomain?: string } = {},
): Promise<TestCreds> {
  const fresh = freshCreds()
  if (!opts.keepHealthNotice) await page.addInitScript(() => localStorage.setItem('ona.health.notice.seen', '1'))
  if (!opts.keepEmailNotice) await page.addInitScript(() => localStorage.setItem('ona.emailNotice.hiddenUntil', String(Date.now() + 864e5)))
  // Red de tiendas: @red.test.local accounts are the only ones with RED_TIENDAS_EMAILS in CI.
  const creds = opts.emailDomain ? { ...fresh, email: `${fresh.username}@${opts.emailDomain}` } : fresh
  await page.goto('/register')
  await Promise.all([
    page.waitForURL(/\/onboarding|\/menu/, { timeout: 20_000 }),
    submitRegisterForm(page, creds),
  ])
  if (!opts.keepFirstSteps) await skipFirstSteps(page)
  if (!opts.keepTaste) await skipTasteOffer(page)
  return creds
}

/**
 * The repertoire intake (D-1037; before, «Afina tu menú», PRO-146) comes
 * first in the sign-up and, for accounts onboarded without it, «Novedad»
 * and the cards over /menu. Every spec that isn't about them marks the
 * sign-up step as already shown (same endpoint the sign-up step calls) and
 * closes the repertoire card, which turns them all off;
 * `afina-tu-menu.spec.ts` and `repertoire-intake.spec.ts` pass `{ keepTaste: true }`. Specs that reach /onboarding must navigate
 * there after this (they all `page.goto('/onboarding')`).
 */
export async function skipTasteOffer(page: Page): Promise<void> {
  const apiUrl = process.env.API_URL ?? 'http://localhost:8765'
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  if (!token) return
  const res = await page.request.post(`${apiUrl}/taste/offers`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { event: 'onboarding' },
  })
  if (!res.ok()) throw new Error(`taste offer failed: ${res.status()} ${await res.text()}`)
  // D-1037: and the one-time «Que tu menú se parezca a tu casa» card on /menu.
  const dismissed = await page.request.post(`${apiUrl}/taste/repertoire/dismiss`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {},
  })
  if (!dismissed.ok()) throw new Error(`repertoire dismiss failed: ${dismissed.status()} ${await dismissed.text()}`)
}

/**
 * Mark the «Primeros pasos» guide (PRO-07) as seen for the logged-in user,
 * through the same endpoint the guide's "Saltar" calls.
 */
export async function skipFirstSteps(page: Page): Promise<void> {
  const apiUrl = process.env.API_URL ?? 'http://localhost:8765'
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const userRaw = await page.evaluate(() => localStorage.getItem('ona_user'))
  if (!token || !userRaw) return
  const userId = JSON.parse(userRaw).id as string
  const res = await page.request.post(`${apiUrl}/user/${userId}/first-steps`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok()) throw new Error(`first-steps failed: ${res.status()} ${await res.text()}`)
}

/**
 * Skip onboarding by hitting the API directly with a sane default body. The
 * onboarding page is a 5-step form with option-button-driven steps that
 * each auto-advance on click — automating it through the UI is brittle and
 * slow. The dedicated `registration-onboarding.spec.ts` exercises the UI
 * surface (it just asserts we land somewhere valid); every other spec uses
 * this helper to skip ahead to `/menu` reliably.
 */
export async function completeOnboarding(
  page: Page,
  opts: { keepFirstSteps?: boolean; keepTaste?: boolean } = {},
): Promise<void> {
  const apiUrl = process.env.API_URL ?? 'http://localhost:8765'

  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const userRaw = await page.evaluate(() => localStorage.getItem('ona_user'))
  if (!token || !userRaw) return
  const userId = JSON.parse(userRaw).id as string

  const res = await page.request.post(`${apiUrl}/user/${userId}/onboarding`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      adults: 1,
      kidsCount: 0,
      cookingFreq: 'daily',
      restrictions: [],
      priority: 'healthy',
    },
  })
  // Fail loudly: this used to send a stale payload and get a silent 400.
  if (!res.ok()) throw new Error(`onboarding failed: ${res.status()} ${await res.text()}`)
  // Specs that sign up without registerFreshUser (closed-beta) land here.
  if (!opts.keepFirstSteps) await skipFirstSteps(page)
  if (!opts.keepTaste) await skipTasteOffer(page)

  // Reflect onboardingDone in the local copy so AuthProvider doesn't bounce
  // us back to /onboarding on the next navigation.
  await page.evaluate(() => {
    const raw = localStorage.getItem('ona_user')
    if (!raw) return
    const u = JSON.parse(raw)
    u.onboardingDone = true
    localStorage.setItem('ona_user', JSON.stringify(u))
  })

  await page.goto('/menu')
}

/**
 * Closed beta (PRO-27): the register form takes the campaign code from
 * `?campana=` or, after a detour, from sessionStorage. Put the e2e campaign
 * there so any /register (with or without ?next=) signs up through it.
 */
export async function useE2ECampaign(page: Page): Promise<void> {
  const code = process.env.E2E_CAMPAIGN_CODE
  if (!code) return
  await page.evaluate((c) => sessionStorage.setItem('ona.campana', c), code)
}

/** Body extras for API-level `POST /register` calls in specs. */
export function e2eInvite(): { inviteCode?: string } {
  return process.env.E2E_CAMPAIGN_CODE ? { inviteCode: process.env.E2E_CAMPAIGN_CODE } : {}
}

type WeekMenu = { id: string; days: Record<string, { dishes?: { kind: string; recipeId?: string }[] } | undefined>[] }

/**
 * Add `meal` to `day` with a recipe (the slot must be absent or empty). The
 * API leaves it empty when its matcher finds nothing — the small CI
 * catalogue runs out of free recipes — so then pin one of the week's.
 */
export async function addMealWithRecipe(
  page: Page,
  headers: Record<string, string>,
  menu: WeekMenu,
  day: number,
  meal: string,
) {
  const apiUrl = process.env.API_URL ?? 'http://localhost:8765'
  const url = `${apiUrl}/menu/${menu.id}/day/${day}/meal/${meal}`
  const r = await page.request.post(url, { headers })
  if (r.ok()) {
    const after = (await r.json()) as WeekMenu
    if (after.days[day]?.[meal]?.dishes?.some((d) => d.kind === 'recipe')) return r
  }
  const recipeId = menu.days
    .flatMap((d) => Object.values(d ?? {}))
    .flatMap((s) => s?.dishes ?? [])
    .find((d) => d.kind === 'recipe')?.recipeId
  return page.request.post(url, { headers, data: { recipeId } })
}

/**
 * The menu of `weekStart` with a recipe on each `[day, meal]` of `slots`
 * (0 = Monday), as `GET /menu` returns it afterwards.
 *
 * `POST /menu/generate` fills the week from Monday on, and with the small CI
 * catalogue it runs out of recipes before the end of the week: Friday's
 * dinner and the weekend usually come back empty (PRO-186). A spec that reads
 * a given day puts its dishes there itself instead of trusting the generator
 * (or skipping): the slots that already have a recipe are left as they are.
 */
export async function menuWithRecipesOn(
  page: Page,
  headers: Record<string, string>,
  userId: string,
  weekStart: string,
  slots: Array<[day: number, meal: string]>,
) {
  const apiUrl = process.env.API_URL ?? 'http://localhost:8765'
  // The specs read it as plain JSON (recipeName, servings, …).
  const getMenu = async (): Promise<any> => (await page.request.get(`${apiUrl}/menu/${userId}/${weekStart}`, { headers })).json()
  const menu = (await getMenu()) as WeekMenu
  let changed = false
  for (const [day, meal] of slots) {
    if (menu.days?.[day]?.[meal]?.dishes?.some((d) => d.kind === 'recipe')) continue
    if (menu.days?.[day]?.[meal]) {
      const del = await page.request.delete(`${apiUrl}/menu/${menu.id}/day/${day}/meal/${meal}`, { headers })
      expect(del.ok(), `empty ${meal} on day ${day}: ${del.status()}`).toBeTruthy()
    }
    const add = await addMealWithRecipe(page, headers, menu, day, meal)
    expect(add.ok(), `add ${meal} on day ${day}: ${add.status()}`).toBeTruthy()
    changed = true
  }
  return changed ? getMenu() : menu
}

/**
 * Generate the pinned week's menu (`pinnedDay()`) so that the shopping list
 * from the pinned day has rows at any hour: a recipe on the pinned day and
 * one at dinner on `listSafeDay()` (the day after, or the pinned day when the
 * day after is the real «today»).
 *
 * Why: `pinClock` pins the browser, not the API, and `GET /shopping-list`
 * drops the meals of the API's real «today» that are already past (lunch
 * from 16:00, dinner from 23:00 Madrid). On a real Friday evening — Friday is
 * the default pinned day — a list whose only dish was Friday's lunch came
 * back empty and the /shopping specs failed (CI red from 16:00 Madrid on
 * 2026-10-23).
 */
export async function generateWeekWithListRows(page: Page) {
  const apiUrl = process.env.API_URL ?? 'http://localhost:8765'
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const user = JSON.parse((await page.evaluate(() => localStorage.getItem('ona_user'))) ?? '{}')
  const day = pinnedDay()
  const { weekStart, dayIdx } = day
  const headers = { Authorization: `Bearer ${token}` }
  const res = await page.request.post(`${apiUrl}/menu/generate`, { headers, data: { userId: user.id, weekStart } })
  expect(res.ok(), `menu/generate ${res.status()}`).toBeTruthy()

  const menu = (await (await page.request.get(`${apiUrl}/menu/${user.id}/${weekStart}`, { headers })).json()) as WeekMenu
  const pinnedHasRecipe = Object.values(menu.days?.[dayIdx] ?? {}).some((slot) => slot?.dishes?.some((d) => d.kind === 'recipe'))
  const slots: Array<[number, string]> = pinnedHasRecipe ? [] : [[dayIdx, 'lunch']]
  slots.push([listSafeDay(dayIdx), 'dinner'])
  await menuWithRecipesOn(page, headers, user.id, weekStart, slots)
  return day
}

/**
 * A finger swipe from `from` to `to` (CDP touch events, so the page sees
 * pointerType "touch"). The section swipe (SwipeNavigator) answers only to
 * touch and pen since 2026-10-21: a mouse drag is a text selection or a slip,
 * not a swipe. Chromium only.
 */
export async function touchSwipe(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
  steps = 12,
): Promise<void> {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y }] })
  for (let i = 1; i <= steps; i++) {
    const x = from.x + ((to.x - from.x) * i) / steps
    const y = from.y + ((to.y - from.y) * i) / steps
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] })
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await cdp.detach()
}

/**
 * PRO-1364: «Primeros pasos» waits for the first menu (over a blank week it
 * covered «Decir mis alergias»). A new account's first /menu is this week or,
 * at the weekend, the next one: generate both, then open /menu.
 */
export async function generateFirstMenu(page: Page): Promise<void> {
  const apiUrl = process.env.API_URL ?? 'http://localhost:8765'
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const user = JSON.parse((await page.evaluate(() => localStorage.getItem('ona_user'))) ?? '{}')
  for (const weekStart of [madridMondayIn(0), madridMondayIn(1)]) {
    const res = await page.request.post(`${apiUrl}/menu/generate`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { userId: user.id, weekStart },
    })
    expect(res.ok(), `menu/generate ${weekStart}: ${res.status()}`).toBeTruthy()
  }
  await page.goto('/menu')
}

/**
 * Gives every line of the list `from`→`to` a price (1 €), so the € total card
 * shows: since 2026-12-11 it only shows once a line has a price. Prices are
 * remembered per product, so shorter ranges inside this one keep them.
 */
export async function priceEveryLine(page: Page, headers: Record<string, string>, from: string, to: string) {
  const apiUrl = process.env.API_URL ?? 'http://localhost:8765'
  const res = await page.request.get(`${apiUrl}/shopping-list?from=${from}&to=${to}`, { headers })
  expect(res.ok(), `shopping-list ${res.status()}`).toBeTruthy()
  const list = (await res.json()) as { id: string; items?: Array<{ id: string }> }
  for (const item of list.items ?? []) {
    const r = await page.request.patch(`${apiUrl}/shopping-list/${list.id}/item/${encodeURIComponent(item.id)}`, {
      headers,
      data: { pricePerUnit: 1 },
    })
    expect(r.ok(), `price ${item.id}: ${r.status()}`).toBeTruthy()
  }
}

/**
 * From an open one-dish meal sheet to the recipe picker (2026-12-11): «Elegir
 * otro» on top on a day to come; today, «Cambiar» → «Elegir otro». Until then
 * it was «Elegir yo».
 */
export async function chooseOtherRecipe(page: Page): Promise<void> {
  const sheet = page.getByRole('dialog')
  const change = sheet.getByRole('button', { name: /^cambiar$/i })
  const other = sheet.getByRole('button', { name: /^elegir otro$/i })
  await expect(change.or(other).first()).toBeVisible()
  if (await change.count()) await change.click()
  await page.getByRole('dialog').getByRole('button', { name: /^elegir otro$/i }).click()
}

/**
 * Correo comprobado (specs/auth.md): open the «Confirma tu correo» link of the
 * last email sent to `email` (the welcome or «Reenviar»), read from the fake
 * Resend of global-setup.ts. Needs `E2E_MAIL_URL` (CI and test-e2e.sh); returns
 * false without it so the caller can skip.
 */
export async function confirmEmailFromMail(page: Page, email: string): Promise<boolean> {
  const mailUrl = process.env.E2E_MAIL_URL
  if (!mailUrl) return false
  let path: string | undefined
  await expect(async () => {
    const msgs = (await (await page.request.get(`${mailUrl}/__messages?to=${encodeURIComponent(email)}`)).json()) as Array<{ text: string }>
    path = [...msgs].reverse().map((m) => m.text.match(/\/confirmar-correo\?t=[\w.%-]+/)?.[0]).find(Boolean)
    expect(path, 'an email with the «Confirma tu correo» link').toBeTruthy()
  }).toPass({ timeout: 15_000 })
  await page.goto(path!)
  await expect(page.getByTestId('email-confirmed')).toBeVisible({ timeout: 15_000 })
  return true
}
