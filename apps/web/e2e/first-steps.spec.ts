/**
 * «Primeros pasos» (PRO-07): the first time a new account lands on /menu,
 * three steps over the real screen. Reenfoque (2026-12-11): the first one
 * lights up «Empezar a cocinar» of today's dish («Esto es lo de hoy. Tócalo
 * y te lo cuento paso a paso.»); with nothing today, the menu moves to the
 * next dish and says «Este es el próximo…»; over a blank week it doesn't
 * show. Then the shopping tab and Mimo's button (on screen, lit up).
 * Skippable; saved on the account (not the browser), so after skipping and
 * reloading it doesn't come back.
 * Accounts that predate it never see it: the column defaults to "seen", which
 * is the same state as an account that already skipped it (see
 * apps/api/src/tests/firstStepsPending.test.ts for the rule).
 * Mobile (390×844), the browser clock pinned to a weekday.
 */
import { test, expect, type Page } from '@playwright/test'
import { completeOnboarding, menuWithRecipesOn, registerFreshUser } from './_helpers'
import { pinClock } from './_clock'

const API = process.env.API_URL ?? 'http://localhost:8765'

test.use({ timezoneId: 'Europe/Madrid', viewport: { width: 390, height: 844 } })

async function session(page: Page) {
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const userId = await page.evaluate(() => JSON.parse(localStorage.getItem('ona_user') ?? '{}').id as string)
  return { headers: { Authorization: `Bearer ${token}` }, userId }
}

async function firstStepsPending(page: Page): Promise<boolean> {
  const { headers, userId } = await session(page)
  const res = await page.request.get(`${API}/user/${userId}`, { headers })
  expect(res.ok()).toBeTruthy()
  return Boolean((await res.json()).firstStepsPending)
}

/** The spotlight sits on the element of `selector` (+ 6 px on each side). */
async function expectSpotlightOn(page: Page, selector: string) {
  const spotlight = page.getByTestId('first-steps-spotlight')
  await expect(spotlight).toBeVisible({ timeout: 10_000 })
  await expect
    .poll(async () => {
      const s = await spotlight.boundingBox()
      const b = await page.evaluate((sel) => {
        const r = Array.from(document.querySelectorAll(sel))
          .map((el) => el.getBoundingClientRect())
          .find((x) => x.width > 0 && x.height > 0)
        return r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null
      }, selector)
      if (!b || !s) return false
      return (
        Math.abs(s.x + s.width / 2 - (b.x + b.width / 2)) < 3 &&
        Math.abs(s.y + s.height / 2 - (b.y + b.height / 2)) < 3 &&
        Math.abs(s.width - (b.width + 12)) < 3 &&
        Math.abs(s.height - (b.height + 12)) < 3
      )
    })
    .toBe(true)
}

/** A new account with the guide pending, on the pinned day (0 = Monday). */
async function newAccount(page: Page, weekday: number) {
  const day = await pinClock(page, weekday)
  await registerFreshUser(page, { keepFirstSteps: true })
  await completeOnboarding(page, { keepFirstSteps: true })
  return day
}

test('a new account: the guide starts at «Empezar a cocinar» of today, then the list and Mimo; skipped, it stays gone', async ({ page }) => {
  test.setTimeout(120_000)
  const { weekStart, dayIdx } = await newAccount(page, 2)
  // With the week still blank the guide doesn't show (it covered «Decir mis alergias»).
  await expect(page.getByTestId('menu-week-range')).toBeVisible({ timeout: 20_000 })
  await page.waitForTimeout(1_500)
  await expect(page.getByTestId('first-steps')).toHaveCount(0)

  const { headers, userId } = await session(page)
  const gen = await page.request.post(`${API}/menu/generate`, { headers, data: { userId, weekStart } })
  expect(gen.ok(), `menu/generate ${gen.status()}`).toBeTruthy()
  await menuWithRecipesOn(page, headers, userId, weekStart, [[dayIdx, 'lunch']])
  await page.goto('/menu')

  const guide = page.getByTestId('first-steps')
  await expect(guide).toBeVisible({ timeout: 20_000 })
  const dialog = guide.getByRole('dialog')
  await expect(dialog).toContainText('1 de 3')
  await expect(dialog.getByRole('heading')).toHaveText('Esto es lo de hoy. Tócalo y te lo cuento paso a paso.')
  // It lights up «Empezar a cocinar» of today's dish (not the «···» to change it).
  await expect(page.locator('[data-first-steps="dish"] [data-first-steps="cook"]')).toHaveText(/Empezar a cocinar/)
  await expectSpotlightOn(page, '[data-first-steps="dish"] [data-first-steps="cook"]')

  await dialog.getByRole('button', { name: 'Siguiente' }).click()
  await expect(dialog).toContainText('2 de 3')
  await expect(dialog.getByRole('heading')).toHaveText('Aquí tienes la lista de la compra: se hace sola')

  await dialog.getByRole('button', { name: 'Siguiente' }).click()
  await expect(dialog).toContainText('3 de 3')
  await expect(dialog.getByRole('heading')).toHaveText('Este es Mimo: pídele lo que quieras')
  // Mimo's button is on screen under the guide, and lit up.
  await expect(page.getByTestId('mimo-button')).toBeVisible()
  await expectSpotlightOn(page, '[data-testid="mimo-button"]')
  await expect(dialog.getByRole('button', { name: 'Entendido' })).toBeVisible()

  // Skip → gone, saved on the account. The request says it was skipped (not
  // finished): that feeds the first_steps_skipped usage event (specs/metrics.md).
  const dismissed = page.waitForRequest((r) => r.method() === 'POST' && /\/user\/[^/]+\/first-steps$/.test(r.url()))
  await dialog.getByRole('button', { name: 'Saltar' }).click()
  expect((await dismissed).postDataJSON()).toEqual({ outcome: 'skipped' })
  await expect(guide).toHaveCount(0)
  await expect.poll(() => firstStepsPending(page)).toBe(false)

  // Reload: the dismissal lives on the account, so it stays gone.
  await page.reload()
  await expect(page.getByTestId('menu-week-range')).toBeVisible({ timeout: 20_000 })
  await page.waitForTimeout(1_500)
  await expect(page.getByTestId('first-steps')).toHaveCount(0)
})

