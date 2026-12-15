/**
 * Recipe detail "D · Luz y foto" (2026-10-08): on mobile the page is a hero
 * + tabs (Ingredientes · Pasos · Notas) with a sticky bottom
 * action bar that replaces the bottom tab bar. Fails on the old long-scroll
 * page (no tablist, no action bar, tab bar still shown, two inline cook CTAs).
 *
 * Reenfoque (2026-12-11), the first screen with less: no Nutrición tab (a
 * folded «Nutrición por ración» line at the end of Ingredientes), the
 * allergens in sight, no technique label on the steps («SOFREÍR») and one
 * time format, with «min».
 */

import { test, expect, type Page } from '@playwright/test'
import { completeOnboarding, registerFreshUser, touchSwipe } from './_helpers'

const apiUrl = process.env.API_URL ?? 'http://localhost:8765'

/**
 * Right-to-left finger swipe at height `y` (touch pointer events, what
 * SwipeNavigator's motion `onPan` answers to), long enough to clear its 30 %
 * threshold. On a swipeable section it moves to the next bottom-tab route.
 */
async function swipeLeft(page: Page, y: number): Promise<void> {
  const w = page.viewportSize()!.width
  await touchSwipe(page, { x: w - 30, y }, { x: 30, y }, 24)
}

/** First catalogue recipe that has steps (so the Pasos tab has content). */
async function recipeWithSteps(page: Page): Promise<{ id: string; steps: unknown[] }> {
  const list: Array<{ id: string }> = await (await page.request.get(`${apiUrl}/recipes?perPage=10`)).json()
  for (const r of list) {
    const full = await (await page.request.get(`${apiUrl}/recipes/${r.id}`)).json()
    if ((full.steps?.length ?? 0) > 0) return full
  }
  throw new Error('no catalogue recipe with steps')
}

