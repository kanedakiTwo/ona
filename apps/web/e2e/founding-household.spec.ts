/**
 * «Hogar fundador» (specs/household.md, 2026-10-15): every household created
 * before launch day shows the badge on the profile header and on Casa; and a
 * brand-new account never gets the beta price survey (it waits a week).
 *
 * Valid before and after launch day (`LAUNCH_DATE`, 2026-12-15): the API says
 * whether the household is a founding one by its creation date, and a
 * household created from launch day on has no badge. The badge itself is then
 * checked over `GET /households/me` answering `founding: true`, as a beta
 * household's does.
 */

<<<<<<< 646488d2398fc97cf995991f2eed07acee1deccf
import { test, expect } from '@playwright/test'
import { accountAccess } from '@ona/shared'
import { completeOnboarding, registerFreshUser } from './_helpers'

// After launch day (D-057) a new household is no longer a founding one.
const beta = accountAccess({ householdCreatedAt: null, paid: false, now: new Date() }).state === 'beta'

test('a beta household is «Hogar fundador» on the profile and on Casa; no price survey on day one', async ({ page }) => {
=======
import { test, expect, type Page } from '@playwright/test'
import { LAUNCH_DATE } from '@ona/shared'
import { completeOnboarding, registerFreshUser } from './_helpers'

const API_URL = process.env.API_URL ?? 'http://localhost:8765'

/** A household created now is a founding one only before launch day (00:00 Madrid). */
const foundingNow = () => Date.now() < Date.parse(`${LAUNCH_DATE}T00:00:00+01:00`)

async function householdFounding(page: Page): Promise<boolean | undefined> {
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const res = await page.request.get(`${API_URL}/households/me`, { headers: { Authorization: `Bearer ${token}` } })
  expect(res.ok()).toBe(true)
  return (await res.json()).founding
}

test('«Hogar fundador» on the profile and on Casa for a beta household, none from launch day; no price survey on day one', async ({ page }) => {
>>>>>>> b7c23339a7f2c6416cb2fa1fb3b15a77d72d596e
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)

  const survey = page.waitForResponse((r) => r.url().endsWith('/price-survey') && r.request().method() === 'GET')
  await page.goto('/menu')
  expect((await survey).ok()).toBe(true)
  // The sheet would open 1.5 s after the menu paints; a day-one account never gets it.
  await page.waitForTimeout(2_500)
  await expect(page.getByTestId('price-survey')).toHaveCount(0)

<<<<<<< 646488d2398fc97cf995991f2eed07acee1deccf
  if (!beta) return
=======
  // The real API: founding only if created before launch day.
  const founding = foundingNow()
  expect(Boolean(await householdFounding(page))).toBe(founding)
  const loaded = page.waitForResponse((r) => /\/households\/me$/.test(r.url()))
  loaded.catch(() => {})
  await page.goto('/profile')
  if (founding) await expect(page.getByTestId('founding-badge')).toHaveText(/Hogar fundador/i, { timeout: 10_000 })
  else {
    await loaded
    await page.waitForTimeout(500)
    await expect(page.getByTestId('founding-badge')).toHaveCount(0)
  }

  // A beta household (`founding: true`): the badge on the profile header and on Casa.
  await page.route(/\/households\/me$/, async (route) => {
    const res = await route.fetch()
    await route.fulfill({ response: res, json: { ...(await res.json()), founding: true } })
  })
>>>>>>> b7c23339a7f2c6416cb2fa1fb3b15a77d72d596e
  await page.goto('/profile')
  await expect(page.getByTestId('founding-badge')).toHaveText(/Hogar fundador/i, { timeout: 10_000 })
  await page.goto('/profile/casa')
  await expect(page.getByTestId('founding-badge')).toBeVisible({ timeout: 10_000 })
})
