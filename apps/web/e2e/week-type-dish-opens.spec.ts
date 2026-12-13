/**
 * PRO-1367 — Tocar un plato de «Semana tipo» abre su receta (specs/menus.md).
 * Carmen and Antonio wrote «Lentejas guisadas» in their week type, the name
 * of their own recipe: the Monday lunch came as that name, in italics with
 * the «Semana tipo» chip, and tapping it did nothing. Now the week type puts
 * the household's recipe of that name, and tapping it opens it, in Vista día
 * and in Vista semana.
 */
import { test, expect, type Page } from '@playwright/test'
import { completeOnboarding, registerFreshUser } from './_helpers'
import { madridMondayIn } from './_clock'

const API = process.env.API_URL ?? 'http://localhost:8765'
const MONDAY = 0

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

async function session(page: Page) {
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const userId = await page.evaluate(() => JSON.parse(localStorage.getItem('ona_user') ?? '{}').id as string)
  return { headers: { Authorization: `Bearer ${token}` }, userId }
}

async function expectRecipe(page: Page, id: string, name: string) {
  await expect(page).toHaveURL(new RegExp(`/recipes/${id}(\\?|$)`), { timeout: 20_000 })
  await expect(page.getByRole('heading', { name: new RegExp(escape(name), 'i') }).first()).toBeVisible({ timeout: 20_000 })
  await expect(page.getByText(/Application error/)).toHaveCount(0)
}

test('un plato puesto por la semana tipo abre su receta en Vista día y en Vista semana', async ({ page }) => {
  test.setTimeout(180_000)
  await registerFreshUser(page)
  await completeOnboarding(page)
  const { headers, userId } = await session(page)

  // A recipe of their own…
  const [any] = await (await page.request.get(`${API}/recipes?perPage=1&fitsMe=1`, { headers })).json()
  const base = await (await page.request.get(`${API}/recipes/${any.id}`, { headers })).json()
  const { ingredientId, ingredientName } = base.ingredients.find((i: { ingredientId?: string }) => i.ingredientId)
  const name = `Lentejas guisadas ${Date.now()}`
  const created = await page.request.post(`${API}/recipes?force=1`, {
    headers,
    data: {
      name,
      servings: 2,
      meals: ['lunch'],
      seasons: ['spring', 'summer', 'autumn', 'winter'],
      equipment: ['sartén'],
      ingredients: [{ ingredientId, quantity: 100, unit: 'g' }],
      steps: [{ index: 0, text: `Guisa la ${ingredientName} a fuego lento.` }],
    },
  })
  expect(created.status(), await created.text()).toBe(201)
  const recipeId = (await created.json()).id as string

  // …written by its name in the week type, Monday lunch (as Carmen did).
  const saved = await page.request.put(`${API}/households/me/week-type/${MONDAY}/lunch`, {
    headers,
    data: { options: [{ kind: 'fixed', label: name, items: [] }] },
  })
  expect(saved.ok(), `semana tipo: ${saved.status()} ${await saved.text()}`).toBeTruthy()

  const weekStart = madridMondayIn(1)
  const gen = await page.request.post(`${API}/menu/generate`, { headers, data: { userId, weekStart, force: true } })
  expect(gen.ok(), `generate: ${gen.status()}`).toBeTruthy()
  const menu = await (await page.request.get(`${API}/menu/${userId}/${weekStart}`, { headers })).json()
  expect(menu.days[MONDAY].lunch.dishes[0]).toMatchObject({ kind: 'recipe', recipeId, fixedDish: true })

  // Vista día: the dish, with its «Semana tipo» chip, opens the recipe.
  await page.goto(`/menu?week=${weekStart}&day=${MONDAY}`)
  await expect(page.getByTestId('week-type-chip').first()).toHaveText(/Semana tipo/, { timeout: 20_000 })
  await page.getByRole('main').getByRole('link', { name: new RegExp(escape(name)) }).first().click()
  await expectRecipe(page, recipeId, name)

  // Vista semana: the Monday lunch row opens it too.
  await page.goto(`/menu?week=${weekStart}`)
  await page.getByRole('button', { name: 'Opciones de la semana' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Vista semana', exact: true }).click()
  const row = page.locator(`[data-week-row="${MONDAY}-lunch"]`)
  // The row cuts a long name («Lentejas guisadas…»): the recipe it opens says which.
  await expect(row).toContainText('Lentejas guisadas', { timeout: 20_000 })
  await row.getByText(/Lentejas guisadas/).first().click()
  await expectRecipe(page, recipeId, name)
})
