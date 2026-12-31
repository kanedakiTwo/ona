/**
 * PRO-1347 · El domingo de lote, con la semana tipo de Dani y Sara (el fin de
 * semana, comida fuera y cena fuera): their Sunday said «Según tu semana:
 * comida fuera y cena fuera · El domingo no hay comida» under «Día de lote».
 * Now a day that cooks a batch shows the batch alone; the Saturday before
 * (no batch) keeps its line. The generated week: batchWeekDaniSara.smoke.ts.
 */
import { test, expect, type Page } from '@playwright/test'
import { completeOnboarding, menuWithRecipesOn, registerFreshUser } from './_helpers'
import { madridMondayIn, pinClock } from './_clock'

const API = process.env.API_URL ?? 'http://localhost:8765'

async function session(page: Page) {
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const userId = await page.evaluate(() => JSON.parse(localStorage.getItem('ona_user') ?? '{}').id as string)
  return { headers: { Authorization: `Bearer ${token}` }, userId }
}

test.use({ viewport: { width: 390, height: 844 } })

test('a Sunday batch on a weekend «fuera»: «Día de lote» without «Según tu semana» nor «no hay»', async ({ page }) => {
  test.setTimeout(150_000)
  // Today is this week's Sunday; the batch feeds next week.
  const { weekStart: thisWeek } = await pinClock(page, 6)
  await registerFreshUser(page)
  await completeOnboarding(page)
  const { headers, userId } = await session(page)
  for (const day of [5, 6]) for (const meal of ['lunch', 'dinner']) {
    const put = await page.request.put(`${API}/households/me/week-type/${day}/${meal}`, { headers, data: { off: true } })
    expect(put.ok(), `semana tipo ${day} ${meal}: ${put.status()}`).toBeTruthy()
  }
  const nextWeek = madridMondayIn(1)
  const sunday = new Date(`${nextWeek}T12:00:00Z`)
  sunday.setUTCDate(sunday.getUTCDate() - 1)
  const sundayIso = sunday.toISOString().slice(0, 10)
  for (const weekStart of [thisWeek, nextWeek]) {
    const gen = await page.request.post(`${API}/menu/generate`, { headers, data: { userId, weekStart, force: true } })
    expect(gen.ok(), `generate ${weekStart}: ${gen.status()}`).toBeTruthy()
  }
  // This week has dishes on weekdays (so the weekend's meals count as «no hay»).
  await menuWithRecipesOn(page, headers, userId, thisWeek, [[0, 'lunch'], [1, 'lunch'], [2, 'lunch']])
  const menu = await menuWithRecipesOn(page, headers, userId, nextWeek, [[0, 'lunch']])
  const position = menu.days[0].lunch.dishes.findIndex((d: { kind: string }) => d.kind === 'recipe')
  const name = menu.days[0].lunch.dishes[position].recipeName as string
  const batch = await page.request.patch(`${API}/menu/${menu.id}/day/0/meal/lunch/dish/${position}`, { headers, data: { batchDate: sundayIso } })
  expect(batch.ok(), `batch: ${batch.status()}`).toBeTruthy()

  // Saturday: no batch, its line stays.
  await page.goto('/menu')
  const strip = page.getByRole('navigation', { name: 'Días de la semana' })
  await expect(strip).toBeVisible({ timeout: 20_000 })
  await strip.getByRole('button').nth(5).click()
  await expect(page.getByTestId('week-type-day-line')).toHaveText('Según tu semana: comida fuera y cena fuera', { timeout: 20_000 })

  // Sunday (today): the batch, alone.
  await strip.getByRole('button').nth(6).click()
  const day = page.getByTestId('batch-day')
  await expect(day).toBeVisible({ timeout: 20_000 })
  await expect(day.locator(`[data-batch-dish="${name}"]`)).toContainText(/×\d+/)
  await expect(page.getByTestId('week-type-day-line')).toHaveCount(0)
  await expect(page.getByText(/el domingo no hay (comida|cena)/i)).toHaveCount(0)
})
