/**
 * PRO-1571 (hogares de prueba 2026-12-29): Carmen hizo «Hacer mi versión» de
 * la tortilla del miércoles, le quitó la sal y guardó, y el menú seguía con la
 * original. Ahora, al guardar tu versión de una receta que está en el menú, la
 * web pregunta «¿La pongo en tu menú del miércoles?»; «Sí, ponla» pasa el menú
 * a la copia (como cuando Mimo copia una receta) y lo dice. Mobile (390×844).
 */

import { test, expect, type Page } from '@playwright/test'
import { completeOnboarding, registerFreshUser } from './_helpers'

const API_URL = process.env.API_URL ?? 'http://localhost:8765'

test.use({ viewport: { width: 390, height: 844 } })

interface Slot { dishes: Array<{ kind: string; recipeId?: string }> }
interface Menu { id: string; days: Array<Record<string, Slot | undefined>> }

async function session(page: Page) {
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const user = JSON.parse((await page.evaluate(() => localStorage.getItem('ona_user')))!)
  const weekStart = await page.evaluate(() => {
    const d = new Date()
    d.setDate(d.getDate() + (d.getDay() === 0 ? -6 : 1 - d.getDay()))
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  })
  return { auth: { Authorization: `Bearer ${token}` }, userId: user.id as string, weekStart }
}

test('saving your version of Wednesday’s recipe asks and puts it on the menu', async ({ page }) => {
  test.setTimeout(120_000)
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)
  const s = await session(page)

  const getMenu = async (): Promise<Menu | null> => {
    const r = await page.request.get(`${API_URL}/menu/${s.userId}/${s.weekStart}`, { headers: s.auth })
    return r.ok() ? r.json() : null
  }
  let menu = await getMenu()
  if (!menu) {
    const gen = await page.request.post(`${API_URL}/menu/generate`, { headers: s.auth, data: { userId: s.userId, weekStart: s.weekStart } })
    expect(gen.ok(), await gen.text()).toBe(true)
    menu = (await gen.json()) as Menu
  }

  // A catalogue recipe that isn't on this week's menu yet → Wednesday dinner.
  const list: Array<{ id: string; name: string }> = await (await page.request.get(`${API_URL}/recipes?perPage=20`)).json()
  const original = list.find((r) => !JSON.stringify(menu).includes(r.id))!
  expect(original, 'a catalogue recipe off the menu').toBeTruthy()
  const put = menu.days[2]?.dinner
    ? await page.request.put(`${API_URL}/menu/${menu.id}/day/2/meal/dinner`, { headers: s.auth, data: { recipeId: original.id } })
    : await page.request.post(`${API_URL}/menu/${menu.id}/day/2/meal/dinner`, { headers: s.auth, data: { recipeId: original.id } })
  expect(put.ok(), await put.text()).toBe(true)

  // «Hacer mi versión» (Notas) opens the copy.
  await page.goto(`/recipes/${original.id}#notas`)
  await page.getByRole('button', { name: 'Hacer mi versión' }).click({ timeout: 20_000 })
  await expect(page).toHaveURL(/\/recipes\/[0-9a-f-]{36}/, { timeout: 20_000 })
  await expect(page).not.toHaveURL(new RegExp(original.id))
  const copyId = new URL(page.url()).pathname.split('/')[2]

  // Edit it and save.
  await page.goto(`/recipes/${copyId}/edit`)
  const save = page.getByRole('button', { name: 'Guardar cambios' })
  await expect(save).toBeEnabled({ timeout: 20_000 })
  await save.click()
  // A step naming something unlisted asks first (PRO-1116): save as it is.
  const asIs = page.getByRole('button', { name: 'Guardar así' }).first()
  const question = page.getByTestId('copy-menu-question')
  await expect(asIs.or(question).first()).toBeVisible({ timeout: 20_000 })
  if (await asIs.isVisible()) await asIs.click()

  await expect(question).toBeVisible({ timeout: 20_000 })
  await expect(question).toContainText(/¿La pongo en tu menú del miércoles/)
  await question.getByRole('button', { name: 'Sí, ponla' }).click()
  await expect(page.getByTestId('copy-menu-done')).toContainText(/Tu versión ya está en tu menú del miércoles.*en lugar de la original\./, { timeout: 15_000 })

  // The menu now opens your version, not the original.
  menu = (await getMenu())!
  const wed = menu.days[2]?.dinner?.dishes.find((d) => d.kind === 'recipe')
  expect(wed?.recipeId).toBe(copyId)
  expect(JSON.stringify(menu)).not.toContain(original.id)

  // Back to the recipe; saving again doesn't ask (the menu already has it).
  await question.getByRole('button', { name: 'Volver a la receta' }).click()
  await expect(page).toHaveURL(new RegExp(`/recipes/${copyId}$`), { timeout: 15_000 })
  await page.goto(`/recipes/${copyId}/edit`)
  await expect(save).toBeEnabled({ timeout: 20_000 })
  await save.click()
  await expect(asIs.or(page.getByTestId('recipe-hero-edit')).first()).toBeVisible({ timeout: 20_000 })
  if (await asIs.isVisible()) await asIs.click()
  await expect(page).toHaveURL(new RegExp(`/recipes/${copyId}$`), { timeout: 20_000 })
  await expect(page.getByTestId('copy-menu-question')).toHaveCount(0)
})
