/**
 * Flow 4: edit your body data → save → success indicator.
 *
 * A regression for the bug where the profile save sent snake_case and put
 * the blob into the wrong endpoint. Since PRO-1203 the body data live in your
 * row of «Quién come» («Tus datos de salud», with the health-data consent)
 * and save themselves: the "✓ Guardado" badge appears after a 200 from both
 * /user/:id and /user/:id/settings. Since the reenfoque (2026-12-10) there is
 * no goal to choose («Perder peso», «Más energía»…), and saving never touches
 * one already stored.
 */

import { test, expect } from '@playwright/test'
import { registerFreshUser, completeOnboarding } from './_helpers'

const API_URL = process.env.API_URL ?? 'http://localhost:8765'

test.beforeEach(async ({ page }) => {
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)
})

test('saving your body data shows the success indicator and stores it', async ({ page }) => {
  await page.goto('/profile/quien/me')
  const card = page.getByTestId('health-and-goal')
  // Physical data needs the health-data consent first (PRO-21).
  const consent = card.getByRole('checkbox', { name: /datos de salud/i })
  await consent.click() // async: the box follows the server's answer
  await expect(consent).toBeChecked({ timeout: 10_000 })
  await card.getByRole('spinbutton', { name: /edad/i }).fill('30')
  // No goal on the screen any more (Legal: Mimoia doesn't promise to slim or give energy).
  await expect(card.getByText(/tu objetivo|perder peso|más energía|ganar músculo/i)).toHaveCount(0)
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const user = JSON.parse((await page.evaluate(() => localStorage.getItem('ona_user')))!)
  const headers = { Authorization: `Bearer ${token}` }
  const before = await (await page.request.get(`${API_URL}/user/${user.id}`, { headers })).json()

  const saved = page.waitForResponse((r) => r.request().method() === 'PUT' && /\/user\/[^/]+\/settings$/.test(r.url()))
  await card.getByRole('button', { name: /^guardar$/i }).click()
  expect((await saved).ok()).toBe(true)
  await expect(card.getByText(/guardado/i)).toBeVisible({ timeout: 10_000 })

  const account = await (await page.request.get(`${API_URL}/user/${user.id}`, { headers })).json()
  expect(account.age).toBe(30)
  // The goal, as it was: saving the card never writes one.
  expect(account.priority ?? null).toBe(before.priority ?? null)
})
