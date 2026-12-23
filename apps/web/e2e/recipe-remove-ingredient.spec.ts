/**
 * PRO-1402 — «Editar ingredientes» → quitar: the ingredient is not in the
 * recipe once the editor closes, nor after opening it again, nor in the
 * shopping list. Only the editor shows it, struck-through, with its undo.
 * Laura's case (pimiento rojo off the alubias) and an allergen (the cheese).
 * 2026-12-15: the screen says the changes are only the household's — while
 * editing («Los cambios son solo para tu casa…») and over the list
 * («Cambiado solo para vuestra casa · Deshacer todo», which asks first,
 * inside the page, and brings the original back).
 * Mobile (390×844).
 */

import { test, expect, type Page } from '@playwright/test'
import { completeOnboarding, registerFreshUser } from './_helpers'

const API_URL = process.env.API_URL ?? 'http://localhost:8765'

test.use({ viewport: { width: 390, height: 844 } })

async function catalogId(page: Page, name: string): Promise<string> {
  const found: Array<{ id: string; name: string }> = await (
    await page.request.get(`${API_URL}/ingredients?search=${encodeURIComponent(name)}&perPage=50`)
  ).json()
  const hit = found.find((i) => i.name === name)
  expect(hit, `seed has «${name}»`).toBeTruthy()
  return hit!.id
}

