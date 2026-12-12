/**
 * La lista de la compra, con lo justo (specs/shopping.md): un hogar nuevo ve
 * «Mandar la lista» lo primero, sin la tarjeta de progreso («0/34
 * completados»), sin la del precio («0 con precio») y sin «Pedir a mis
 * tiendas» (no tiene tiendas). Al tachar un producto aparece el progreso.
 * 390×844.
 */
import { test, expect } from '@playwright/test'
import { completeOnboarding, generateWeekWithListRows, registerFreshUser } from './_helpers'
import { pinClock } from './_clock'

test.use({ timezoneId: 'Europe/Madrid', viewport: { width: 390, height: 844 } })

test('un hogar nuevo ve «Mandar la lista» lo primero y nada más; al tachar, el progreso', async ({ page }) => {
  test.setTimeout(120_000)
  await pinClock(page)
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)
  await generateWeekWithListRows(page)

  await page.goto('/shopping')
  await expect(page.getByTestId('shopping-line').first()).toBeVisible({ timeout: 20_000 })

  // «Mandar la lista», lo primero bajo el título: antes que los chips de fechas.
  const send = page.getByTestId('send-list')
  await expect(send).toBeVisible()
  await expect(send).toBeInViewport()
  const sendBox = (await send.boundingBox())!
  const chipsBox = (await page.getByTestId('shopping-chip-row').boundingBox())!
  expect(sendBox.y).toBeLessThan(chipsBox.y)

  // Nada de progreso, precio ni tiendas.
  await expect(page.getByTestId('shopping-progress')).toHaveCount(0)
  await expect(page.getByText('completados')).toHaveCount(0)
  await expect(page.getByTestId('shopping-total-title')).toHaveCount(0)
  await expect(page.getByText(/con precio/)).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Pedir a mis tiendas' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Opciones de la compra' }).click()
  const sheet = page.getByRole('dialog')
  await expect(sheet.getByText('Añadir a mano')).toBeVisible()
  await expect(sheet.getByText('Pedir a mis tiendas')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // Al tachar un producto, aparece el progreso.
  const tick = page.getByRole('button', { name: 'Marcar como comprado' }).first()
  await expect(tick).toBeEnabled({ timeout: 15_000 })
  await tick.click()
  await expect(page.getByTestId('shopping-progress')).toBeVisible({ timeout: 10_000 })
  await expect(page.getByTestId('shopping-done')).toHaveText('1')
})