test('recipe detail: tabs, sticky cook bar, no tab bar, min-servings under Notas', async ({ page }) => {
  test.setTimeout(60_000)
  await registerFreshUser(page)
  await completeOnboarding(page)

  // Sanity: the bottom tab bar exists on the catalogue…
  const tabBar = page.locator('nav').filter({ has: page.getByRole('link', { name: 'Compra' }) })
  await page.goto('/recipes')
  await expect(tabBar.first()).toBeVisible({ timeout: 10_000 })
  // …and there a horizontal swipe moves to the next section (proves the
  // gesture below is a real swipe, so "stays put" on the detail means something).
  // Start the swipe on plain text (the "N recetas" count), clear of the cards.
  const count = await page.getByText(/^\d+ recetas?$/).first().boundingBox()
  await swipeLeft(page, count!.y + count!.height / 2)
  // Recetas → Perfil: Mimo is no longer a tab (D-023).
  await expect(page).toHaveURL(/\/profile/, { timeout: 10_000 })

  const recipe = await recipeWithSteps(page)
  await page.goto(`/recipes/${recipe.id}`)

  // …and is gone on the detail, where the action bar takes its place.
  const tablist = page.getByRole('tablist', { name: /secciones de la receta/i })
  await expect(tablist).toBeVisible({ timeout: 15_000 })
  await expect(tabBar).toHaveCount(0)

  // The detail has its own tabs: swiping across it must not jump to another
  // app section (SwipeNavigator excludes /recipes/[id]).
  const title = await page.getByRole('heading', { level: 1 }).boundingBox()
  await swipeLeft(page, title!.y + title!.height / 2)
  await page.waitForTimeout(1_000) // the section swipe would have navigated by now (300 ms slide + push)
  await expect(page).toHaveURL(new RegExp(`/recipes/${recipe.id}$`))

  // Tabs: Ingredientes is selected by default; its panel shows the
  // servings stepper and the ingredient rows.
  await expect(tablist.getByRole('tab')).toHaveCount(3)
  await expect(tablist.getByRole('tab', { name: /nutrición/i })).toHaveCount(0)
  const ingTab = tablist.getByRole('tab', { name: /^ingredientes$/i })
  const stepsTab = tablist.getByRole('tab', { name: new RegExp(`^pasos · ${recipe.steps.length}$`, 'i') })
  const notesTab = tablist.getByRole('tab', { name: /^notas$/i })
  await expect(ingTab).toHaveAttribute('aria-selected', 'true')
  const ingPanel = page.getByRole('tabpanel', { name: /ingredientes/i })
  await expect(ingPanel.getByRole('group', { name: 'Raciones' })).toBeVisible()
  await expect(ingPanel.getByRole('listitem').first()).toBeVisible()

  // The sticky bar's "Empezar a cocinar" is on screen without scrolling,
  // and it is the only cook CTA (the old page had two inline ones).
  const bar = page.getByTestId('recipe-action-bar')
  const cook = bar.getByRole('link', { name: /^empezar a cocinar$/i })
  await expect(cook).toBeInViewport()
  await expect(page.getByRole('link', { name: /empezar a cocinar/i })).toHaveCount(1)

  // The stepper drives the cook link's servings.
  const servingsText = (await ingPanel.getByTestId('servings-value').textContent()) ?? ''
  const before = parseInt(servingsText, 10)
  await ingPanel.getByRole('button', { name: 'Aumentar raciones' }).click()
  await expect(ingPanel.getByTestId('servings-value')).toHaveText(`${before + 1} raciones`)
  await expect(cook).toHaveAttribute('href', new RegExp(`/recipes/${recipe.id}/cook\\?servings=${before + 1}$`))

  // Switching tabs swaps panels (click + keyboard arrows).
  await stepsTab.click()
  await expect(stepsTab).toHaveAttribute('aria-selected', 'true')
  await expect(ingPanel).toBeHidden()
  const stepsPanel = page.getByRole('tabpanel', { name: /pasos/i })
  await expect(stepsPanel.getByRole('listitem')).toHaveCount(recipe.steps.length)
  await stepsTab.press('ArrowLeft')
  await expect(ingTab).toHaveAttribute('aria-selected', 'true')
  await expect(ingTab).toBeFocused()
  await ingTab.press('ArrowRight')
  await expect(stepsTab).toHaveAttribute('aria-selected', 'true')

  // Still on screen after scrolling to the end of the longest tab, and the
  // last step clears it (the page reserves room for the bar).
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await expect(cook).toBeInViewport()
  const lastStep = await stepsPanel.getByRole('listitem').last().boundingBox()
  const barBox = await bar.boundingBox()
  expect(lastStep!.y + lastStep!.height).toBeLessThanOrEqual(barBox!.y)

  // Notas holds "Tus notas"; the minimum-servings question is behind «Más opciones».
  await notesTab.click()
  const notesPanel = page.getByRole('tabpanel', { name: /notas/i })
  await expect(notesPanel.getByText('Tus notas')).toBeVisible()
  await expect(notesPanel.getByText('¿La haces siempre en cantidad para guardar?')).toHaveCount(0)
  await notesPanel.getByRole('button', { name: 'Más opciones', exact: true }).click()
  await expect(notesPanel.getByText('¿La haces siempre en cantidad para guardar?')).toBeVisible()
  await expect(notesPanel.getByRole('button', { name: /marcar como cocinada/i })).toBeVisible()
  // The tab is kept in the URL so a reload reopens it.
  await expect(page).toHaveURL(/#notas$/)
})

test('the first screen, cleaner: nutrition folded, allergens in sight, no technique label, times in «min»', async ({ page }) => {
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await registerFreshUser(page)
  await completeOnboarding(page)

  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const auth = { Authorization: `Bearer ${token}` }
  const found: Array<{ id: string; name: string }> = await (await page.request.get(`${apiUrl}/ingredients?search=lubina&perPage=20`)).json()
  const lubina = found.find((i) => i.name === 'lubina')
  expect(lubina, 'seed has «lubina» (fish allergen)').toBeTruthy()
  const created = await page.request.post(`${apiUrl}/recipes?force=1`, {
    headers: auth,
    data: {
      name: 'Lubina de prueba de la ficha',
      servings: 2,
      meals: ['dinner'],
      seasons: ['winter'],
      prepTime: 10,
      cookTime: 20,
      activeTime: 15,
      ingredients: [{ ingredientId: lubina!.id, quantity: 300, unit: 'g' }],
      steps: [
        { index: 0, text: 'Pon la lubina en la sartén con un hilo de aceite.', technique: 'sofreír', durationMin: 5 },
        { index: 1, text: 'Dale la vuelta y sírvela.' },
      ],
    },
  })
  expect(created.status(), await created.text()).toBe(201)
  const recipe = await created.json()

  await page.goto(`/recipes/${recipe.id}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Lubina de prueba de la ficha', { timeout: 15_000 })
  // No «Lo cocinamos en casa» chips under the title (they are folded at the end, catalogue recipes only).
  await expect(page.getByText('Lo cocinamos en casa')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'A menudo' })).toHaveCount(0)

  const tablist = page.getByRole('tablist', { name: /secciones de la receta/i })
  await expect(tablist.getByRole('tab', { name: /nutrición/i })).toHaveCount(0)
  const ingPanel = page.getByRole('tabpanel', { name: /ingredientes/i })
  // Allergens: in sight, as always.
  await expect(ingPanel.getByText('Alérgenos')).toBeVisible()
  await expect(ingPanel.getByText('Pescado', { exact: true })).toBeVisible()
  // Nutrition: a folded line, closed; opened, the figures.
  const nutrition = ingPanel.getByTestId('recipe-nutrition')
  await expect(nutrition).toBeAttached()
  await expect(nutrition.getByText('kcal', { exact: true })).toBeHidden()
  await nutrition.getByText('Nutrición por ración').click()
  await expect(nutrition.getByText('kcal', { exact: true })).toBeVisible()

  // Steps: one time format with «min», no technique label.
  await tablist.getByRole('tab', { name: /^pasos/i }).click()
  const stepsPanel = page.getByRole('tabpanel', { name: /pasos/i })
  await expect(stepsPanel.getByText('Preparación 15 min · Cocción 20 min')).toBeVisible()
  await expect(page.getByText(/Prep \d+'|Activo \d+'|Cocción \d+'/)).toHaveCount(0)
  await expect(stepsPanel.getByText(/^sofre[ií]r$/i)).toHaveCount(0)
  await expect(stepsPanel.getByText('5 min', { exact: true })).toBeVisible()
})
