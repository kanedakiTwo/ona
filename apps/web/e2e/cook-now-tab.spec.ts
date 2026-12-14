/**
 * PRO-1107 · the «Cocinar» page (specs/cook-now.md): what the menu had for the
 * meal of now, the four questions (answers kept going back), the proposal
 * 1 + 2 (an alternative becomes the preferred one) and «Cocinar esta» with
 * the sheet that moves the planned dish. /cook-now/* is mocked so the
 * proposal doesn't depend on the seeded catalogue or the clock.
 *
 * Since 2026-12-11 it isn't a tab: the bar has four (Menú, Compra, Recetas,
 * Perfil) and the page is reached from the menu's «¿Otra cosa? Cocinar
 * ahora». Closing the «¿Y el …?» sheet cancels: nothing is sent and today's
 * dish stays; only «Quitarlo» takes it out. A day with nothing to cook today
 * has its own way in: «¿Cocináis algo hoy? Cocinar ahora». 390×844.
 */
import { test, expect, type Page } from '@playwright/test'
import { completeOnboarding, generateWeekWithListRows, registerFreshUser } from './_helpers'
import { pinClock } from './_clock'

const API = process.env.API_URL ?? 'http://localhost:8765'

const R1 = '00000000-0000-4000-8000-0000000000a1'
const R2 = '00000000-0000-4000-8000-0000000000a2'
const R3 = '00000000-0000-4000-8000-0000000000a3'

const TODAY = {
  weekStart: '2026-11-09',
  day: 2,
  meal: 'dinner',
  menuId: 'menu-e2e',
  planned: [{ recipeId: '00000000-0000-4000-8000-0000000000b1', recipeName: 'Merluza al horno', imageUrl: null, totalTime: 35 }],
  slotServings: null,
  targets: [
    { day: 3, replaces: null, disabled: false },
    { day: 4, replaces: 'Lentejas estofadas', disabled: true },
  ],
}

const item = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  recipe: { id, name, imageUrl: null, totalTime: 25 },
  fit: 'fits',
  missingEssential: [],
  short: [],
  missingSecondary: [],
  substitutions: [],
  uses: ['huevo'],
  expiring: [],
  ...extra,
})

async function mockCookNow(page: Page, chosen: unknown[]) {
  await page.route('**/cook-now/today', (route) => route.fulfill({ json: TODAY }))
  await page.route('**/cook-now/proposal', (route) => {
    const body = route.request().postDataJSON() as { requirePantryUse?: boolean }
    if (body.requirePantryUse) return route.fulfill({ json: { meal: 'dinner', fallback: false, items: [item(R2, 'Tortilla de patatas')] } })
    return route.fulfill({
      json: {
        meal: 'dinner',
        fallback: false,
        items: [
          item(R1, 'Revuelto de setas'),
          item(R2, 'Tortilla de patatas', { missingSecondary: ['cebolla'] }),
          item(R3, 'Crema de calabaza', { fit: 'margin' }),
        ],
      },
    })
  })
  await page.route('**/cook-now/phrase', (route) => route.fulfill({ json: { text: 'Aprovecha los huevos que tienes.' } }))
  await page.route('**/cook-now/choose', (route) => {
    chosen.push(route.request().postDataJSON())
    return route.fulfill({ json: { placed: true, menuId: 'menu-e2e', weekStart: '2026-11-09', day: 2, meal: 'dinner' } })
  })
}

