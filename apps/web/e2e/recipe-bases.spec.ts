/**
 * PRO-373 / PRO-1341 (D-1033) — bases: «hazla o cómprala», 390×844.
 *
 * A dish with a base (`_recipeBases.ts`, the user's own recipes written into
 * the test database) is on next week's menu. On the dish's ficha, «La compro»
 * changes the shopping list: the base's ingredients go and one line of the
 * product comes, «Para: <plato>». The base shows when searching for it (with
 * its «Base» mark), never in the plain `/recipes` grid. Without a database to
 * write to, the spec skips.
 */

import { test, expect, type Page } from '@playwright/test'
import { completeOnboarding, registerFreshUser, uniqueId } from './_helpers'
import { testDatabaseUrl } from './_catalogDrafts'
import { removeOwnDishWithBase, seedOwnDishWithBase, type SeededDishWithBase } from './_recipeBases'
import { madridToday } from './_clock'

const API_URL = process.env.API_URL ?? 'http://localhost:8765'

test.use({ viewport: { width: 390, height: 844 } })

let seeded: SeededDishWithBase | null = null

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  if (seeded) await removeOwnDishWithBase(seeded).catch(() => {})
  seeded = null
})

type ListItem = { name: string; quantity: number; unit: string; bases?: string[]; forDishes?: string[] }

/** Monday of next week (`YYYY-MM-DD`): its days are never past, and the default list reaches its Sunday. */
function nextMonday(): string {
  const today = new Date(`${madridToday()}T12:00:00Z`)
  const monday = new Date(today)
  monday.setUTCDate(today.getUTCDate() - ((today.getUTCDay() + 6) % 7) + 7)
  return monday.toISOString().slice(0, 10)
}

async function auth(page: Page) {
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const user = JSON.parse((await page.evaluate(() => localStorage.getItem('ona_user'))) ?? '{}') as { id: string }
  return { headers: { Authorization: `Bearer ${token}` }, userId: user.id }
}

async function listItems(page: Page, headers: Record<string, string>): Promise<ListItem[]> {
  const r = await page.request.get(`${API_URL}/shopping-list`, { headers })
  expect(r.ok(), `GET /shopping-list ${r.status()}`).toBeTruthy()
  return ((await r.json()).items ?? []) as ListItem[]
}

test('«La compro» on the dish changes the list; the base is found by the search, not in the grid', async ({ page }) => {
  test.skip(!testDatabaseUrl(), 'needs the test database (DATABASE_URL)')
  test.setTimeout(90_000)
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)
  const { headers, userId } = await auth(page)
  seeded = await seedOwnDishWithBase(userId, uniqueId())
  const s = seeded

  // The dish on next week's Wednesday dinner.
  const weekStart = nextMonday()
  const gen = await page.request.post(`${API_URL}/menu/generate`, { headers, data: { userId, weekStart } })
  expect(gen.ok(), `menu/generate ${gen.status()}`).toBeTruthy()
  const menu = await (await page.request.get(`${API_URL}/menu/${userId}/${weekStart}`, { headers })).json()
  if (menu.days?.[2]?.dinner) await page.request.delete(`${API_URL}/menu/${menu.id}/day/2/meal/dinner`, { headers })
  const add = await page.request.post(`${API_URL}/menu/${menu.id}/day/2/meal/dinner`, { headers, data: { recipeId: s.dishId } })
  expect(add.ok(), `add the dish: ${add.status()}`).toBeTruthy()

  // «La hago» (Cocina's start): the base's ingredients, no product line.
  const before = await listItems(page, headers)
  expect(before.some((i) => i.bases?.includes(s.baseName))).toBe(true)
  expect(before.some((i) => i.forDishes?.length)).toBe(false)

  await page.goto(`/recipes/${s.dishId}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(s.dishName, { timeout: 15_000 })
  const block = page.getByTestId('recipe-bases')
  await block.scrollIntoViewIfNeeded()
  await expect(block.getByRole('link', { name: s.baseName })).toBeVisible()
  // Grams of base for the servings on screen (4 servings of 100 g for the dish's batch).
  await expect(block.getByTestId('recipe-base')).toContainText(/ · \d+ g/)
  await expect(block.getByTestId('recipe-base-bought')).toContainText('Mira la etiqueta: tomate primero')
  const make = block.getByRole('button', { name: /^La hago/ })
  const buy = block.getByRole('button', { name: 'La compro' })
  await expect(make).toHaveAttribute('aria-pressed', 'true')
  await buy.click()
  await expect(buy).toHaveAttribute('aria-pressed', 'true', { timeout: 10_000 })
  await expect(block.getByTestId('recipe-base-said')).toContainText('comprada')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  // The list: one line of the product, for the dish; the base's own ingredients gone.
  const after = await listItems(page, headers)
  const product = after.find((i) => i.forDishes?.includes(s.dishName))
  expect(product, JSON.stringify(after.map((i) => i.name))).toBeTruthy()
  expect(product!.name).toBe(s.productName)
  expect(after.some((i) => i.bases?.includes(s.baseName))).toBe(false)

  // The base's ficha: the dishes that use it and «Si no la haces».
  await block.getByRole('link', { name: s.baseName }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(s.baseName, { timeout: 15_000 })
  await expect(page.getByTestId('recipe-base-info')).toContainText('la usa 1 plato')
  await expect(page.getByTestId('recipe-base-used-by').getByRole('link', { name: s.dishName })).toBeVisible()
  await expect(page.getByTestId('recipe-base-if-not')).toContainText(s.productName)

  // Search: the base comes up with its mark; the grid (no search) never lists it.
  const grid = await (await page.request.get(`${API_URL}/recipes?perPage=100&mine=1`, { headers })).json()
  expect(grid.map((r: { id: string }) => r.id)).toContain(s.dishId)
  expect(grid.map((r: { id: string }) => r.id)).not.toContain(s.baseId)
  await page.goto('/recipes')
  await page.getByRole('textbox', { name: 'Buscar recetas' }).fill(s.baseName)
  const card = page.getByTestId('recipe-card').filter({ hasText: s.baseName })
  await expect(card).toBeVisible({ timeout: 15_000 })
  await expect(card.getByTestId('recipe-card-base')).toHaveText('Base')
})

test('no bases, no block', async ({ page }) => {
  const list: Array<{ id: string; name: string }> = await (await page.request.get(`${API_URL}/recipes`)).json()
  await page.goto(`/recipes/${list[0].id}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(list[0].name, { timeout: 15_000 })
  await expect(page.getByTestId('recipe-bases')).toHaveCount(0)
  await expect(page.getByTestId('recipe-base-info')).toHaveCount(0)
})