test('a removed ingredient is gone from the recipe and the shopping list', async ({ page }) => {
  test.setTimeout(120_000)
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const userId = JSON.parse((await page.evaluate(() => localStorage.getItem('ona_user')))!).id as string
  const auth = { Authorization: `Bearer ${token}` }

  const [cebolla, pimiento, queso] = await Promise.all([
    catalogId(page, 'cebolla'),
    catalogId(page, 'pimiento rojo'),
    catalogId(page, 'queso parmesano'),
  ])
  const created = await page.request.post(`${API_URL}/recipes`, {
    headers: auth,
    data: {
      name: 'Guiso de prueba de la huerta',
      servings: 2,
      meals: ['lunch'],
      seasons: ['winter'],
      equipment: ['cazuela'],
      ingredients: [
        { ingredientId: cebolla, quantity: 1, unit: 'u' },
        { ingredientId: pimiento, quantity: 0.5, unit: 'u' },
        { ingredientId: queso, quantity: 30, unit: 'g' },
      ],
      steps: [{ index: 0, text: 'Rehoga la cebolla con el pimiento rojo y espolvorea el queso parmesano.' }],
      force: true,
    },
  })
  expect(created.status(), await created.text()).toBe(201)
  const recipe = (await created.json()) as { id: string }

  await page.goto(`/recipes/${recipe.id}`)
  // The open tab (Ingredientes): the step also names them, in its hidden tab.
  const panel = page.getByRole('tabpanel')
  const toggle = page.getByRole('button', { name: 'Editar ingredientes' })
  await expect(toggle).toBeVisible({ timeout: 15_000 })
  await expect(panel.getByText(/pimiento rojo/i).first()).toBeVisible()
  // No changes yet: no line about them.
  await expect(page.getByTestId('ingredients-household-changes')).toHaveCount(0)
  await toggle.click()
  await expect(page.getByTestId('ingredients-edit-hint')).toHaveText('Los cambios son solo para tu casa: los verás aquí, al cocinar y en la lista')

  for (const name of ['pimiento rojo', 'queso parmesano']) {
    await Promise.all([
      page.waitForResponse((r) => r.url().endsWith(`/recipes/${recipe.id}/notes`) && r.request().method() === 'PUT' && r.ok()),
      page.getByRole('button', { name: `Quitar ${name}` }).click(),
    ])
  }
  await expect(page.getByRole('button', { name: 'Deshacer cambios en este ingrediente' })).toHaveCount(2)
  await page.getByRole('button', { name: 'Listo' }).click()

  // Out of the editor, the recipe goes without them, and says why…
  await expect(page.getByTestId('ingredients-edit-hint')).toHaveCount(0)
  await expect(page.getByTestId('ingredients-household-changes')).toContainText('Cambiado solo para vuestra casa')
  await expect(panel.getByText(/cebolla/i).first()).toBeVisible()
  await expect(panel.getByText(/pimiento rojo/i)).toHaveCount(0)
  await expect(panel.getByText(/parmesano/i)).toHaveCount(0)

  // …also when it is opened again.
  await page.reload()
  await expect(page.getByRole('button', { name: 'Editar ingredientes' })).toBeVisible({ timeout: 15_000 })
  await expect(panel.getByText(/cebolla/i).first()).toBeVisible()
  await expect(panel.getByText(/pimiento rojo/i)).toHaveCount(0)
  await expect(panel.getByText(/parmesano/i)).toHaveCount(0)

  // The editor still shows them as removed, with the undo.
  await page.getByRole('button', { name: 'Editar ingredientes' }).click()
  await expect(panel.getByText(/pimiento rojo/i).first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Deshacer cambios en este ingrediente' })).toHaveCount(2)

  // The shopping list: next week's Monday lunch is this recipe.
  const nextMonday = await page.evaluate(() => {
    const d = new Date()
    const diff = d.getDay() === 0 ? -6 : 1 - d.getDay()
    d.setDate(d.getDate() + diff + 7)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  })
  const nextSunday = await page.evaluate((monday) => {
    const d = new Date(`${monday}T12:00:00`)
    d.setDate(d.getDate() + 6)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }, nextMonday)
  const gen = await page.request.post(`${API_URL}/menu/generate`, {
    headers: auth,
    data: { userId, weekStart: nextMonday, empty: true, force: true },
  })
  expect(gen.ok(), await gen.text()).toBe(true)
  const menu = (await gen.json()) as { id: string; days: Array<Record<string, unknown>> }
  const placed = menu.days[0]?.lunch
    ? await page.request.put(`${API_URL}/menu/${menu.id}/day/0/meal/lunch`, { headers: auth, data: { recipeId: recipe.id } })
    : await page.request.post(`${API_URL}/menu/${menu.id}/day/0/meal/lunch`, { headers: auth, data: { recipeId: recipe.id } })
  expect(placed.ok(), await placed.text()).toBe(true)

  const list = await page.request.get(`${API_URL}/shopping-list?from=${nextMonday}&to=${nextSunday}`, { headers: auth })
  expect(list.ok(), await list.text()).toBe(true)
  const items = ((await list.json()) as { items: Array<{ ingredientId: string | null }> }).items
  const ids = items.map((i) => i.ingredientId)
  expect(ids).toContain(cebolla)
  expect(ids).not.toContain(pimiento)
  expect(ids).not.toContain(queso)

  // «Deshacer todo»: asks inside the page; «Cancelar» keeps them, «Sí, deshacer todo» brings the original back.
  await page.goto(`/recipes/${recipe.id}`)
  const changes = page.getByTestId('ingredients-household-changes')
  await expect(changes).toBeVisible({ timeout: 15_000 })
  await changes.getByRole('button', { name: 'Deshacer todo' }).click()
  await expect(changes).toContainText('¿Quitar todos los cambios y volver a la receta original?')
  await changes.getByRole('button', { name: 'Cancelar' }).click()
  await expect(panel.getByText(/pimiento rojo/i)).toHaveCount(0)
  await changes.getByRole('button', { name: 'Deshacer todo' }).click()
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith(`/recipes/${recipe.id}/notes`) && r.request().method() === 'PUT' && r.ok()),
    changes.getByRole('button', { name: 'Sí, deshacer todo' }).click(),
  ])
  await expect(changes).toHaveCount(0)
  await expect(panel.getByText(/pimiento rojo/i).first()).toBeVisible()
  await expect(panel.getByText(/parmesano/i).first()).toBeVisible()
  const notes = await (await page.request.get(`${API_URL}/recipes/${recipe.id}/notes`, { headers: auth })).json()
  expect(notes.ingredientOverrides).toEqual([])
})
