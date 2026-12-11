/**
 * Reenfoque (2026-12-11): a dish's card on /menu says the cook's own time
 * first. A baked salmon of 5 minutes of work and 45 in all read «45 min»,
 * and a household that chose «Lo mínimo» thought it didn't fit. Now:
 *   - total more than 5 minutes over the work → «5 min tuyos · 45 en total»;
 *   - otherwise one time → «12 min».
 * The rule itself is `dishTimeLabel.test.ts` / `menuDayView.test.ts`. At
 * 390×844 (iPhone 14).
 */
import { test, expect, type Page } from '@playwright/test'
import { completeOnboarding, registerFreshUser } from './_helpers'
import { pinClock, pinnedDay } from './_clock'

test.use({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Madrid' })

const API = process.env.API_URL ?? 'http://localhost:8765'

async function ingredientId(page: Page, name: string): Promise<string | null> {
  const found = await (await page.request.get(`${API}/ingredients?search=${encodeURIComponent(name)}&perPage=20`)).json()
  return (found as Array<{ id: string; name: string }>).find((i) => i.name === name)?.id ?? null
}

async function createRecipe(page: Page, headers: Record<string, string>, ingredient: string, data: Record<string, unknown>) {
  const created = await page.request.post(`${API}/recipes`, {
    headers,
    data: {
      servings: 2,
      meals: ['lunch', 'dinner'],
      seasons: ['winter'],
      ingredients: [{ ingredientId: ingredient, quantity: 150, unit: 'g' }],
      steps: [{ index: 0, text: 'Corta la cebolla, prepáralo y a la mesa.', ingredientRefs: [] }],
      force: true,
      ...data,
    },
  })
  expect(created.status(), await created.text()).toBe(201)
  return (await created.json()).id as string
}

test('the menu card: «5 min tuyos · 45 en total» for an oven dish, one time for a quick one', async ({ page }) => {
  test.setTimeout(120_000)
  await pinClock(page)
  await registerFreshUser(page)
  await completeOnboarding(page)
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const userId = await page.evaluate(() => JSON.parse(localStorage.getItem('ona_user') ?? '{}').id as string)
  const headers = { Authorization: `Bearer ${token}` }
  const { weekStart, dayIdx } = pinnedDay()

  const cebolla = await ingredientId(page, 'cebolla')
  expect(cebolla, 'Catalog has no exact "cebolla" — seed missing or renamed.').toBeTruthy()
  // 5 minutes of work, 40 in the oven on its own.
  const salmon = await createRecipe(page, headers, cebolla!, { name: 'E2E salmón al horno', prepTime: 5, cookTime: 40, activeTime: 5 })
  // 12 minutes and done.
  const tortilla = await createRecipe(page, headers, cebolla!, { name: 'E2E tortilla rápida', prepTime: 12, activeTime: 12 })

  const gen = await page.request.post(`${API}/menu/generate`, { headers, data: { userId, weekStart, force: true } })
  expect(gen.ok(), `generate: ${gen.status()}`).toBeTruthy()
  const menu = await (await page.request.get(`${API}/menu/${userId}/${weekStart}`, { headers })).json()
  for (const [meal, recipeId] of [['lunch', salmon], ['dinner', tortilla]] as const) {
    if (menu.days[dayIdx]?.[meal]) await page.request.delete(`${API}/menu/${menu.id}/day/${dayIdx}/meal/${meal}`, { headers })
    const r = await page.request.post(`${API}/menu/${menu.id}/day/${dayIdx}/meal/${meal}`, { headers, data: { recipeId } })
    expect(r.ok(), `${meal}: ${r.status()}`).toBeTruthy()
  }

  await page.goto('/menu')
  const hero = page.getByTestId('menu-hero')
  await expect(hero).toContainText('E2E salmón al horno', { timeout: 20_000 })
  await expect(hero.getByText(/^Comida · 5 min tuyos · 45 en total/)).toBeVisible()
  await expect(hero).not.toContainText('Comida · 45 min')

  // The dinner is a row below the hero: one time, no «tuyos».
  await expect(page.getByText('E2E tortilla rápida')).toBeVisible()
  await expect(page.getByText(/^Cena · 12 min$/)).toBeVisible()
  await expect(page.getByText(/^Cena · .*tuyos/)).toHaveCount(0)

  // Nothing spills sideways on a phone.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await hero.scrollIntoViewIfNeeded()
  await page.screenshot({ path: test.info().outputPath('menu-dish-work-time.png') })
})
