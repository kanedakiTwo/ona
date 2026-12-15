/**
 * «‹» goes back to where you came from (specs/pwa.md, «its own way
 * back», lib/navHistory.ts, hooks/useBack.ts). Mobile (390×844).
 *
 *  1. Menu (next week, Wednesday) → recipe → «Empezar a cocinar» → «Salir»
 *     → «Volver»: back on the menu, on that week and day. It used to go back
 *     into cook mode («Salir» pushed the recipe again, and «Volver» went back
 *     in history to cook mode), a loop recipe ⇄ cook mode.
 *  2. Perfil → «Tus tiendas» → «‹ Perfil»: back on Perfil. It used to say
 *     «Volver a la compra» and open the orders page.
 *  3. «Tus tiendas» opened directly (a link, a reload): «‹» opens its parent,
 *     the orders page.
 */
import { test, expect, type Page } from '@playwright/test'
import { completeOnboarding, menuWithRecipesOn, registerFreshUser } from './_helpers'
import { madridMondayIn } from './_clock'

const API = process.env.API_URL ?? 'http://localhost:8765'

test.use({ viewport: { width: 390, height: 844 } })

async function session(page: Page) {
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const userId = await page.evaluate(() => JSON.parse(localStorage.getItem('ona_user') ?? '{}').id as string)
  return { headers: { Authorization: `Bearer ${token}` }, userId }
}

test('menu → recipe → cook mode → «Salir» → «Volver» lands on the menu’s week and day, not in cook mode', async ({ page }) => {
  test.setTimeout(150_000)
  await registerFreshUser(page)
  await completeOnboarding(page)
  const { headers, userId } = await session(page)
  const weekStart = madridMondayIn(1)
  const gen = await page.request.post(`${API}/menu/generate`, { headers, data: { userId, weekStart, force: true } })
  expect(gen.ok(), `generate: ${gen.status()}`).toBeTruthy()
  const menu = await menuWithRecipesOn(page, headers, userId, weekStart, [[2, 'lunch'], [2, 'dinner']])
  const lunch = menu.days[2].lunch.dishes.find((d: { kind: string }) => d.kind === 'recipe').recipeName as string

  // Next week's Wednesday, with the UI (so the URL carries ?week= and ?day=).
  await page.goto('/menu')
  await page.getByRole('main').getByRole('button', { name: 'Semana siguiente' }).click()
  const strip = page.getByRole('navigation', { name: 'Días de la semana' })
  await expect(page.getByRole('button', { name: /próxima semana · volver a hoy/i })).toBeVisible({ timeout: 20_000 })
  await strip.getByRole('button').nth(2).click()
  await expect(strip.getByRole('button').nth(2)).toHaveAttribute('aria-pressed', 'true')

  await page.getByRole('link', { name: new RegExp(lunch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }).first().click()
  await expect(page).toHaveURL(/\/recipes\/[^/?]+\?/, { timeout: 15_000 })
  const recipeUrl = page.url()

  // Cook mode and out again: back on the recipe…
  await page.getByTestId('recipe-action-bar').getByRole('link', { name: 'Empezar a cocinar' }).click()
  await expect(page).toHaveURL(/\/cook/, { timeout: 15_000 })
  await page.getByRole('button', { name: 'Salir del modo cocina' }).click()
  await expect(page).toHaveURL(recipeUrl, { timeout: 15_000 })

  // …whose «Volver» is the menu, on that week and day.
  await page.getByRole('link', { name: 'Volver' }).first().click()
  await expect(page).toHaveURL(new RegExp(`/menu\\?.*week=${weekStart}`), { timeout: 15_000 })
  await expect(page.getByRole('button', { name: /próxima semana · volver a hoy/i })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('navigation', { name: 'Días de la semana' }).getByRole('button').nth(2)).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})

test('«Tus tiendas» goes back to the page it was opened from, or to the orders when opened directly', async ({ page }) => {
  test.setTimeout(90_000)
  await registerFreshUser(page)
  await completeOnboarding(page)

  // From Perfil: «‹ Perfil», back on Perfil.
  await page.goto('/profile')
  await page.locator('main').getByRole('link', { name: /^Tus tiendas/ }).click()
  await expect(page).toHaveURL(/\/compra\/tiendas$/, { timeout: 15_000 })
  const back = page.locator('main').getByRole('link', { name: 'Perfil', exact: true })
  await expect(back).toBeVisible({ timeout: 15_000 })
  await back.click()
  await expect(page).toHaveURL(/\/profile$/, { timeout: 15_000 })

  // Opened directly: «‹ Volver a la compra», the orders page.
  await page.goto('/compra/tiendas')
  await page.locator('main').getByRole('link', { name: 'Volver a la compra' }).click()
  await expect(page).toHaveURL(/\/compra$/, { timeout: 15_000 })
})
