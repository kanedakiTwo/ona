/**
 * Perfil → Borrar mi cuenta: found by its words on /profile (PRO-1563), it
 * opens the card in Ajustes; cancelling deletes nothing. A wrong password is
 * refused in place; the right one deletes the account, clears the session and
 * lands on the landing with a notice. Logging back in then fails.
 */

import { test, expect } from '@playwright/test'
import { completeOnboarding, registerFreshUser, submitLoginForm } from './_helpers'

const API_URL = process.env.API_URL ?? 'http://localhost:8765'

test('delete my account from the profile', async ({ page }) => {
  const creds = await registerFreshUser(page)
  await completeOnboarding(page)

  // From Perfil, by its text: the card opens already, saying what goes.
  await page.goto('/profile')
  await page.getByRole('link', { name: 'Borrar mi cuenta' }).click()
  await page.waitForURL(/\/profile\/ajustes#borrar-cuenta/)
  await expect(page.getByText(/se borran tu perfil, tus menús/i)).toBeVisible()
  await expect(page.getByRole('button', { name: /borrar definitivamente/i })).toBeDisabled()

  // Without confirming, nothing is deleted: still signed in, and the account still logs in.
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await expect(page.getByRole('button', { name: /borrar definitivamente/i })).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Borrar mi cuenta' })).toBeVisible({ timeout: 20_000 })
  expect(await page.evaluate(() => localStorage.getItem('ona_token'))).not.toBeNull()
  const stillThere = await page.request.post(`${API_URL}/login`, { data: { username: creds.username, password: creds.password } })
  expect(stillThere.ok()).toBe(true)

  await page.getByRole('button', { name: 'Borrar mi cuenta' }).click()
  await page.getByLabel(/contraseña para confirmar/i).fill('not-my-password')
  await page.getByRole('button', { name: /borrar definitivamente/i }).click()
  await expect(page.getByRole('alert').filter({ hasText: /contraseña no es correcta/i })).toBeVisible()

  await page.getByLabel(/contraseña para confirmar/i).fill(creds.password)
  await page.getByRole('button', { name: /borrar definitivamente/i }).click()
  await page.waitForURL(/\/\?cuenta=borrada/, { timeout: 20_000 })
  expect(await page.evaluate(() => localStorage.getItem('ona_token'))).toBeNull()
  await expect(page.getByRole('status').filter({ hasText: /tu cuenta está borrada/i })).toBeVisible()

  await page.goto('/login')
  await submitLoginForm(page, creds)
  await expect(page).toHaveURL(/\/login/)
})
