/**
 * /profile/memoria: «Guardar» keeps the text still in the box.
 *
 * Regression (2026-10-14): Miguel typed two nutrition beliefs and pressed
 * «Guardar» without the «+» button; the list was saved empty and the row
 * showed «—». The string-array editor now adds a valid draft on save.
 *
 * Reenfoque (2026-12-11): the page lists only the facts that have a value
 * (no empty rows with «Añadir»), so the belief is there first and edited.
 */

import { test, expect } from '@playwright/test'
import { registerFreshUser, completeOnboarding } from './_helpers'

const API_URL = process.env.API_URL ?? 'http://localhost:8765'

test.beforeEach(async ({ page }) => {
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)
})

test('no empty «Añadir» rows; editing a belief and saving without pressing + keeps the new one', async ({ page }) => {
  await page.goto('/profile/memoria')
  await expect(page.getByRole('heading', { name: 'Rutina' })).toBeVisible({ timeout: 15_000 })
  // Only what has a value (plus the time and the comunidad autónoma, set here).
  await expect(page.getByRole('button', { name: /Principios nutricionales.*Añadir/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Equipo de cocina.*Añadir/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Nivel de cocinero.*Añadir/ })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Perfil físico' })).toHaveCount(0)

  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const saved = await page.request.patch(`${API_URL}/memory`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { key: 'nutrition_principles', value: ['Mucho pescado azul'] },
  })
  expect(saved.ok(), await saved.text()).toBeTruthy()
  await page.reload()

  await page.getByRole('button', { name: 'Opciones de Principios nutricionales' }).click()
  await page.getByRole('button', { name: /^Editar Principios nutricionales/ }).click()
  // The second one stays in the box: «Guardar» must keep it too.
  await page.getByPlaceholder('Ej. Ayuno intermitente 16/8').fill('Nada de azúcar refinado')
  await page.getByRole('button', { name: 'Guardar' }).click()

  await expect(page.getByText('Mucho pescado azul, Nada de azúcar refinado')).toBeVisible({ timeout: 10_000 })

  // Persisted, not just local state.
  await page.reload()
  await expect(page.getByText('Mucho pescado azul, Nada de azúcar refinado')).toBeVisible({ timeout: 10_000 })
})
