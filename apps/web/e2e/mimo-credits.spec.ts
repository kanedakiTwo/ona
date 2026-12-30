/**
 * Mimo's credits on Perfil → Suscripción (Miguel, 2026-12-11; specs/billing.md):
 * what the caller has used of this month's, never euros, at 390×844. The
 * first test reads the real API (a new account: none used; 1.000 until the
 * email is confirmed —Correo comprobado, specs/auth.md—, then the 6.000 of
 * Esencial, the trial and the beta); the second answers `GET /billing` as
 * the API does once the month's credits are spent (the rule itself is in
 * apps/api/src/tests/billing.test.ts and mimoPlanCap.test.ts).
 */

import { test, expect } from '@playwright/test'
import { completeOnboarding, confirmEmailFromMail, registerFreshUser } from './_helpers'

test('Suscripción: «Créditos de Mimo», what I have used of this month’s, from the real API', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 390, height: 844 })
  const creds = await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)

  await page.goto('/profile/suscripcion')
  const block = page.getByTestId('mimo-credits')
  await expect(block).toBeVisible({ timeout: 15_000 })
  await expect(block).toContainText('Créditos de Mimo')
  // The email not confirmed yet: the small cap.
  await expect(page.getByTestId('mimo-credits-line')).toHaveText('Has usado 0 de 1.000 este mes. Se renuevan el día 1.')
  if (await confirmEmailFromMail(page, creds.email)) {
    await page.goto('/profile/suscripcion')
    await expect(page.getByTestId('mimo-credits-line')).toHaveText('Has usado 0 de 6.000 este mes. Se renuevan el día 1.', { timeout: 15_000 })
  }
  await expect(block).toContainText('Cada persona de la casa tiene los suyos.')
  await expect(block.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0')
  await expect(block).not.toContainText('€')

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)
})

test('Suscripción: the month’s credits spent', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)

  await page.route(/\/billing$/, async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    const real = await (await route.fetch()).json()
    return route.fulfill({ json: { ...real, mimoCredits: { used: 15000, total: 15000, spent: true } } })
  })
  await page.goto('/profile/suscripcion')
  await expect(page.getByTestId('mimo-credits-line')).toHaveText('Has gastado tus 15.000 créditos de este mes. Se renuevan el día 1.', { timeout: 15_000 })
  await expect(page.getByTestId('mimo-credits').getByRole('progressbar')).toHaveAttribute('aria-valuenow', '15000')
})
