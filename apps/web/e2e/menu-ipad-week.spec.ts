/**
 * PRO-1508 (Miguel, 2026-12-17, his mother's iPad 9): upright (810 px) /menu
 * showed only the day, never the week; lying down (1080 px) the week sat
 * under the day, off the screen; and «Primeros pasos» said «Este es tu menú
 * de la semana» over one dish. Now, from 768 px, «La semana» goes first with
 * the day under it, the seven days on the first screen, and the guide's
 * first step lights the whole week up. The phone (390×844) keeps today's
 * day view. Each size leaves a screenshot in the report, for Miguel's review.
 */
import { test, expect, type Page } from '@playwright/test'
import { completeOnboarding, menuWithRecipesOn, registerFreshUser } from './_helpers'
import { pinClock } from './_clock'

const API = process.env.API_URL ?? 'http://localhost:8765'

const IPADS = [
  { name: 'upright', width: 810, height: 1080 },
  { name: 'lying down', width: 1080, height: 810 },
]

async function session(page: Page) {
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const userId = await page.evaluate(() => JSON.parse(localStorage.getItem('ona_user') ?? '{}').id as string)
  return { headers: { Authorization: `Bearer ${token}` }, userId }
}

/** A new account on a pinned Wednesday with this week's menu and a dish today; `keepFirstSteps` leaves the guide pending. */
async function accountWithWeek(page: Page, keepFirstSteps: boolean) {
  const { weekStart, dayIdx } = await pinClock(page, 2)
  await registerFreshUser(page, { keepFirstSteps })
  await completeOnboarding(page, { keepFirstSteps })
  const { headers, userId } = await session(page)
  const gen = await page.request.post(`${API}/menu/generate`, { headers, data: { userId, weekStart } })
  expect(gen.ok(), `menu/generate ${gen.status()}`).toBeTruthy()
  await menuWithRecipesOn(page, headers, userId, weekStart, [[dayIdx, 'lunch']])
}

/** The spotlight sits on the element of `selector` (+ 6 px on each side). */
async function expectSpotlightOn(page: Page, selector: string) {
  const spotlight = page.getByTestId('first-steps-spotlight')
  await expect(spotlight).toBeVisible({ timeout: 10_000 })
  await expect
    .poll(async () => {
      const s = await spotlight.boundingBox()
      const b = await page.locator(selector).filter({ visible: true }).first().boundingBox()
      if (!b || !s) return false
      return Math.abs(s.width - (b.width + 12)) < 3 && Math.abs(s.height - (b.height + 12)) < 3 && Math.abs(s.x + 6 - b.x) < 3
    })
    .toBe(true)
}

for (const ipad of IPADS) {
  test.describe(`iPad ${ipad.name} (${ipad.width}×${ipad.height})`, () => {
    test.use({ viewport: { width: ipad.width, height: ipad.height }, isMobile: false, hasTouch: true })

    test('the seven days are on the first screen, above the day', async ({ page }) => {
      test.setTimeout(90_000)
      await accountWithWeek(page, false)
      await page.goto('/menu')
      const week = page.getByTestId('week-columns')
      await expect(week).toBeVisible({ timeout: 20_000 })
      await expect(page.evaluate(() => window.scrollY)).resolves.toBe(0)
      for (let d = 0; d < 7; d++) {
        const column = page.locator(`[data-day-column="${d}"]`)
        // The day's label whole, and its first meal at least half.
        await expect(column.getByRole('button').first()).toBeInViewport({ ratio: 1 })
        await expect(column.locator('[data-week-cell]').first()).toBeInViewport({ ratio: 0.5 })
      }
      // The week goes before the day; no phone day strip.
      const hero = page.getByTestId('menu-hero')
      await expect(hero).toBeVisible()
      expect((await week.boundingBox())!.y).toBeLessThan((await hero.boundingBox())!.y)
      await expect(page.getByRole('navigation', { name: 'Días de la semana' })).toHaveCount(0)
      await test.info().attach(`menu-ipad-${ipad.width}x${ipad.height}`, { body: await page.screenshot(), contentType: 'image/png' })
    })

    test('«Primeros pasos» lights up the whole week', async ({ page }) => {
      test.setTimeout(90_000)
      await accountWithWeek(page, true)
      await page.goto('/menu')
      const dialog = page.getByTestId('first-steps').getByRole('dialog')
      await expect(dialog).toContainText('1 de 5', { timeout: 20_000 })
      await expect(dialog.getByRole('heading')).toHaveText('Este es tu menú de la semana')
      await expectSpotlightOn(page, '[data-first-steps="week"]')
      for (let d = 0; d < 7; d++) await expect(page.locator(`[data-day-column="${d}"]`).getByRole('button').first()).toBeInViewport({ ratio: 1 })
      await test.info().attach(`primeros-pasos-ipad-${ipad.width}x${ipad.height}`, { body: await page.screenshot(), contentType: 'image/png' })
    })
  })
}

test.describe('phone (390×844)', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('the screen is still today\'s: the day strip and today\'s dish, no week grid', async ({ page }) => {
    test.setTimeout(90_000)
    await accountWithWeek(page, false)
    await page.goto('/menu')
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Hoy/, { timeout: 20_000 })
    await expect(page.getByRole('navigation', { name: 'Días de la semana' })).toBeVisible()
    await expect(page.getByTestId('menu-hero')).toBeVisible()
    await expect(page.getByTestId('week-columns')).toHaveCount(0)
    await expect(page.locator('[data-first-steps="week"]')).toHaveCount(0)
    await test.info().attach('menu-movil-390x844', { body: await page.screenshot(), contentType: 'image/png' })
  })
})
