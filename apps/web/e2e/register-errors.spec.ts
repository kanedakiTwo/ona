/**
 * PRO-1505, Miguel 2026-12-17 (his mother's iPad): a short password said
 * «Validation failed», in English and without saying what was wrong. The
 * form now checks before sending and says it in Spanish under the field; a
 * 400 from the API and a network failure are said in Spanish too.
 */
import { test, expect, type Page } from '@playwright/test'
import { freshCreds, useE2ECampaign } from './_helpers'

test.use({ viewport: { width: 820, height: 1180 } })

async function fill(page: Page, password: string) {
  const creds = freshCreds()
  await useE2ECampaign(page)
  const form = page.locator('form')
  await form.locator('input').nth(0).fill(creds.username)
  await form.locator('input[type="email"]').fill(creds.email)
  await form.locator('input[type="password"]').fill(password)
  await form.getByRole('checkbox', { name: 'Tengo 14 años o más' }).check()
  return form
}

test('a 3-character password: the Spanish notice with the characters missing, no «Validation failed»', async ({ page }) => {
  await page.goto('/register')
  const form = await fill(page, 'abc')
  await expect(form.getByText('Al menos 6 caracteres.')).toBeVisible()
  let sent = false
  page.on('request', (r) => {
    if (r.method() === 'POST' && /\/register$/.test(r.url())) sent = true
  })
  await form.getByRole('button', { name: /^crear cuenta/i }).click()

  const notice = form.getByTestId('field-error')
  await expect(notice).toHaveText('La contraseña necesita al menos 6 caracteres: te faltan 3.')
  await expect(form.locator('input[type="password"]')).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByText(/validation failed/i)).toHaveCount(0)
  await expect(page).toHaveURL(/\/register/)
  expect(sent).toBe(false)

  // It follows what is typed, and goes once it is long enough.
  await form.locator('input[type="password"]').fill('abcde')
  await expect(notice).toHaveText('La contraseña necesita al menos 6 caracteres: te falta 1.')
  await form.locator('input[type="password"]').fill('abcdef')
  await expect(notice).toHaveCount(0)
})

test('an incomplete email is said under the email', async ({ page }) => {
  await page.goto('/register')
  const form = await fill(page, 'e2epass123')
  await form.locator('input[type="email"]').fill('carmen@example')
  await form.getByRole('button', { name: /^crear cuenta/i }).click()
  await expect(form.getByTestId('field-error')).toHaveText(/^Ese correo no parece completo/)
})

test('a 400 with `details` from the API is shown in Spanish', async ({ page }) => {
  await page.route(/\/register$/, (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({
          status: 400,
          json: { error: 'Validation failed', details: { password: ['String must contain at least 6 character(s)'] } },
        })
      : route.fallback(),
  )
  await page.goto('/register')
  const form = await fill(page, 'e2epass123')
  await form.getByRole('button', { name: /^crear cuenta/i }).click()
  await expect(form.getByTestId('field-error')).toHaveText('Revisa la contraseña: así no nos vale.')
  await expect(page.getByText(/validation failed|string must/i)).toHaveCount(0)
})

test('without connection: a Spanish message, not the browser one', async ({ page }) => {
  await page.route(/\/register$/, (route) => (route.request().method() === 'POST' ? route.abort('internetdisconnected') : route.fallback()))
  await page.goto('/register')
  const form = await fill(page, 'e2epass123')
  await form.getByRole('button', { name: /^crear cuenta/i }).click()
  await expect(form.getByRole('alert')).toHaveText(/^No hemos podido conectar con Mimoia/)
  await expect(page.getByText(/failed to fetch|load failed/i)).toHaveCount(0)
})
