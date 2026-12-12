/**
 * PRO-1116 — un aviso nunca impide guardar la receta. Un ingrediente que no
 * sale en ningún paso se guarda al primer «Guardar receta» y la ficha se lo
 * enseña a su autor en «Revisa». Un paso que nombra marisco que no está en la
 * lista pregunta antes, de un toque: «Añadir» pone la línea en los
 * ingredientes.
 */
import { test, expect } from '@playwright/test'
import { registerFreshUser, completeOnboarding } from './_helpers'

test.use({ viewport: { width: 390, height: 844 } })

test('las gambas del paso 2: «Añadir» pone la línea; la cebolla sin paso se guarda y queda en «Revisa»', async ({ page }) => {
  test.setTimeout(120_000)
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)

  await page.goto('/recipes/new')
  await page.locator('#recipe-name').fill('Lentejas con gambas de prueba')
  const ingredients = page.locator('#recipe-ingredients')
  await ingredients.fill(['200 g de lentejas', '1 cebolla'].join('\n'))
  const lines = page.getByTestId('ingredient-line')
  await expect(lines).toHaveCount(2)
  await expect(lines.nth(0)).toHaveAttribute('data-status', 'match', { timeout: 10_000 })
  await page.locator('#recipe-steps').fill(['1. Cuece las lentejas 30 minutos.', '2. Saltea las gambas y añádelas al final.'].join('\n'))
  await expect(page.getByTestId('step-line')).toHaveCount(2)

  // The one-tap question, before saving: nothing saved yet.
  await page.getByRole('button', { name: /^guardar receta$/i }).click()
  const question = page.getByTestId('diet-questions')
  await expect(question).toContainText('El paso 2 dice «gambas». ¿Lo añado a los ingredientes?', { timeout: 30_000 })
  await expect(page).toHaveURL(/\/recipes\/new/)
  await expect(question.getByRole('button', { name: 'Guardar así' })).toBeVisible()
  // No «Guardar igualmente» any more.
  await expect(page.getByRole('button', { name: /Guardar igualmente/ })).toHaveCount(0)

  // «Añadir» adds the line.
  await question.getByRole('button', { name: 'Añadir' }).click()
  await expect(ingredients).toHaveValue(['200 g de lentejas', '1 cebolla', 'gambas'].join('\n'))
  await expect(lines).toHaveCount(3)
  await expect(question).toHaveCount(0)

  // Saved at the first tap, with the onion no step names.
  await page.getByRole('button', { name: /^guardar receta$/i }).click()
  await page.waitForURL(/\/recipes\/[0-9a-f-]{36}\?creada=1/, { timeout: 30_000 })
  const notes = page.getByTestId('review-notes')
  await expect(notes).toContainText('Revisa', { timeout: 15_000 })
  await expect(notes).toContainText(/cebolla.*no se menciona en ningún paso/)
})
