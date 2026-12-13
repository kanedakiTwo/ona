/**
 * PRO-1363 (Seguridad; hogares de prueba, el recién llegado, 2026-11-30 →
 * 12-04): the health box and «sin lactosa» ticked in «Tus alergias y tu
 * dieta», back with the phone's button, and on returning everything was
 * unticked with no warning. Now it is still marked, with a note that it isn't
 * saved yet; saving clears it. 390×844.
 */
import { test, expect, type Page } from '@playwright/test'
import { completeOnboarding, registerFreshUser } from './_helpers'

const API = process.env.API_URL ?? 'http://localhost:8765'

test.use({ viewport: { width: 390, height: 844 } })

async function session(page: Page) {
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const userId = await page.evaluate(() => JSON.parse(localStorage.getItem('ona_user') ?? '{}').id as string)
  return { headers: { Authorization: `Bearer ${token}` }, userId }
}

test('lo marcado en alergias sigue marcado al volver atrás y adelante (PRO-1363)', async ({ page }) => {
  test.setTimeout(120_000)
  await registerFreshUser(page)
  await completeOnboarding(page)
  const { headers, userId } = await session(page)

  await page.goto('/profile/casa/alergias?next=/menu')
  const screen = page.getByTestId('household-allergies')
  const box = screen.getByRole('checkbox', { name: 'Consiento que Mimoia trate mis datos de salud' })
  const lactose = screen.getByRole('button', { name: 'sin lactosa', exact: true })
  await expect(screen.getByRole('button', { name: 'Ahora no' })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByTestId('household-allergies-draft')).toHaveCount(0)
  await box.check()
  await lactose.click()
  await expect(lactose).toHaveAttribute('aria-pressed', 'true')
  await expect(screen.getByRole('button', { name: 'Guardar y ver el menú' })).toBeVisible()

  // Back (to the menu) and forward again: still marked, and it says it isn't saved.
  await page.goBack()
  await page.waitForURL((u) => !u.pathname.startsWith('/profile/casa/alergias'), { timeout: 15_000 })
  await page.goForward()
  await page.waitForURL(/\/profile\/casa\/alergias/, { timeout: 15_000 })
  await expect(page.getByTestId('household-allergies-draft')).toContainText('aún no está guardado', { timeout: 15_000 })
  await expect(box).toBeChecked()
  await expect(lactose).toHaveAttribute('aria-pressed', 'true')

  // Opened again from a link, the same.
  await page.goto('/menu')
  await page.goto('/profile/casa/alergias?next=/menu')
  await expect(page.getByTestId('household-allergies-draft')).toBeVisible({ timeout: 15_000 })
  await expect(lactose).toHaveAttribute('aria-pressed', 'true')

  // Saved: the account has it, and the screen no longer talks of a draft.
  await screen.getByRole('button', { name: 'Guardar y ver el menú' }).click()
  // If the week already had dishes, it offers to remake it first.
  const remake = page.getByTestId('household-allergies-remake')
  await Promise.race([page.waitForURL((u) => u.pathname === '/menu', { timeout: 15_000 }), remake.waitFor({ timeout: 15_000 })])
  if (await remake.isVisible()) await remake.getByRole('button', { name: 'Ver el menú tal cual' }).click()
  await page.waitForURL((u) => u.pathname === '/menu', { timeout: 15_000 })
  const me = await (await page.request.get(`${API}/user/${userId}`, { headers })).json()
  expect(me.restrictions).toEqual(['sin lactosa'])
  await page.goto('/profile/casa/alergias?next=/menu')
  await expect(lactose).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 })
  await expect(page.getByTestId('household-allergies-draft')).toHaveCount(0)
})
