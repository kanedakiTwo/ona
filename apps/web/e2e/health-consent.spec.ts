/**
 * PRO-21 (RGPD art. 9): health data only with the separate, unticked consent
 * box. Onboarding without it stores no allergies; with it they're stored
 * with date + version. Withdrawing it in the profile deletes them. Existing
 * users with data get a one-time screen. Without consent /menu says once
 * "No tenemos tus alergias…". Mobile (390×844).
 */

import { test, expect, type Page } from '@playwright/test'
import { registerFreshUser, walkAltaToRestrictions } from './_helpers'

const API_URL = process.env.API_URL ?? 'http://localhost:8765'

async function session(page: Page) {
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const user = JSON.parse((await page.evaluate(() => localStorage.getItem('ona_user')))!)
  return { auth: { Authorization: `Bearer ${token}` }, userId: user.id as string }
}

async function getUser(page: Page) {
  const s = await session(page)
  return (await page.request.get(`${API_URL}/user/${s.userId}`, { headers: s.auth })).json()
}

/**
 * Walk the sign-up (2026-12-11). On «¿Hay algo que no coméis?» the allergies
 * are active from the start; the first one tapped opens the permission line
 * once. `consent`: «Sí, doy mi permiso» after «Gluten»; false: no allergy.
 */
async function onboard(page: Page, consent: boolean) {
  await page.goto('/onboarding')
  await walkAltaToRestrictions(page)
  const line = page.getByTestId('health-consent-line')
  await expect(line).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Gluten', exact: true })).toBeEnabled()
  if (consent) {
    await page.getByRole('button', { name: 'Gluten', exact: true }).click()
    await expect(line).toContainText('Mimoia necesita tu permiso: son datos de salud')
    // «Siguiente» waits for the answer.
    await expect(page.getByRole('button', { name: /^empezar$/i })).toBeDisabled()
    await expect(line.getByRole('button', { name: 'No, gracias' })).toBeVisible()
    await line.getByRole('button', { name: 'Sí, doy mi permiso' }).click()
    await expect(line).toHaveCount(0)
  }
  await page.getByRole('button', { name: /^empezar$/i }).click()
  await expect(page).toHaveURL(/\/menu/, { timeout: 30_000 })
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
})

test('no allergy: the permission never shows and nothing of health is stored; /menu says so once', async ({ page }) => {
  test.setTimeout(90_000)
  await registerFreshUser(page, { keepHealthNotice: true })
  await onboard(page, false)

  const user = await getUser(page)
  expect(user.restrictions).toEqual([])
  expect(user.healthConsentAt).toBeNull()

  await expect(page.getByTestId('no-health-data-notice')).toContainText(
    'No tenemos tus alergias: revisa los ingredientes de cada receta',
    { timeout: 15_000 },
  )
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 15_000 })
  await expect(page.getByTestId('no-health-data-notice')).toHaveCount(0)
})

test('an allergy: the short permission line, «Sí» stores it with date and version; withdrawing deletes it', async ({ page }) => {
  test.setTimeout(90_000)
  await registerFreshUser(page, { keepHealthNotice: true })
  await onboard(page, true)

  let user = await getUser(page)
  expect(user.restrictions).toEqual(['sin gluten'])
  expect(user.healthConsentVersion).toBe('salud-v4-2026-12')
  expect(user.healthConsentAt).toBeTruthy()
  await expect(page.getByTestId('no-health-data-notice')).toHaveCount(0)
  // It never showed, so it isn't marked as seen: it can still show after withdrawing.
  await expect(page.getByTestId('menu-week-range')).toBeVisible({ timeout: 20_000 })
  expect(await page.evaluate(() => localStorage.getItem('ona.health.notice.seen'))).toBeNull()

  // Withdraw from your row of «Quién come» (confirm) → data gone, withdrawal recorded.
  await page.goto('/profile/quien/me')
  const box = page.getByTestId('health-and-goal').getByRole('checkbox', { name: /datos de salud/i })
  await expect(box).toBeChecked({ timeout: 15_000 })
  page.once('dialog', (d) => d.accept())
  await box.click()
  await expect(box).not.toBeChecked({ timeout: 10_000 })

  user = await getUser(page)
  expect(user.restrictions).toEqual([])
  expect(user.healthConsentWithdrawnAt).toBeTruthy()
})

