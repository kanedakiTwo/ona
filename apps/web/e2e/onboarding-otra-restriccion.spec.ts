/**
 * PRO-1263 · «Otra…» in the sign-up (390×844). A test household (2026-11-17)
 * found the box disabled without a reason. Since 2026-12-11 the allergies are
 * active from the start: the first one opens the permission line once, and
 * what is written is read (rules: no Anthropic key in e2e) and shows in
 * Perfil.
 */
import { test, expect, type Page } from '@playwright/test'
import { finishAlta, registerFreshUser, walkAltaToRestrictions } from './_helpers'

const API_URL = process.env.API_URL ?? 'http://localhost:8765'

async function savedRestrictions(page: Page): Promise<string[]> {
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const me = JSON.parse((await page.evaluate(() => localStorage.getItem('ona_user')))!) as { id: string }
  const res = await page.request.get(`${API_URL}/user/${me.id}`, { headers: { Authorization: `Bearer ${token}` } })
  return (await res.json()).restrictions ?? []
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
})

test('«Otra…» in «Alergias e intolerancias»: active from the start, it asks the permission once and what is written is read and shows in Perfil', async ({ page }) => {
  test.setTimeout(90_000)
  await registerFreshUser(page)
  await page.goto('/onboarding')
  await walkAltaToRestrictions(page)

  await page.getByRole('group', { name: 'Alergias e intolerancias' }).getByRole('button', { name: 'Otra…' }).click()
  const other = page.getByLabel('Otra alergia o intolerancia')
  await expect(other).toBeEnabled()
  await other.fill('higado')
  await other.press('Enter')
  const line = page.getByTestId('health-consent-line')
  await expect(line).toBeVisible()
  await line.getByRole('button', { name: 'Sí, doy mi permiso' }).click()
  await expect(line).toHaveCount(0)
  // A second allergy doesn't ask again.
  await page.getByRole('button', { name: 'Gluten', exact: true }).click()
  await expect(line).toHaveCount(0)
  await finishAlta(page)

  const saved = await savedRestrictions(page)
  expect(saved).toEqual(expect.arrayContaining(['sin gluten', 'higado']))

  await page.goto('/profile/casa/alergias')
  const box = page.getByTestId('household-allergies')
  await expect(box.getByText('higado', { exact: true })).toBeVisible({ timeout: 20_000 })
})

test('«Otra…» in «En casa somos…»: a diet of its own becomes a chip, asks the permission and is saved', async ({ page }) => {
  test.setTimeout(90_000)
  await registerFreshUser(page)
  await page.goto('/onboarding')
  await walkAltaToRestrictions(page)

  const diets = page.getByRole('group', { name: 'En casa somos' })
  await diets.getByRole('button', { name: 'Otra…' }).click()
  const other = page.getByLabel('Otra forma de comer')
  await other.fill('sin cerdo')
  await other.press('Enter')
  await expect(diets.getByRole('button', { name: 'Quitar sin cerdo' })).toBeVisible()
  // «Veganos» typed there marks its chip instead.
  await other.fill('veganos')
  await other.press('Enter')
  await expect(diets.getByRole('button', { name: 'Veganos', exact: true })).toHaveAttribute('aria-pressed', 'true')
  const line = page.getByTestId('health-consent-line')
  await expect(line).toBeVisible()
  await line.getByRole('button', { name: 'Sí, doy mi permiso' }).click()
  await finishAlta(page)

  const saved = await savedRestrictions(page)
  expect(saved).toContain('vegano')
  expect(saved.some((r) => r.includes('cerdo'))).toBe(true)
})
