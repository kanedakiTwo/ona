/**
 * PRO-1145 · Tocar un hueco vacío de la vista semana abre el buscador de recetas.
 *
 * Hecho cuando (a 390×844, vista semana): tocar un hueco vacío abre
 * directamente el buscador («Elegir otra receta») de ese día y esa comida, y
 * la receta elegida se queda en ese hueco; también en una comida que el día
 * no tiene y en un día sin ninguna comida (antes, «— sin platos —» sin más).
 * El «···» de la fila sigue abriendo «Sin plato todavía».
 *
 * Es la semana que viene: todos sus días son futuros a cualquier hora.
 */
import { test, expect, type Page } from '@playwright/test'
import { completeOnboarding, registerFreshUser } from './_helpers'
import { madridMondayIn } from './_clock'

const API = process.env.API_URL ?? 'http://localhost:8765'
const MONDAY = 0
const THURSDAY = 3
const MEALS = ['breakfast', 'lunch', 'snack', 'dinner'] as const

/** Next week empty, with Thursday left without any meal. */
async function emptyWeek(page: Page) {
  await registerFreshUser(page)
  await completeOnboarding(page)
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const userId = await page.evaluate(() => JSON.parse(localStorage.getItem('ona_user') ?? '{}').id as string)
  const headers = { Authorization: `Bearer ${token}` }
  const weekStart = madridMondayIn(1)
  const gen = await page.request.post(`${API}/menu/generate`, { headers, data: { userId, weekStart, empty: true, force: true } })
  expect(gen.ok(), `generate: ${gen.status()}`).toBeTruthy()
  const menu = await (await page.request.get(`${API}/menu/${userId}/${weekStart}`, { headers })).json()
  expect(menu.days?.[MONDAY]?.lunch, 'el lunes tiene comida').toBeTruthy()
  expect(menu.days?.[THURSDAY]?.dinner, 'el jueves tiene cena').toBeTruthy()
  for (const meal of MEALS) {
    if (!menu.days[THURSDAY][meal]) continue
    const del = await page.request.delete(`${API}/menu/${menu.id}/day/${THURSDAY}/meal/${meal}`, { headers })
    expect(del.ok(), `quitar ${meal} del jueves: ${del.status()}`).toBeTruthy()
  }
  const recipeAt = async (day: number, meal: string) => {
    const days = (await (await page.request.get(`${API}/menu/${userId}/${weekStart}`, { headers })).json()).days
    return (days?.[day]?.[meal]?.dishes?.[0]?.recipeId as string | undefined) ?? null
  }
  return { recipeAt }
}

/** Picks the picker's first recipe; returns its id from the request the page sends. */
async function pickFirst(page: Page, day: number, meal: string): Promise<string> {
  const picker = page.getByTestId('recipe-picker')
  const first = picker.getByTestId('picker-results').getByRole('button').first()
  await expect(first).toBeVisible({ timeout: 20_000 })
  const saved = page.waitForResponse(
    (r) => r.url().includes(`/day/${day}/meal/${meal}`) && ['PUT', 'POST'].includes(r.request().method()),
  )
  await first.click()
  const res = await saved
  expect(res.ok(), `elegir receta: ${res.status()}`).toBeTruthy()
  const recipeId = JSON.parse(res.request().postData() ?? '{}').recipeId as string
  expect(recipeId, 'la petición lleva la receta elegida').toBeTruthy()
  await expect(picker).toHaveCount(0)
  return recipeId
}

test.describe('móvil · vista semana', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('tocar un hueco vacío abre el buscador y la receta elegida se queda en ese hueco', async ({ page }) => {
    test.setTimeout(180_000)
    const { recipeAt } = await emptyWeek(page)
    await page.goto('/menu')
    await page.getByRole('main').getByRole('button', { name: 'Semana siguiente' }).first().click()
    await expect(page.getByRole('button', { name: /próxima semana · volver a hoy/i })).toBeVisible({ timeout: 20_000 })
    await page.getByRole('button', { name: 'Opciones de la semana' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Vista semana', exact: true }).click()

    // ── Un hueco vacío: el buscador directamente, sin la hoja de antes.
    const mondayLunch = page.locator(`[data-week-row="${MONDAY}-lunch"]`)
    await mondayLunch.getByRole('button', { name: 'Comida del lunes: elegir receta', exact: true }).click()
    const picker = page.getByTestId('recipe-picker')
    await expect(picker).toBeVisible()
    await expect(picker.getByRole('heading', { level: 2 })).toHaveText(/^Comida del lunes/)
    await expect(page.getByRole('heading', { name: 'Sin plato todavía' })).toHaveCount(0)
    const lunchId = await pickFirst(page, MONDAY, 'lunch')
    await expect.poll(() => recipeAt(MONDAY, 'lunch'), { timeout: 10_000 }).toBe(lunchId)
    await expect(mondayLunch).not.toContainText('+ Añadir')
    await expect(mondayLunch.getByRole('button', { name: 'Más opciones de comida del lunes', exact: true })).toBeVisible()

    // ── Un día sin ninguna comida: sus comidas, como huecos que se pueden tocar.
    const thursday = page.locator(`[data-day="${THURSDAY}"]`)
    await expect(thursday).not.toContainText('sin platos')
    const thursdayDinner = page.locator(`[data-week-row="${THURSDAY}-dinner"]`)
    await thursdayDinner.getByRole('button', { name: 'Cena del jueves: elegir receta', exact: true }).click()
    await expect(picker.getByRole('heading', { level: 2 })).toHaveText(/^Cena del jueves/)
    const dinnerId = await pickFirst(page, THURSDAY, 'dinner')
    await expect.poll(() => recipeAt(THURSDAY, 'dinner'), { timeout: 10_000 }).toBe(dinnerId)
    await expect(thursdayDinner).not.toContainText('+ Añadir')

    // ── El «···» de un hueco vacío sigue abriendo «Sin plato todavía».
    await page
      .locator(`[data-week-row="${MONDAY}-dinner"]`)
      .getByRole('button', { name: 'Más opciones de cena del lunes', exact: true })
      .click()
    const sheet = page.getByRole('dialog')
    await expect(sheet.getByRole('heading', { name: 'Sin plato todavía' })).toBeVisible()
    await expect(sheet.getByRole('button', { name: 'Esta noche no cenamos en casa', exact: true })).toBeVisible()
  })
})
