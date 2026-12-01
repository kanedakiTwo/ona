/**
 * PRO-1342 (D-1033) — acompañamientos enlazados al plato, 390×844.
 *
 * A dish with a linked side (`_recipeSides.ts`, the user's own recipes
 * written into the test database) is on next week's menu. The side's
 * ingredients are in the shopping list («Para acompañar: …»); on the dish's
 * ficha, «Acompáñalo con: …» and «Sin acompañamiento» takes them off the
 * list; «Con acompañamiento» brings them back. Without a database to write
 * to, the spec skips.
 */
import { test, expect, type Page } from '@playwright/test'
import { completeOnboarding, registerFreshUser, uniqueId } from './_helpers'
import { testDatabaseUrl } from './_catalogDrafts'
import { removeOwnDishWithSide, seedOwnDishWithSide, type SeededDishWithSide } from './_recipeSides'
import { madridToday } from './_clock'

const API_URL = process.env.API_URL ?? 'http://localhost:8765'

test.use({ viewport: { width: 390, height: 844 } })

let seeded: SeededDishWithSide | null = null

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  if (seeded) await removeOwnDishWithSide(seeded).catch(() => {})
  seeded = null
})

type ListItem = { name: string; quantity: number; unit: string; sides?: string[] }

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

test('«Sin acompañamiento» on the dish takes the side\'s ingredients off the list', async ({ page }) => {
  test.skip(!testDatabaseUrl(), 'needs the test database (DATABASE_URL)')
  test.setTimeout(90_000)
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)
  const { headers, userId } = await auth(page)
  seeded = await seedOwnDishWithSide(userId, uniqueId())
  const s = seeded

  // The dish on next week's Wednesday dinner.
  const weekStart = nextMonday()
  const gen = await page.request.post(`${API_URL}/menu/generate`, { headers, data: { userId, weekStart } })
  expect(gen.ok(), `menu/generate ${gen.status()}`).toBeTruthy()
  const menu = await (await page.request.get(`${API_URL}/menu/${userId}/${weekStart}`, { headers })).json()
  if (menu.days?.[2]?.dinner) await page.request.delete(`${API_URL}/menu/${menu.id}/day/2/meal/dinner`, { headers })
  const add = await page.request.post(`${API_URL}/menu/${menu.id}/day/2/meal/dinner`, { headers, data: { recipeId: s.dishId } })
  expect(add.ok(), `add the dish: ${add.status()}`).toBeTruthy()
  // The menu never put the side on a slot of its own.
  const after = await (await page.request.get(`${API_URL}/menu/${userId}/${weekStart}`, { headers })).json()
  expect(JSON.stringify(after.days)).not.toContain(s.sideId)

  // With the side: its ingredients are in the list, «Para acompañar».
  const withSide = await listItems(page, headers)
  expect(withSide.some((i) => i.sides?.includes(s.sideName)), JSON.stringify(withSide.map((i) => i.name))).toBe(true)
  await page.goto('/shopping')
  await expect(page.getByTestId('shopping-sides').filter({ hasText: s.sideName }).first()).toBeAttached({ timeout: 15_000 })

  // The ficha: «Acompáñalo con…», at the end of the ingredients.
  await page.goto(`/recipes/${s.dishId}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(s.dishName, { timeout: 15_000 })
  // The ficha refetches at the household's servings: locators, not handles
  // (the block remounts), and the click scrolls by itself.
  const block = page.getByTestId('recipe-sides')
  await expect(block).toContainText('Acompáñalo con:', { timeout: 15_000 })
  await expect(block.getByRole('link', { name: s.sideName })).toBeVisible()
  await expect(block).toContainText(/· \d+([,.]\d)? personas?/)
  const withBtn = block.getByRole('button', { name: 'Con acompañamiento' })
  const withoutBtn = block.getByRole('button', { name: 'Sin acompañamiento' })
  await expect(withBtn).toHaveAttribute('aria-pressed', 'true')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  await withoutBtn.click()
  await expect(withoutBtn).toHaveAttribute('aria-pressed', 'true', { timeout: 10_000 })
  await expect(block.getByTestId('recipe-sides-said')).toContainText('sin acompañamiento')

  // Without the side: none of its ingredients is bought; the dish's still are.
  const withoutSide = await listItems(page, headers)
  expect(withoutSide.some((i) => i.sides?.includes(s.sideName))).toBe(false)
  expect(withoutSide.length).toBeGreaterThan(0)
  await page.goto('/shopping')
  await page.waitForLoadState('networkidle')
  await expect(page.getByTestId('shopping-sides').filter({ hasText: s.sideName })).toHaveCount(0)

  // Kept for the household: the ficha opens with «Sin acompañamiento»; back with it, back in the list.
  await page.goto(`/recipes/${s.dishId}`)
  const again = page.getByTestId('recipe-sides')
  await expect(again.getByRole('button', { name: 'Sin acompañamiento' })).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 })
  await again.getByRole('button', { name: 'Con acompañamiento' }).click()
  await expect(again.getByRole('button', { name: 'Con acompañamiento' })).toHaveAttribute('aria-pressed', 'true', { timeout: 10_000 })
  await expect.poll(async () => (await listItems(page, headers)).some((i) => i.sides?.includes(s.sideName))).toBe(true)
})

test('no side, no block', async ({ page }) => {
  const list: Array<{ id: string; name: string }> = await (await page.request.get(`${API_URL}/recipes`)).json()
  await page.goto(`/recipes/${list[0].id}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(list[0].name, { timeout: 15_000 })
  await expect(page.getByTestId('recipe-sides')).toHaveCount(0)
})
