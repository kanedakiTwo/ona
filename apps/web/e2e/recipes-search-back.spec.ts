/**
 * Back from a recipe to `/recipes` keeps the search and the filters
 * (PRO-1504, Miguel 2026-12-17, with his mother on an iPad 9): they live in
 * the address (`?q=pollo&comida=dinner`, lib/catalogQuery.ts), written in place,
 * so the browser's «atrás», the recipe's «Volver» and a reload bring them
 * back with the same results. Fails on the old page, whose state was only in
 * React: back on `/recipes` with an empty search and every chip off.
 */
import { test, expect, type Page } from '@playwright/test'
import { registerFreshUser, completeOnboarding } from './_helpers'

const apiUrl = process.env.API_URL ?? 'http://localhost:8765'
const LUNCH = 'Pollo guisado de la yaya'
const DINNER = 'Pollo a la plancha de la yaya'

/**
 * Two «pollo» recipes of the household, one for lunch and one for dinner: the
 * e2e seed has none (its catalogue is 16 recipes), and the «Cena» chip then
 * leaves exactly one.
 */
async function createPolloRecipes(page: Page) {
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const found = await (await page.request.get(`${apiUrl}/ingredients?search=pollo&perPage=50`)).json()
  const pollo = (found as Array<{ id: string; name: string }>).find((i) => i.name === 'pollo')
  expect(pollo, 'seed has "pollo"').toBeTruthy()
  for (const [name, meal] of [[LUNCH, 'lunch'], [DINNER, 'dinner']]) {
    const created = await page.request.post(`${apiUrl}/recipes`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        name,
        servings: 2,
        meals: [meal],
        seasons: ['winter'],
        equipment: ['sartén'],
        ingredients: [{ ingredientId: pollo!.id, quantity: 400, unit: 'g' }],
        steps: [{ index: 0, text: 'Cocina el pollo a fuego medio.' }],
        force: true,
      },
    })
    expect(created.status(), `create ${name}`).toBe(201)
  }
}

async function expectFiltered(page: Page) {
  await expect(page).toHaveURL(/\/recipes\?.*q=pollo/, { timeout: 15_000 })
  await expect(page.getByPlaceholder('Busca una receta')).toHaveValue('pollo', { timeout: 15_000 })
  const row = page.getByRole('group', { name: 'Filtros rápidos' })
  await expect(row.getByRole('button', { name: 'Cena', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText(/^\d+ recetas?$/)).toHaveText('1 receta', { timeout: 15_000 })
  await expect(page.getByTestId('recipe-card')).toHaveCount(1)
  await expect(page.getByTestId('recipe-card')).toContainText(DINNER)
}

for (const { name, viewport, back } of [
  { name: 'iPad', viewport: { width: 810, height: 1080 }, back: 'browser' as const },
  { name: 'phone', viewport: { width: 390, height: 844 }, back: 'button' as const },
]) {
  test.describe(name, () => {
    test.use({ viewport })

    test(`search + filter → recipe → back (${back}) and reload keep them`, async ({ page }) => {
      test.setTimeout(90_000)
      await registerFreshUser(page)
      if (page.url().includes('/onboarding')) await completeOnboarding(page)
      await createPolloRecipes(page)

      await page.goto('/recipes')
      await expect(page.getByTestId('recipe-card').first()).toBeVisible({ timeout: 15_000 })
      await page.getByPlaceholder('Busca una receta').fill('pollo')
      await expect(page.getByText(/^\d+ recetas?$/)).toHaveText('2 recetas', { timeout: 15_000 })
      await page.getByRole('group', { name: 'Filtros rápidos' }).getByRole('button', { name: 'Cena', exact: true }).click()
      await expect(page).toHaveURL(/q=pollo.*comida=dinner/)
      await expect(page.getByText(/^\d+ recetas?$/)).toHaveText('1 receta', { timeout: 15_000 })
      const firstCard = page.getByTestId('recipe-card').first()
      await expect(firstCard).toContainText(DINNER)

      // Typing and tapping don't fill the history: one «atrás» is the page before.
      await firstCard.click()
      await expect(page).toHaveURL(/\/recipes\/[^/?]+/, { timeout: 45_000 })
      if (back === 'browser') await page.goBack()
      else await page.getByRole('link', { name: 'Volver' }).first().click()
      await expectFiltered(page)

      await page.reload()
      await expectFiltered(page)
    })
  })
}
