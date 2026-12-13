/**
 * Landing manifesto (specs/design-system.md → landing): where Mimoia comes
 * from, its mission and «poco a poco» are public on `/`, in the `#manifiesto`
 * section, so they can be linked (`/#manifiesto`) from social bios, press
 * and launch pages.
 *
 * The «poco a poco» pillar must only promise what the menu learns from today
 * (what you tell Mimo, favourites, vetoed recipes), never "every change"
 * (Legal review of 2026-10-16). Since the brand refocus of 2026-12-10 it no
 * longer sells cooking as a hobby («la parte divertida», «un refugio»).
 */

import { test, expect } from '@playwright/test'

test('the landing shows where Mimoia comes from, the mission and «poco a poco»', async ({ page }) => {
  await page.goto('/#manifiesto')

  const manifesto = page.locator('#manifiesto')
  await expect(
    manifesto.getByRole('heading', {
      name: /que comer casero no dependa de saber cocinar ni de tener tiempo/i,
    }),
  ).toBeVisible({ timeout: 10_000 })

  await expect(manifesto.getByText('01 · De dónde venimos')).toBeVisible()
  await expect(manifesto).toContainText('Hoy es la Yaya, la mejor cocinera que conocemos.')
  await expect(manifesto.getByText('02 · La misión')).toBeVisible()
  await expect(manifesto).toContainText('Nuestra misión es poner el orden que antes ponía quien tenía tiempo')
  await expect(manifesto.getByText('03 · Poco a poco')).toBeVisible()
  await expect(manifesto).toContainText('Cada cosa que le cuentas se queda')
  await expect(manifesto).not.toContainText(/según me vayas corrigiendo/i)
  await expect(manifesto).not.toContainText(/parte divertida|va a ser un refugio/i)
})