test('«No, gracias» unmarks the allergies and nothing of health leaves the browser; a diet is still saved', async ({ page }) => {
  test.setTimeout(90_000)
  await registerFreshUser(page)
  const sent: string[] = []
  page.on('request', (r) => {
    if (/\/health-consent$/.test(r.url()) && r.method() === 'POST') sent.push('consent')
    if (r.method() === 'PUT' && /\/user\/[^/]+$/.test(r.url())) sent.push(r.postData() ?? '')
  })
  await page.goto('/onboarding')
  await walkAltaToRestrictions(page)
  await page.getByRole('button', { name: 'Vegetarianos', exact: true }).click()
  await page.getByRole('button', { name: 'Lactosa', exact: true }).click()
  const line = page.getByTestId('health-consent-line')
  await line.getByRole('button', { name: 'Más información' }).click()
  await expect(line).toContainText('diciéndoselo a Mimo')
  await line.getByRole('button', { name: 'No, gracias' }).click()
  await expect(page.getByRole('button', { name: 'Lactosa', exact: true })).toHaveAttribute('aria-pressed', 'false')
  // «No me gusta» needs no permission: a tag with its «×».
  await page.getByLabel('¿Y algo que no os guste nada?').fill('coliflor')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Quitar coliflor' })).toBeVisible()
  // An allergen typed there asks first.
  await page.getByLabel('¿Y algo que no os guste nada?').fill('gambas')
  await page.keyboard.press('Enter')
  await expect(page.getByText('«gambas»: ¿es alergia o intolerancia?')).toBeVisible()
  await page.getByRole('button', { name: 'No, solo no nos gusta' }).click()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  const onboarding = page.waitForRequest((r) => r.method() === 'POST' && /\/user\/[^/]+\/onboarding$/.test(r.url()))
  await page.getByRole('button', { name: /^empezar$/i }).click()
  const body = JSON.parse((await onboarding).postData() ?? '{}')
  expect(body.restrictions).toEqual(['vegetariano'])
  expect(body.dislikes).toEqual(['coliflor', 'gambas'])
  await expect(page).toHaveURL(/\/menu/, { timeout: 30_000 })
  expect(sent.filter((x) => x === 'consent')).toEqual([])
  expect(sent.join(' ')).not.toContain('lactosa')

  const user = await getUser(page)
  expect(user.restrictions).toEqual(['vegetariano'])
  expect(user.healthConsentAt).toBeNull()
})

test('existing users with health data are asked once', async ({ page }) => {
  test.setTimeout(90_000)
  await registerFreshUser(page, { keepHealthNotice: true })
  await onboard(page, false)
  const s = await session(page)

  // An account from before the consent existed: data on file, never asked.
  // (No API path can create that state any more, so the state is mocked;
  // the answer goes to the real API.)
  await page.route(`**/user/${s.userId}/health-consent`, (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({
          json: { active: false, consentAt: null, version: null, withdrawnAt: null, hasHealthData: true, needsPrompt: true },
        })
      : route.continue(),
  )
  await page.goto('/recipes')
  const dialog = page.getByRole('dialog', { name: /seguimos guardándolos/i })
  await expect(dialog).toBeVisible({ timeout: 15_000 })
  await dialog.getByRole('button', { name: 'Sí, consiento' }).click()
  await expect(dialog).toBeHidden()

  // Answered → the real state no longer asks.
  await page.unroute(`**/user/${s.userId}/health-consent`)
  const state = await (await page.request.get(`${API_URL}/user/${s.userId}/health-consent`, { headers: s.auth })).json()
  expect(state).toMatchObject({ active: true, needsPrompt: false, version: 'salud-v3-2026-11' })
  await page.goto('/recipes')
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('dialog', { name: /seguimos guardándolos/i })).toHaveCount(0)
})