test('«Cocinar»: from the menu, the four questions, the proposal and «Cocinar esta» moving the planned dish', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await pinClock(page)
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)
  // Today has a dish, so the menu shows «¿Otra cosa? Cocinar ahora» under it.
  await generateWeekWithListRows(page)
  const chosen: unknown[] = []
  await mockCookNow(page, chosen)

  // The bar has four tabs, without «Cocinar».
  await page.goto('/menu')
  const nav = page.getByRole('navigation', { name: 'Navegación principal' })
  await expect(nav.getByRole('link')).toHaveCount(4, { timeout: 20_000 })
  await expect(nav.getByRole('link', { name: 'Cocinar' })).toHaveCount(0)

  // The way in: «¿Otra cosa? Cocinar ahora» under today's dish.
  const cookNow = page.getByTestId('menu-cook-now')
  await expect(cookNow).toHaveText('¿Otra cosa? Cocinar ahora', { timeout: 20_000 })
  await cookNow.click()
  await expect(page).toHaveURL(/\/cocinar$/, { timeout: 20_000 })
  await expect(page.getByTestId('cook-now-today')).toContainText('Hoy toca Merluza al horno')
  await expect(page.getByRole('link', { name: 'Empezar a cocinar' })).toHaveAttribute(
    'href',
    `/recipes/${TODAY.planned[0].recipeId}/cook?servings=1&menu=menu-e2e&day=2&meal=dinner`,
  )
  // «Con lo que tienes» moved here from /menu.
  await expect(page.getByTestId('cook-now-pantry-match')).toContainText('Tortilla de patatas')
  await expect(page.locator('#despensa')).toContainText('Tu despensa')

  await page.getByRole('button', { name: '¿Otra cosa? Cocinar ahora' }).click()
  await expect(page.getByRole('heading', { name: '¿Cuánto tiempo tienes?' })).toBeVisible()
  await page.getByRole('button', { name: '30 min' }).click()
  await expect(page.getByRole('heading', { name: '¿Para cuántos?' })).toBeVisible()
  await page.getByRole('button', { name: 'Uno más' }).click()
  await expect(page.getByLabel('Personas')).toHaveText('2')
  // Back keeps the answer.
  await page.getByRole('button', { name: 'Atrás' }).click()
  await expect(page.getByRole('button', { name: '30 min' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: '30 min' }).click()
  await expect(page.getByLabel('Personas')).toHaveText('2')
  await page.getByRole('button', { name: 'Seguir' }).click()
  await page.getByRole('button', { name: 'Sí, algo' }).click()
  await expect(page.getByRole('heading', { name: '¿Qué tienes en casa?' })).toBeVisible()
  await page.getByRole('button', { name: 'Proponme una receta' }).click()

  const proposal = page.getByTestId('cook-now-proposal')
  await expect(proposal.getByRole('heading', { name: 'Revuelto de setas' })).toBeVisible({ timeout: 10_000 })
  await expect(proposal).toContainText('No te falta nada')
  await expect(proposal).toContainText('Aprovecha los huevos que tienes.')
  // An alternative becomes the preferred one.
  await proposal.getByRole('button', { name: /Tortilla de patatas/ }).click()
  await expect(proposal.getByRole('heading', { name: 'Tortilla de patatas' })).toBeVisible()
  await expect(proposal).toContainText('Puedes hacerla sin cebolla')

  await page.getByRole('button', { name: 'Cocinar esta' }).click()
  let sheet = page.getByRole('dialog')
  await expect(sheet).toContainText('¿Y el Merluza al horno?')
  // Closing the sheet (the X, Escape) cancels: nothing is sent, the dish stays, the proposal stays.
  await sheet.getByRole('button', { name: 'Cerrar' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: 'Cocinar esta' }).click()
  await expect(page.getByRole('dialog')).toContainText('¿Y el Merluza al horno?')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(chosen).toEqual([])
  await expect(page).toHaveURL(/\/cocinar$/)
  await expect(proposal.getByRole('heading', { name: 'Tortilla de patatas' })).toBeVisible()

  await page.getByRole('button', { name: 'Cocinar esta' }).click()
  sheet = page.getByRole('dialog')
  await sheet.getByRole('button', { name: 'Pasarlo a otro día' }).click()
  await expect(sheet.getByRole('button', { name: /El viernes/ })).toBeDisabled()
  await sheet.getByRole('button', { name: /Mañana/ }).click()

  await expect(page).toHaveURL(new RegExp(`/recipes/${R2}/cook\\?servings=2&menu=menu-e2e&day=2&meal=dinner`), { timeout: 15_000 })
  // Two people against a household of one: the slot keeps its own count.
  expect(chosen).toEqual([{ recipeId: R2, servings: 2, displacedTo: 3 }])
})

test('nothing to cook today: «¿Cocináis algo hoy? Cocinar ahora» takes you to /cocinar', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 390, height: 844 })
  const { weekStart, dayIdx } = await pinClock(page)
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const userId = await page.evaluate(() => JSON.parse(localStorage.getItem('ona_user') ?? '{}').id as string)
  const headers = { Authorization: `Bearer ${token}` }
  const gen = await page.request.post(`${API}/menu/generate`, { headers, data: { userId, weekStart } })
  expect(gen.ok(), `menu/generate ${gen.status()}`).toBeTruthy()
  // Today with no meal at all.
  const menu = await (await page.request.get(`${API}/menu/${userId}/${weekStart}`, { headers })).json()
  for (const meal of Object.keys(menu.days?.[dayIdx] ?? {})) {
    const del = await page.request.delete(`${API}/menu/${menu.id}/day/${dayIdx}/meal/${meal}`, { headers })
    expect(del.ok(), `empty ${meal} today: ${del.status()}`).toBeTruthy()
  }
  await mockCookNow(page, [])

  await page.goto('/menu')
  await expect(page.getByTestId('menu-hero')).toHaveCount(0, { timeout: 20_000 })
  const cookNow = page.getByTestId('menu-cook-now')
  await expect(cookNow).toHaveText('¿Cocináis algo hoy? Cocinar ahora', { timeout: 20_000 })
  await cookNow.click()
  await expect(page).toHaveURL(/\/cocinar$/, { timeout: 20_000 })
  await expect(page.getByTestId('cook-now-today')).toBeVisible()
})

test('«Cocinar» is not in the desktop sidebar either; the page still opens', async ({ page }) => {
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await registerFreshUser(page)
  await completeOnboarding(page)
  await mockCookNow(page, [])
  await page.goto('/menu')
  const sidebar = page.locator('aside[aria-label="Navegación principal"]')
  await expect(sidebar.getByRole('link', { name: 'Compra', exact: true })).toBeVisible({ timeout: 20_000 })
  await expect(sidebar.getByRole('link', { name: 'Cocinar', exact: true })).toHaveCount(0)
  await page.goto('/cocinar')
  await expect(page).toHaveURL(/\/cocinar$/, { timeout: 20_000 })
  await expect(page.getByRole('heading', { level: 1 })).toContainText('cocinamos')
  await expect(page.getByTestId('cook-now-today')).toBeVisible()
  // The old «Con lo que tienes» card is gone from the menu.
  await page.goto('/menu')
  await expect(page.getByText('Puedes cocinar')).toHaveCount(0)
})
