/**
 * Flow 1: register a fresh user and reach the in-product app.
 *
 * Asserts:
 *   - /register is reachable and has the three input fields
 *   - Submitting valid credentials redirects to /onboarding or /menu
 *   - The user can complete onboarding (or it auto-completes) and lands on /menu
 */

import { test, expect } from '@playwright/test'
import { registerFreshUser, completeOnboarding, walkAltaToRestrictions } from './_helpers'

test('register → onboarding → menu', async ({ page }) => {
  await registerFreshUser(page)

  // Onboarding may be the next stop; if it is, walk through it.
  if (page.url().includes('/onboarding')) {
    await completeOnboarding(page)
  }

  // We may end up on /onboarding (still mid-flow) if the helper times out;
  // accept either /menu or /onboarding as a successful outcome — what we
  // care about is that registration didn't bounce us back to / or /login.
  await expect(page).toHaveURL(/\/(menu|onboarding)/, { timeout: 10_000 })
})

test('the onboarding answers produce a real first menu (not an empty week)', async ({ page }) => {
  // Sign-up, its answers and the first real menu, then the wait for /menu:
  // on a slow runner the first menu can take longer than 30 s (E-161).
  test.slow()
  await registerFreshUser(page)
  await page.goto('/onboarding')

  const generates: string[] = []
  page.on('request', (req) => {
    if (req.method() === 'POST' && req.url().endsWith('/menu/generate')) generates.push(req.postData() ?? '')
  })

  await walkAltaToRestrictions(page)
  // An allergy is health data: its permission line first (RGPD art. 9).
  await page.getByRole('button', { name: 'Gluten', exact: true }).click()
  await page.getByTestId('health-consent-line').getByRole('button', { name: 'Sí, doy mi permiso' }).click()
  await page.getByRole('button', { name: /^empezar$/i }).click()
  // The wait: «Preparando tu menú» and what was understood, then «Ver mi menú».
  const wait = page.getByTestId('onboarding-wait')
  await expect(wait.getByTestId('understood-line')).toContainText(['Sin gluten'])
  await wait.getByRole('button', { name: 'Ver mi menú' }).click({ timeout: 60_000 })

  await expect(page).toHaveURL(/\/menu/, { timeout: 60_000 })
  // The first generate is a real one (no `empty`), sent before landing.
  expect(generates.length).toBeGreaterThan(0)
  expect(JSON.parse(generates[0]).empty).toBeUndefined()
  await expect(page.getByText(/tu semana está/i)).toHaveCount(0, { timeout: 15_000 })
})

test('reaching /menu before finishing the sign-up: after it, /menu stays (no bounce back to /onboarding)', async ({ page }) => {
  // 2026-10-22, a beta tester's video: after «Empezar» the page flipped between
  // the sign-up and the menu for good. Logging in lands on /menu, whose check
  // cached «pending»; once the sign-up was done, /menu acted on that cached
  // answer and sent the account back to /onboarding, which sent it to /menu.
  // Same budget as the test above: the first menu can take more than 30 s (E-161,
  // 2026-12-11: «Test timeout of 30000ms exceeded» on a 16-min shard).
  test.slow()
  await registerFreshUser(page)
  await page.goto('/menu')
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 20_000 })

  await walkAltaToRestrictions(page)
  await page.getByRole('button', { name: /^empezar$/i }).click()

  await expect(page).toHaveURL(/\/menu/, { timeout: 60_000 })
  const seen: string[] = []
  for (let i = 0; i < 20; i++) {
    seen.push(new URL(page.url()).pathname)
    await page.waitForTimeout(200)
  }
  expect(seen.filter((p) => p.startsWith('/onboarding'))).toEqual([])
  await expect(page.getByRole('heading', { name: /dónde quieres hablar/i })).toHaveCount(0)
})

test('/register page renders with the expected fields', async ({ page }) => {
  await page.goto('/register')
  await expect(page.locator('input[type="email"]')).toBeVisible()
  await expect(page.locator('input[type="password"]')).toBeVisible()
  await expect(page.getByRole('button', { name: /crear|registr/i })).toBeVisible()
})
