/**
 * PRO-1114 · «Receta rápida»: on a phone (390×844) a recipe of 5 ingredients
 * and 4 steps is created with 4 taps — Nombre, Ingredientes, Pasos and
 * «Guardar receta» — plus what is typed. Servings, times, meals and seasons
 * are filled in by themselves (folded in «Más opciones (opcional)») and the
 * ficha says so: «Lista. He puesto…», with «Cambiar» → the editor with
 * «Más opciones» open. The editor no longer asks for a season: none is every
 * season.
 */
import { test, expect, type Locator, type Page } from '@playwright/test'
import { registerFreshUser, completeOnboarding } from './_helpers'

const API_URL = process.env.API_URL ?? 'http://localhost:8765'

// Every one in the seed's library, and named in a step: nothing for the lint to stop.
const INGREDIENTS = ['200 g de lentejas', '1 cebolla', '1 zanahoria', '1 pimiento rojo', '2 dientes de ajo']
const STEPS = [
  '1. Pica la cebolla, la zanahoria, el pimiento rojo y el ajo.',
  '2. Sofríe la cebolla, el ajo y el pimiento rojo 10 minutos.',
  '3. Añade la zanahoria y las lentejas.',
  '4. Cuece a fuego lento 40 minutos.',
]

async function signIn(page: Page) {
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)
}

test.describe('móvil', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('5 ingredientes y 4 pasos con 4 toques; la ficha enseña tiempo, comidas y temporadas', async ({ page }, testInfo) => {
    test.setTimeout(120_000)
    await signIn(page)
    const token = await page.evaluate(() => localStorage.getItem('ona_token'))

    let taps = 0
    const tap = async (target: Locator) => {
      taps++
      await target.click()
    }

    await page.goto('/recipes/new')
    await expect(page.locator('#recipe-name')).toBeVisible({ timeout: 20_000 })
    // What is folded says what it will be: 2 raciones, comida y cena, todo el año, foto con IA.
    await expect(page.getByTestId('more-options-summary')).toHaveText(
      '2 raciones · tiempo de los pasos · comida y cena · todo el año · foto con IA',
    )
    await expect(page.getByRole('button', { name: /más opciones/i })).toHaveAttribute('aria-expanded', 'false')

    await tap(page.locator('#recipe-name'))
    await page.keyboard.insertText('Lentejas con verduras rápidas')
    await tap(page.locator('#recipe-ingredients'))
    await page.keyboard.insertText(INGREDIENTS.join('\n'))
    await tap(page.locator('#recipe-steps'))
    await page.keyboard.insertText(STEPS.join('\n'))

    const lines = page.getByTestId('ingredient-line')
    await expect(lines).toHaveCount(5)
    await expect(page.locator('[data-testid="ingredient-line"][data-status="match"]')).toHaveCount(5, { timeout: 15_000 })
    await expect(page.getByTestId('step-line')).toHaveCount(4)
    await page.screenshot({ path: testInfo.outputPath('receta-rapida-390x844.png'), fullPage: true })

    const save = page.getByRole('button', { name: /^guardar receta$/i })
    await expect(save).toBeEnabled()
    await Promise.all([page.waitForURL(/\/recipes\/[0-9a-f-]{36}\?creada=1$/, { timeout: 30_000 }), tap(save)])
    expect(taps).toBe(4)

    // The ficha: what Mimo filled in, and the way to change it.
    const strip = page.getByTestId('recipe-created-strip')
    await expect(strip).toHaveText(/Lista\. He puesto 2 raciones, unos \d+ min, comida y cena y todo el año\./, { timeout: 15_000 })
    await page.screenshot({ path: testInfo.outputPath('receta-rapida-ficha-390x844.png') })

    const id = page.url().match(/recipes\/([0-9a-f-]{36})/)![1]
    const saved = await (await page.request.get(`${API_URL}/recipes/${id}`, { headers: { Authorization: `Bearer ${token}` } })).json()
    expect(saved.ingredients).toHaveLength(5)
    expect(saved.steps).toHaveLength(4)
    expect(saved.totalTime).toBeGreaterThan(0)
    expect([...saved.meals].sort()).toEqual(['dinner', 'lunch'])
    expect([...saved.seasons].sort()).toEqual(['autumn', 'spring', 'summer', 'winter'])

    // «Cambiar» opens the editor with «Más opciones» open.
    await Promise.all([page.waitForURL(new RegExp(`/recipes/${id}/edit\\?mas=1$`)), strip.getByRole('link', { name: 'Cambiar' }).click()])
    await expect(page.getByRole('button', { name: /más opciones/i })).toHaveAttribute('aria-expanded', 'true', { timeout: 15_000 })
    await expect(page.locator('#recipe-servings')).toBeVisible()
  })
})

test('escritorio (1440×900): la misma pantalla, con «Más opciones» abierto', async ({ page }, testInfo) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await signIn(page)
  await page.goto('/recipes/new')
  await expect(page.locator('#recipe-name')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole('button', { name: 'Escríbela' })).toHaveAttribute('aria-pressed', 'true')
  await page.screenshot({ path: testInfo.outputPath('receta-rapida-1440x900.png') })

  const more = page.getByRole('button', { name: /más opciones/i })
  await more.click()
  await expect(more).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator('#recipe-servings')).toHaveValue('2')
  await expect(page.getByTestId('new-recipe-photo')).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('receta-rapida-mas-opciones-1440x900.png'), fullPage: true })

  // «Importa»: the photo and link cards, together.
  await page.getByRole('button', { name: 'Importa' }).click()
  await expect(page.getByPlaceholder('https://...')).toBeVisible()
  await expect(page.locator('input[type="file"]:not([data-testid="new-recipe-photo-input"])')).toBeAttached()
  await expect(page.locator('#recipe-name')).toBeHidden()
})

test('el editor guarda una receta sin temporada', async ({ page }) => {
  test.setTimeout(90_000)
  await signIn(page)
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const auth = { Authorization: `Bearer ${token}` }

  await page.goto('/recipes/new')
  await page.locator('#recipe-name').fill('E2E receta sin temporada')
  await page.locator('#recipe-ingredients').fill('10 g de ajo')
  await expect(page.getByTestId('ingredient-line').first()).toHaveAttribute('data-status', 'match', { timeout: 10_000 })
  await page.locator('#recipe-steps').fill('Pelar y picar el ajo')
  await Promise.all([
    page.waitForURL(/\/recipes\/[0-9a-f-]{36}\?creada=1/, { timeout: 20_000 }),
    page.getByRole('button', { name: /^guardar receta$/i }).click(),
  ])
  const id = page.url().match(/recipes\/([0-9a-f-]{36})/)![1]

  // A full load of the editor, with «Más opciones» open; every season off
  // (each comes «perfecto»: one tap leaves it empty).
  await page.goto(`/recipes/${id}/edit?mas=1`)
  const save = page.getByRole('button', { name: /^guardar cambios$/i })
  await expect(save).toBeEnabled({ timeout: 15_000 })
  for (const season of ['Primavera', 'Verano', 'Otoño', 'Invierno']) {
    const chip = page.getByRole('button', { name: new RegExp(`^${season}`) })
    await chip.click()
    await expect(chip).toHaveAttribute('aria-pressed', 'false')
  }
  await expect(page.getByTestId('save-hint')).toHaveCount(0)
  await expect(save).toBeEnabled()
  await Promise.all([page.waitForURL(new RegExp(`/recipes/${id}$`), { timeout: 20_000 }), save.click()])

  const saved = await (await page.request.get(`${API_URL}/recipes/${id}`, { headers: auth })).json()
  expect(saved.seasons).toEqual([])
})
