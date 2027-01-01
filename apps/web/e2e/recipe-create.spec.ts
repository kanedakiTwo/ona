/**
 * Flow: create a new recipe end-to-end through /recipes/new.
 *
 * This spec exists because in May 2026 the "Crear receta" button shipped
 * silently broken (missing `servings` + wrong `steps` shape vs the server
 * schema) and the form swallowed the validation errors. No test caught
 * it. This spec covers the happy path so the same class of bug fails CI
 * on the next push.
 *
 * The seed has «ajo»; the ingredients go one per line (PRO-1115).
 */

import { test, expect } from '@playwright/test'
import { registerFreshUser, completeOnboarding } from './_helpers'

test.beforeEach(async ({ page }) => {
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)
})

test('happy path: fill name, ingredient and step, «Guardar receta», land on the new recipe', async ({ page }) => {
  await page.goto('/recipes/new')
  await expect(page).toHaveURL(/\/recipes\/new/)

  // Name
  await page.locator('input[placeholder*="Tortilla" i]').fill('E2E receta de prueba')

  // Servings, times, meals and seasons: filled in by themselves (PRO-1114).

  // Ingredients, one per line (PRO-1115): «✓» once the library knows it.
  await page.locator('#recipe-ingredients').fill('10 g de ajo')
  await expect(page.getByTestId('ingredient-line').first()).toHaveAttribute('data-status', 'match', { timeout: 10_000 })

  // Step
  await page.locator('#recipe-steps').fill('Pelar y picar el ajo')

  // Submit
  const submit = page.getByRole('button', { name: /^guardar receta$/i })
  await expect(submit).toBeEnabled()

  // Since PRO-1114 a successful create lands on the ficha with «Lista. He puesto…».
  await Promise.all([
    page.waitForURL(/\/recipes\/[0-9a-f-]{36}\?creada=1/, { timeout: 20_000 }),
    submit.click(),
  ])
  await expect(page.getByTestId('recipe-created-strip')).toBeVisible({ timeout: 15_000 })

  // The edit form loads the persisted recipe from the API: proof the row was
  // actually written.
  const id = page.url().match(/recipes\/([0-9a-f-]{36})/)![1]
  await page.goto(`/recipes/${id}/edit`)
  await expect(page.locator('#recipe-name')).toHaveValue('E2E receta de prueba', { timeout: 10_000 })
})

test('an incomplete form says what is missing next to «Guardar receta»', async ({ page }) => {
  await page.goto('/recipes/new')

  // A greyed-out button alone says nothing: the hint names what's missing,
  // one by one, until name, an ingredient and a step are there (PRO-1114).
  const submit = page.getByRole('button', { name: /^guardar receta$/i })
  const hint = page.getByTestId('save-hint')
  await expect(submit).toBeDisabled()
  await expect(hint).toContainText(/ponle un nombre/i)

  await page.locator('#recipe-name').fill('E2E receta a medias')
  await expect(hint).toContainText(/al menos un ingrediente/i)
  await page.locator('#recipe-ingredients').fill('10 g de ajo')
  await expect(hint).toContainText(/al menos un paso/i)
  await page.locator('#recipe-steps').fill('Pelar y picar el ajo')
  await expect(hint).toHaveCount(0)
  await expect(submit).toBeEnabled()
})
