/**
 * PRO-1553 (the newcomer of the test homes, since 2026-10-17): after deleting
 * the account or changing the password, /login said «Invalid credentials» in
 * English under «Hola de nuevo.». It is said in Spanish now, the same for a
 * wrong user and a wrong password, and so is a lost connection.
 */
import { test, expect } from '@playwright/test'
import { freshCreds, submitLoginForm } from './_helpers'

test('a wrong password: a Spanish notice and no «Invalid credentials»', async ({ page }) => {
  await page.goto('/login')
  const creds = freshCreds()
  await submitLoginForm(page, { username: creds.username, password: 'no-es-esta-1' })

  const notice = page.locator('form').getByRole('alert')
  await expect(notice).toHaveText(/^El usuario o la contraseña no son correctos/)
  await expect(page.getByText(/invalid credentials/i)).toHaveCount(0)
  await expect(page).toHaveURL(/\/login/)
})

test('without connection: a Spanish message, not the browser one', async ({ page }) => {
  await page.route(/\/login$/, (route) => (route.request().method() === 'POST' ? route.abort('internetdisconnected') : route.fallback()))
  await page.goto('/login')
  await submitLoginForm(page, { username: 'carmen', password: 'e2epass123' })
  await expect(page.locator('form').getByRole('alert')).toHaveText(/^No hemos podido conectar con Mimoia/)
  await expect(page.getByText(/failed to fetch|load failed/i)).toHaveCount(0)
})