test('nothing today (signed up at night): «Hoy» says when the first dish comes, and the guide shows that one', async ({ page }) => {
  test.setTimeout(120_000)
  // Wednesday; the menu starts on Thursday.
  const { weekStart } = await newAccount(page, 2)
  const { headers, userId } = await session(page)
  const gen = await page.request.post(`${API}/menu/generate`, { headers, data: { userId, weekStart } })
  expect(gen.ok(), `menu/generate ${gen.status()}`).toBeTruthy()
  const menu = await menuWithRecipesOn(page, headers, userId, weekStart, [[3, 'lunch']])
  for (const day of [0, 1, 2]) {
    for (const meal of Object.keys(menu.days?.[day] ?? {})) {
      const del = await page.request.delete(`${API}/menu/${menu.id}/day/${day}/meal/${meal}`, { headers })
      expect(del.ok(), `empty ${meal} on day ${day}: ${del.status()}`).toBeTruthy()
    }
  }

  await page.goto('/menu')
  const guide = page.getByTestId('first-steps')
  await expect(guide).toBeVisible({ timeout: 20_000 })
  const dialog = guide.getByRole('dialog')
  await expect(dialog.getByRole('heading')).toHaveText('Este es el próximo. Tócalo y te lo cuento.')
  // The menu moved to Thursday, the next dish, and lights up its «Empezar a cocinar».
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/jueves/i)
  await expectSpotlightOn(page, '[data-first-steps="dish"] [data-first-steps="cook"]')
  await dialog.getByRole('button', { name: 'Saltar' }).click()
  await expect(guide).toHaveCount(0)

  // Back on «Hoy» (no `?day=`): one plain line over «Añadir comida», and it takes you there.
  await page.goto('/menu')
  const line = page.getByTestId('today-empty')
  await expect(line).toBeVisible({ timeout: 20_000 })
  await expect(line).toHaveText('Hoy no hay nada que cocinar. Tu primer plato es mañana.')
  // `exact`: the empty «Comida» row is also a button («Añadir comida al miércoles»).
  const add = page.getByRole('button', { name: 'Añadir comida', exact: true })
  expect((await line.boundingBox())!.y).toBeLessThan((await add.boundingBox())!.y)
  await line.getByRole('button', { name: 'Tu primer plato es mañana.' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/jueves/i)
  await expect(page.locator('[data-first-steps="cook"]').first()).toBeVisible()
  await expect(page.getByTestId('today-empty')).toHaveCount(0)

  // A day the household doesn't cook («Este día no cocino»): no line.
  const skip = await page.request.post(`${API}/menu/${menu.id}/day/2/skip`, { headers })
  expect(skip.ok(), `skip ${skip.status()}`).toBeTruthy()
  await page.goto('/menu')
  await expect(page.getByRole('button', { name: 'Volver a cocinar este día' })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('today-empty')).toHaveCount(0)
})

test('PRO-1364: with the week blank the guide waits, and «Decir mis alergias» answers the first tap', async ({ page }) => {
  test.setTimeout(90_000)
  // The newcomer (hogares de prueba, 2026-11-30): a new account, no allergies said, a blank week.
  await registerFreshUser(page, { keepFirstSteps: true })
  await completeOnboarding(page, { keepFirstSteps: true })
  await expect(page).toHaveURL(/\/menu/)

  const notice = page.getByTestId('household-allergies-notice')
  await expect(notice).toBeVisible({ timeout: 20_000 })
  await page.waitForTimeout(1_500)
  await expect(page.getByTestId('first-steps')).toHaveCount(0)
  // Still pending: it shows over the first menu.
  expect(await firstStepsPending(page)).toBe(true)

  // No `force`: Playwright fails if anything intercepts the tap.
  await notice.getByRole('link', { name: 'Decir mis alergias' }).click({ timeout: 5_000 })
  await expect(page).toHaveURL(/\/profile\/casa\/alergias/)
})

test('an account that is not new (guide already marked as seen) never sees it', async ({ page }) => {
  test.setTimeout(60_000)
  // Default helpers: the account is in the same state as one created before
  // the guide existed (first_steps_pending = false).
  await registerFreshUser(page)
  await completeOnboarding(page)
  expect(await firstStepsPending(page)).toBe(false)

  await expect(page.getByTestId('menu-week-range')).toBeVisible({ timeout: 20_000 })
  await page.waitForTimeout(1_500)
  await expect(page.getByTestId('first-steps')).toHaveCount(0)
})
