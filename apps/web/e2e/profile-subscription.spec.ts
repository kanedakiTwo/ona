/**
 * Perfil → Suscripción (specs/billing.md), against the real API. CI runs
 * without Stripe keys, so payments are off: the hub shows the beta (before
 * launch day) or a new household's trial (from launch day on, `LAUNCH_DATE`:
 * «Prueba gratis · te quedan N días» on the hub, «Estás en tu prueba de 14 días…» on the page), and
 * the page says paying will be possible soon and links to /precios. Mobile.
 */

import { test, expect } from '@playwright/test'
<<<<<<< 646488d2398fc97cf995991f2eed07acee1deccf
import { accountAccess } from '@ona/shared'
import { completeOnboarding, registerFreshUser } from './_helpers'

// The beta ended on launch day (D-057): a new household is then on its trial.
const beta = accountAccess({ householdCreatedAt: null, paid: false, now: new Date() }).state === 'beta'

test('profile → Suscripción: beta on Plus, payments not open yet', async ({ page }) => {
  test.skip(!beta, 'the beta is over')
=======
import { LAUNCH_DATE, TRIAL_DAYS } from '@ona/shared'
import { completeOnboarding, registerFreshUser } from './_helpers'

const beta = () => Date.now() < Date.parse(`${LAUNCH_DATE}T00:00:00+01:00`)

test('profile → Suscripción: the beta on Plus or, from launch day, the trial; payments not open yet', async ({ page }) => {
>>>>>>> b7c23339a7f2c6416cb2fa1fb3b15a77d72d596e
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)

  await page.goto('/profile/ajustes')
  const link = page.getByRole('link', { name: /Suscripción/ })
  await expect(link).toContainText(beta() ? 'Beta: Plus gratis' : /Prueba gratis · te quedan \d+ días/, { timeout: 10_000 })
  await expect(link).not.toContainText('Sin plan')
  // A tap that lands while the page is still hydrating can be lost (it failed
  // now and then on master, PRO-304): tap again until the route changes.
  await expect(async () => {
    if (!/\/profile\/suscripcion/.test(page.url())) await link.click({ timeout: 2_000 }).catch(() => {})
    await expect(page).toHaveURL(/\/profile\/suscripcion/, { timeout: 3_000 })
  }).toPass({ timeout: 20_000 })
  if (beta()) await expect(page.getByText(/tienes Plus gratis hasta el 15 de diciembre/)).toBeVisible()
  else await expect(page.getByTestId('subscription-trial')).toContainText(`Estás en tu prueba de ${TRIAL_DAYS} días: dura hasta el`)
  await expect(page.getByText(/Muy pronto podrás dejar tu plan pagado/)).toBeVisible()
  await expect(async () => {
    if (!/\/precios/.test(page.url())) await page.getByRole('link', { name: 'Precios' }).click({ timeout: 2_000 }).catch(() => {})
    await expect(page).toHaveURL(/\/precios/, { timeout: 3_000 })
  }).toPass({ timeout: 20_000 })
  // Logged in without payments: the button says it's coming.
  await expect(page.getByTestId('cta-esencial')).toHaveText('Muy pronto podrás pagarlo aquí')
})
