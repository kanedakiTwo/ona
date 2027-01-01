/**
 * «¿La haces siempre en cantidad para guardar?» (recipe_notes.min_servings,
 * 2026-12-15): behind «Más opciones» in the detail's Notas tab. «Sí» starts
 * the counter at the household's servings + 2, it never goes below + 1, each
 * change says «Guardado» and the line says what the list will buy. It
 * survives a reload (and «Más opciones» then opens by itself), the scaler
 * starts there, and «Editado por…» doesn't name yourself. The shopping-list
 * effect is unit-tested (sumDinersByRecipe); the counter's limits too
 * (recipeMinServings.test.ts). Mobile (390×844).
 */

import { test, expect } from '@playwright/test'
import { householdToDiners } from '@ona/shared'
import { completeOnboarding, registerFreshUser } from './_helpers'

const API = process.env.API_URL ?? 'http://localhost:8765'

test.use({ viewport: { width: 390, height: 844 } })

test('«¿La haces siempre en cantidad para guardar?»: Sí, the counter from the household + 2, «Guardado»', async ({ page }) => {
  test.setTimeout(60_000)
  await registerFreshUser(page)
  await completeOnboarding(page)
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const userId = await page.evaluate(() => JSON.parse(localStorage.getItem('ona_user') ?? '{}').id as string)
  const me = await (await page.request.get(`${API}/user/${userId}`, { headers: { Authorization: `Bearer ${token}` } })).json()
  const house = householdToDiners(me.adults ?? 1, me.kidsCount ?? 0)

  const list = await page.request.get(`${API}/recipes?perPage=1`)
  const [recipe] = await list.json()
  await page.goto(`/recipes/${recipe.id}#notas`)

  const panel = page.getByRole('tabpanel', { name: /notas/i })
  await expect(panel.getByText('Tus notas')).toBeVisible({ timeout: 15_000 })
  // An advanced option: folded until «Más opciones».
  const question = panel.getByText('¿La haces siempre en cantidad para guardar?')
  await expect(question).toHaveCount(0)
  await panel.getByRole('button', { name: 'Más opciones', exact: true }).click()
  await expect(question).toBeVisible()
  await expect(panel.getByRole('button', { name: 'No', exact: true })).toHaveAttribute('aria-pressed', 'true')

  await panel.getByRole('button', { name: 'Sí', exact: true }).click()
  await expect(panel.getByTestId('min-servings-value')).toHaveText(String(house + 2))
  await expect(panel.getByTestId('min-servings-status')).toHaveText('Guardado')
  await expect(panel.getByText(`La lista comprará para ${house + 2} cada vez; lo que sobre, a la nevera o al congelador.`)).toBeVisible()
  await expect(panel.getByText(/compra compra/)).toHaveCount(0)

  // Never below the household + 1.
  await panel.getByRole('button', { name: 'Una ración menos' }).click()
  await expect(panel.getByTestId('min-servings-value')).toHaveText(String(house + 1))
  await expect(panel.getByRole('button', { name: 'Una ración menos' })).toBeDisabled()
  await panel.getByRole('button', { name: 'Una ración más' }).click()
  await panel.getByRole('button', { name: 'Una ración más' }).click()
  const n = house + 3
  await expect(panel.getByTestId('min-servings-value')).toHaveText(String(n))
  await expect(panel.getByTestId('min-servings-status')).toHaveText('Guardado')
  // Your own change: no «Editado por» with your own name.
  await expect(page.getByTestId('notes-edited-by')).toHaveCount(0)

  await page.reload()
  // The open tab survives the reload (#notas), and «Más opciones» opens by itself: it has something.
  await expect(page.getByRole('tab', { name: /^notas$/i })).toHaveAttribute('aria-selected', 'true', { timeout: 15_000 })
  await expect(panel.getByTestId('min-servings-value')).toHaveText(String(n), { timeout: 15_000 })
  await expect(panel.getByText(`La lista comprará para ${n} cada vez; lo que sobre, a la nevera o al congelador.`)).toBeVisible()
  await expect(page.getByTestId('notes-edited-by')).toHaveCount(0)
  // …and the servings stepper (Ingredientes tab) starts there, not at the household's.
  await page.getByRole('tab', { name: /^ingredientes$/i }).click()
  await expect(page.getByTestId('servings-value')).toHaveText(`${n} raciones`)
  await page.getByRole('tab', { name: /^notas$/i }).click()

  await panel.getByRole('button', { name: 'No', exact: true }).click()
  await expect(panel.getByTestId('min-servings-value')).toHaveCount(0)
  await expect(panel.getByTestId('min-servings-status')).toHaveText('Guardado')
})
