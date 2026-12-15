/**
 * «¿Cómo cocináis entre semana?» (new sign-up, 2026-12-11): three short
 * questions with the simplest marked — «Menos de 20 minutos», «Sí» (something
 * can be left cooking) and «No, cada día lo suyo». The answers are each
 * weekday's time in «Tu semana tipo» and the memory; the weekend stays
 * without a limit. «Sí, cocino de una vez» is the batch day. At 390×844.
 */
import { test, expect } from '@playwright/test'
import { registerFreshUser } from './_helpers'

test.use({ viewport: { width: 390, height: 844 } })

test('the simplest comes marked: only «Siguiente» → 20 minutes of work Monday to Friday', async ({ page }) => {
  test.setTimeout(90_000)
  await registerFreshUser(page)
  await page.goto('/onboarding')
  await expect(page.getByRole('heading', { name: /cuántos coméis en casa/i })).toBeVisible({ timeout: 15_000 })
  const next = page.getByRole('button', { name: /^siguiente$/i })
  await next.click()

  // Straight after the household: no «¿Quién hace la compra?».
  const cooking = page.getByTestId('onboarding-cooking')
  await expect(cooking.getByRole('heading', { name: /cómo cocináis entre semana/i })).toBeVisible()
  await expect(cooking).toContainText('Va marcado lo más sencillo. El fin de semana, sin prisa.')
  await expect(page.getByText('Primeros pasos · 2 de 3')).toBeVisible()
  await expect(page.getByTestId('onboarding-cooking-time').getByRole('button', { name: 'Menos de 20 minutos' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('onboarding-cooking-leave')).toContainText('En el horno o en la olla, mientras haces otra cosa.')
  await expect(page.getByTestId('onboarding-cooking-leave').getByRole('button', { name: 'Sí', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('onboarding-cooking-batch').getByRole('button', { name: 'No, cada día lo suyo' })).toHaveAttribute('aria-pressed', 'true')
  // The questions that left the sign-up.
  await expect(page.getByTestId('onboarding-freeze')).toHaveCount(0)
  await expect(page.getByLabel(/algo más\?/i)).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  const onboarding = page.waitForRequest((r) => r.method() === 'POST' && /\/user\/[^/]+\/onboarding$/.test(r.url()))
  await next.click()
  await expect(page.getByText('Primeros pasos · 3 de 3')).toBeVisible()
  await page.getByRole('button', { name: /^empezar$/i }).click() // no restrictions
  const body = JSON.parse((await onboarding).postData() ?? '{}')
  expect(body).toMatchObject({ cookMinutes: 20, leaveCooking: true, cookingStyle: 'daily' })
  expect(body).not.toHaveProperty('healthConsent')
  expect(body).not.toHaveProperty('shopper')
  await expect(page).toHaveURL(/\/menu/, { timeout: 30_000 })

  await page.goto('/profile/memoria')
  await expect(page.getByText(/lunes: 20 min de trabajo/)).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText(/viernes: 20 min de trabajo/)).toBeVisible()
  await expect(page.getByText(/sabado:/)).toHaveCount(0)
})

test('«Hasta una hora», «No, lo quiero pronto en la mesa» and «Sí, cocino de una vez» → an hour in total and a batch day', async ({ page }) => {
  test.setTimeout(90_000)
  await registerFreshUser(page)
  await page.goto('/onboarding')
  await expect(page.getByRole('heading', { name: /cuántos coméis en casa/i })).toBeVisible({ timeout: 15_000 })
  const next = page.getByRole('button', { name: /^siguiente$/i })
  await next.click()

  await page.getByTestId('onboarding-cooking-time').getByRole('button', { name: 'Hasta una hora' }).click()
  await page.getByTestId('onboarding-cooking-leave').getByRole('button', { name: 'No, lo quiero pronto en la mesa' }).click()
  await page.getByTestId('onboarding-cooking-batch').getByRole('button', { name: 'Sí, cocino de una vez' }).click()
  await expect(page.getByTestId('onboarding-cooking-time').getByRole('button', { name: 'Menos de 20 minutos' })).toHaveAttribute('aria-pressed', 'false')

  const onboarding = page.waitForRequest((r) => r.method() === 'POST' && /\/user\/[^/]+\/onboarding$/.test(r.url()))
  await next.click()
  await page.getByRole('button', { name: /^empezar$/i }).click()
  expect(JSON.parse((await onboarding).postData() ?? '{}')).toMatchObject({ cookMinutes: 60, leaveCooking: false, cookingStyle: 'batch' })
  await expect(page).toHaveURL(/\/menu/, { timeout: 30_000 })

  await page.goto('/profile/memoria')
  await expect(page.getByText(/martes: 60 min en total/)).toBeVisible({ timeout: 15_000 })
})
