/**
 * PRO-1558 (Laura, hogares de prueba, 2026-12-27): «Crema de champiñones»
 * «Para 1 ración» said «Cebolla (0.25 → redondea a 1) 1 ud». A quarter of an
 * onion now reads «¼ de cebolla», with no «redondea a».
 */
import { test, expect } from '@playwright/test'
import { registerFreshUser, completeOnboarding } from './_helpers'

test.use({ viewport: { width: 390, height: 844 } })

test('for 4 → for 1: «¼ de cebolla» and «½ de zanahoria», no «redondea a»', async ({ page }, testInfo) => {
  test.setTimeout(90_000)
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)

  await page.goto('/recipes/new')
  await page.locator('input[placeholder*="Tortilla" i]').fill('E2E cebolla por raciones')
  await page.getByRole('button', { name: /más opciones/i }).click()
  await page.locator('#recipe-servings').fill('4')

  await page.locator('#recipe-ingredients').fill('1 cebolla\n2 zanahorias')
  const lines = page.getByTestId('ingredient-line')
  await expect(lines.nth(0)).toHaveAttribute('data-status', 'match', { timeout: 10_000 })
  await expect(lines.nth(1)).toHaveAttribute('data-status', 'match', { timeout: 10_000 })
  await page.locator('#recipe-steps').fill('Picar la cebolla y la zanahoria')

  await Promise.all([
    page.waitForURL(/\/recipes\/[0-9a-f-]{36}\?creada=1/, { timeout: 20_000 }),
    page.getByRole('button', { name: /^guardar receta$/i }).click(),
  ])
  const id = page.url().match(/recipes\/([0-9a-f-]{36})/)![1]

  await page.goto(`/recipes/${id}?servings=1`)
  await expect(page.getByText('¼ de cebolla').first()).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText('½ de zanahoria').first()).toBeVisible()
  await expect(page.getByText(/redondea a/)).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('pro-1558-390.png'), fullPage: true })

  // At its own 4 servings the pieces are whole.
  await page.goto(`/recipes/${id}?servings=4`)
  await expect(page.getByText('¼ de cebolla')).toHaveCount(0)
})
