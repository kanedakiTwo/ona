/**
 * Back from a recipe to `/recipes` keeps the search and the filters
 * (PRO-1504, Miguel 2026-12-17, with his mother on an iPad 9): they live in
 * the address (`?q=pollo&comida=…`, lib/catalogQuery.ts), written in place,
 * so the browser's «atrás», the recipe's «Volver» and a reload bring them
 * back with the same results. Fails on the old page, whose state was only in
 * React: back on `/recipes` with an empty search and every chip off.
 */
import { test, expect, type Page } from '@playwright/test'
import { registerFreshUser, completeOnboarding } from './_helpers'

const apiUrl = process.env.API_URL ?? 'http://localhost:8765'
const MEAL_CHIP: Record<string, string> = { breakfast: 'Desayuno', lunch: 'Comida', dinner: 'Cena', snack: 'Merienda' }

type Card = { id: string; name: string; meals: string[] | null }

/** A meal chip that leaves at least one «pollo» recipe in the seeded catalogue. */
async function mealWithPollo(page: Page): Promise<string> {
  const res = await page.request.get(`${apiUrl}/recipes?search=pollo&perPage=100`)
  expect(res.ok(), `search: ${res.status()}`).toBeTruthy()
  const found = (await res.json()) as Card[]
  // CI seeds the catalogue (ci.yml, «Seed catalog»): no pollo means broken, not skip.
  const meal = ['lunch', 'dinner', 'breakfast', 'snack'].find((m) => found.some((r) => (r.meals ?? []).includes(m)))
  expect(meal, 'seeded catalogue has no «pollo» recipe with a meal').toBeTruthy()
  return MEAL_CHIP[meal!]
}

async function expectFiltered(page: Page, chip: string, count: string, firstCard: string) {
  await expect(page).toHaveURL(/\/recipes\?.*q=pollo/, { timeout: 15_000 })
  await expect(page.getByPlaceholder('Busca una receta')).toHaveValue('pollo', { timeout: 15_000 })
  const row = page.getByRole('group', { name: 'Filtros rápidos' })
  await expect(row.getByRole('button', { name: chip, exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText(/^\d+ recetas?$/)).toHaveText(count, { timeout: 15_000 })
  await expect(page.getByTestId('recipe-card').first()).toHaveText(firstCard)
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
      const chip = await mealWithPollo(page)

      await page.goto('/recipes')
      await expect(page.getByTestId('recipe-card').first()).toBeVisible({ timeout: 15_000 })
      await page.getByPlaceholder('Busca una receta').fill('pollo')
      await page.getByRole('group', { name: 'Filtros rápidos' }).getByRole('button', { name: chip, exact: true }).click()
      await expect(page).toHaveURL(/q=pollo/)
      const counter = page.getByText(/^\d+ recetas?$/)
      await expect(counter).toBeVisible({ timeout: 15_000 })
      const firstCard = page.getByTestId('recipe-card').first()
      await expect(firstCard).toContainText(/pollo/i, { timeout: 15_000 })
      const count = (await counter.textContent())!
      const firstName = (await firstCard.textContent())!

      // Typing and tapping don't fill the history: one «atrás» is the page before.
      await firstCard.click()
      await expect(page).toHaveURL(/\/recipes\/[^/?]+/, { timeout: 15_000 })
      if (back === 'browser') await page.goBack()
      else await page.getByRole('link', { name: 'Volver' }).first().click()
      await expectFiltered(page, chip, count, firstName)

      await page.reload()
      await expectFiltered(page, chip, count, firstName)
    })
  })
}
