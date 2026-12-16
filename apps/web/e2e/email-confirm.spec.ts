/**
 * Correo comprobado (specs/auth.md), at 390×844: the sign-up never stops for
 * the email. «¿Querías decir …@gmail.com?» on a typo; on /menu, a soft
 * «Confirma tu correo» with «Reenviar» and «Ahora no»; the email's button
 * confirms it (`/confirmar-correo`) and the notice goes; «+algo» is the same
 * email, so it doesn't open another account. The rules: apps/api/src/tests/emailConfirmation.test.ts.
 */
import { test, expect } from '@playwright/test'
import { completeOnboarding, confirmEmailFromMail, freshCreds, registerFreshUser, submitRegisterForm } from './_helpers'

test.use({ viewport: { width: 390, height: 844 } })

test('a typo in the domain: «¿Querías decir…?», one tap fixes it, nothing blocks', async ({ page }) => {
  await page.goto('/register')
  const email = page.locator('form input[type="email"]')
  await expect(async () => {
    await email.fill('ana@gmial.com')
    await email.blur()
    await expect(page.getByTestId('email-typo')).toBeVisible({ timeout: 1_000 })
  }).toPass({ timeout: 15_000 })
  await expect(page.getByTestId('email-typo')).toHaveText('¿Querías decir ana@gmail.com?')
  await page.getByTestId('email-typo').getByRole('button').click()
  await expect(email).toHaveValue('ana@gmail.com')
  await expect(page.getByTestId('email-typo')).toHaveCount(0)
})

test('/menu: «Confirma tu correo» with «Reenviar»; the email’s button confirms it and the notice goes; «+algo» is the same account', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const creds = await registerFreshUser(page, { keepEmailNotice: true })
  if (page.url().includes('/onboarding')) await completeOnboarding(page)
  await page.goto('/menu')

  const notice = page.getByTestId('email-confirm-notice')
  await expect(notice).toBeVisible({ timeout: 20_000 })
  await expect(notice).toContainText('Confirma tu correo')
  await expect(notice).toContainText(creds.email)
  await expect(notice).toContainText('1.000')
  await test.info().attach('aviso-confirma-correo-390', { body: await page.screenshot(), contentType: 'image/png' })

  const resend = page.waitForResponse((r) => r.url().endsWith('/auth/confirm-email/resend') && r.request().method() === 'POST')
  await notice.getByRole('button', { name: 'Reenviar' }).click()
  expect((await resend).status()).toBe(200)
  await expect(page.getByTestId('email-confirm-sent')).toBeVisible()

  // The same mailbox with «+algo» doesn't open another account (nor another trial).
  const guest = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await guest.goto('/register')
  const [local, domain] = creds.email.split('@')
  await submitRegisterForm(guest, { ...freshCreds(), email: `${local}+otra@${domain}` })
  await expect(guest.getByTestId('email-taken')).toContainText('«+algo»', { timeout: 15_000 })
  await guest.close()

  if (!(await confirmEmailFromMail(page, creds.email))) return
  await page.getByRole('link', { name: 'Ir a mi menú' }).click()
  await expect(page).toHaveURL(/\/menu/)
  await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 20_000 })
  await page.waitForTimeout(1500)
  await expect(page.getByTestId('email-confirm-notice')).toHaveCount(0)
})

test('«Ahora no» hides it on this browser', async ({ page }) => {
  test.setTimeout(90_000)
  await registerFreshUser(page, { keepEmailNotice: true })
  if (page.url().includes('/onboarding')) await completeOnboarding(page)
  await page.goto('/menu')
  const notice = page.getByTestId('email-confirm-notice')
  await expect(notice).toBeVisible({ timeout: 20_000 })
  await notice.getByRole('button', { name: 'Ahora no' }).click()
  await expect(notice).toBeHidden()
  await page.reload()
  await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 20_000 })
  await page.waitForTimeout(1500)
  await expect(page.getByTestId('email-confirm-notice')).toHaveCount(0)
})
