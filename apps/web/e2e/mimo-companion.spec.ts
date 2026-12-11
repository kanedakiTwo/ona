/**
 * Mimo, the companion (D-023, specs/advisor.md): a floating button on every
 * page opens the same assistant; it knows which page you are on, keeps the
 * conversation while you move around, and /advisor now just opens it.
 * The assistant reply is mocked: this is about the companion, not the LLM.
 */

import { test, expect } from '@playwright/test'
import { registerFreshUser, completeOnboarding } from './_helpers'

test.beforeEach(async ({ page }) => {
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)
})

test('ask Mimo from the menu, keep the conversation on another page, page context sent', async ({ page }) => {
  test.setTimeout(60_000)
  const bodies: any[] = []
  await page.route('**/assistant/*/chat', async (route) => {
    bodies.push(route.request().postDataJSON())
    await route.fulfill({ json: { message: 'Hoy toca lentejas con verduras.', uiHint: 'text' } })
  })

  await page.goto('/menu')
  // No «Asesor» tab any more: Mimo is the floating button.
  await expect(page.getByRole('navigation', { name: 'Navegación principal' }).getByText('Asesor', { exact: true })).toHaveCount(0)
  await page.getByTestId('mimo-button').click()
  const panel = page.getByTestId('mimo-panel')
  await expect(panel).toBeVisible()

  await page.getByTestId('mimo-input').fill('¿Qué toca hoy?')
  await page.getByRole('button', { name: 'Enviar' }).click()
  await expect(panel.getByText('Hoy toca lentejas con verduras.')).toBeVisible()
  expect(bodies[0]).toMatchObject({ message: '¿Qué toca hoy?', mode: 'text', context: { path: '/menu' } })

  // Mimo's own face (PRO-137) in the header and beside Mimo's bubble — not
  // beside the user's; the floating button keeps the logo.
  const headerAvatar = panel.locator('header').getByTestId('mimo-avatar')
  await expect(headerAvatar).toHaveAttribute('src', '/brand/mimo-avatar-64.svg')
  await expect.poll(() => headerAvatar.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
  await expect(panel.getByTestId('mimo-messages').getByTestId('mimo-avatar')).toHaveCount(1)

  // Close, go elsewhere, reopen: the conversation is still there.
  await page.getByRole('button', { name: 'Cerrar' }).click()
  await expect(panel).toHaveCount(0)
  await expect(page.getByTestId('mimo-button').getByTestId('mimoia-symbol')).toBeVisible()
  await expect(page.getByTestId('mimo-button').getByTestId('mimo-avatar')).toHaveCount(0)
  await page.goto('/recipes')
  await page.getByTestId('mimo-button').click()
  await expect(page.getByTestId('mimo-panel').getByText('Hoy toca lentejas con verduras.')).toBeVisible()

  // The next turn carries the new page and the history.
  await page.getByTestId('mimo-input').fill('¿Y mañana?')
  await page.getByRole('button', { name: 'Enviar' }).click()
  await expect.poll(() => bodies.length).toBe(2)
  expect(bodies[1].context).toEqual({ path: '/recipes' })
  expect(bodies[1].history.map((m: any) => m.content)).toEqual(['¿Qué toca hoy?', 'Hoy toca lentejas con verduras.'])
})

test('/advisor opens Mimo on the menu', async ({ page }) => {
  await page.goto('/advisor')
  await expect(page).toHaveURL(/\/menu$/, { timeout: 10_000 })
  await expect(page.getByTestId('mimo-panel')).toBeVisible()
  await expect(page.getByTestId('ai-disclosure')).toBeVisible()
})

/**
 * Reenfoque (2026-12-11): the empty panel suggests what a household that
 * cooks because it has to asks, and a failed turn reads plain Spanish (the
 * raw «Internal server error» goes to the console only).
 */
test('the empty panel suggests «¿Qué cenamos hoy?»…, and a server error reads plain Spanish', async ({ page }) => {
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route('**/assistant/*/chat', (route) =>
    route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Internal server error"}' }),
  )
  const consoleErrors: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text())
  })

  await page.goto('/profile')
  await page.getByTestId('mimo-button').click()
  const panel = page.getByTestId('mimo-panel')
  await expect(panel).toBeVisible()
  for (const s of ['¿Qué cenamos hoy?', 'Hoy no llego: algo rápido', 'Hazme la lista de la compra']) {
    await expect(panel.getByRole('button', { name: s, exact: true })).toBeVisible()
  }
  await expect(panel.getByText('Quiero crear una receta nueva')).toHaveCount(0)
  await expect(panel.getByText(/mantequilla/)).toHaveCount(0)

  await page.getByTestId('mimo-input').fill('¿Qué cenamos hoy?')
  await page.getByRole('button', { name: 'Enviar' }).click()
  await expect(panel.getByText('Ahora mismo no puedo contestar. Prueba otra vez en un momento.')).toBeVisible({ timeout: 10_000 })
  await expect(panel.getByText(/Internal server error|No he podido responder/)).toHaveCount(0)
  expect(consoleErrors.some((e) => e.includes('Mimo no ha podido responder'))).toBe(true)
})
