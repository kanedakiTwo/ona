/**
 * A line of /shopping, with just enough: the tick, the name with its amount
 * and the × «Quitar» (with «Deshacer»), nothing else. Tapping the name opens
 * the line's sheet with the rest — − / + on the amount, the unit as a
 * selector (a menu line goes from grams to units and back: cebolla), the
 * price, «Ya lo tengo en casa», «Habitual»… (PRO-292). The «Añadir a la
 * lista» field stays on top. Everything survives a reload, and what was
 * marked bought survives the unit switch. 390×844.
 */
import { test, expect, type Page } from '@playwright/test'
import { registerFreshUser, completeOnboarding } from './_helpers'
import { listSafeDay, pinClock, pinnedDay } from './_clock'

test.use({ timezoneId: 'Europe/Madrid', viewport: { width: 390, height: 844 } })

const apiUrl = process.env.API_URL ?? 'http://localhost:8765'
const ONION = 'Cebolla'

/** This week's menu, with a dish that has onion in grams (Albóndigas en salsa española, 200 g) on a day of the list. */
async function weekWithOnion(page: Page) {
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const user = JSON.parse((await page.evaluate(() => localStorage.getItem('ona_user'))) ?? '{}')
  const { weekStart, dayIdx } = pinnedDay()
  const headers = { Authorization: `Bearer ${token}` }
  const gen = await page.request.post(`${apiUrl}/menu/generate`, { headers, data: { userId: user.id, weekStart } })
  expect(gen.ok(), `menu/generate ${gen.status()}`).toBeTruthy()
  const menu = await (await page.request.get(`${apiUrl}/menu/${user.id}/${weekStart}`, { headers })).json()
  const found = await (await page.request.get(`${apiUrl}/recipes?search=${encodeURIComponent('Albóndigas en salsa')}`, { headers })).json()
  const list = Array.isArray(found) ? found : (found.recipes ?? found.items ?? found.data ?? [])
  const recipeId = list.find((r: { name: string }) => /alb[oó]ndigas/i.test(r.name))?.id
  expect(recipeId, 'the seed has «Albóndigas en salsa española»').toBeTruthy()
  // At dinner on a day of the list's range that the API never trims by the
  // hour: the day after the pinned one, unless that is the real «today».
  const day = listSafeDay(dayIdx)
  if (menu.days?.[day]?.dinner) await page.request.delete(`${apiUrl}/menu/${menu.id}/day/${day}/meal/dinner`, { headers })
  const add = await page.request.post(`${apiUrl}/menu/${menu.id}/day/${day}/meal/dinner`, { headers, data: { recipeId } })
  expect(add.ok(), `add dinner ${add.status()}`).toBeTruthy()
}

test.beforeEach(async ({ page }) => {
  test.setTimeout(120_000)
  await pinClock(page)
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)
  await weekWithOnion(page)
})

const line = (page: Page, name: string) =>
  page.getByTestId('shopping-line').filter({ has: page.getByRole('button', { name: `Cambiar ${name}`, exact: true }) })
/** The line's sheet: tapping its name opens it. */
const sheet = (page: Page) => page.getByRole('dialog')
async function openSheet(page: Page, name: string) {
  await page.getByRole('button', { name: `Cambiar ${name}`, exact: true }).click()
  await expect(sheet(page).getByTestId('line-sheet')).toBeVisible()
}
const amount = (page: Page, name: string) => sheet(page).getByLabel(`Cantidad de ${name}`, { exact: true })
const lineWrite = (page: Page) =>
  page.waitForResponse((r) => /\/shopping-list\/[^/]+\/item\/[^/]+(\/edit)?$/.test(new URL(r.url()).pathname) && r.request().method() !== 'GET' && r.ok())

async function openList(page: Page) {
  await page.goto('/shopping')
  await expect(line(page, ONION)).toBeVisible({ timeout: 20_000 })
}

test('a line has the tick, its name with the amount and the ×, nothing else; the name opens the rest', async ({ page }) => {
  await openList(page)
  const row = line(page, ONION)
  // Three controls on the line, and no more (no star, no «En casa», no − / +, no €).
  await expect(row.locator('button, input, select, a, [role="switch"]')).toHaveCount(3)
  const tick = row.getByRole('button', { name: 'Marcar como comprado' })
  await expect(tick).toBeVisible()
  await expect(row.getByRole('button', { name: `Cambiar ${ONION}`, exact: true })).toContainText(/\d+ g/)
  await expect(row.getByRole('button', { name: `Quitar ${ONION}`, exact: true })).toBeVisible()

  // The name opens the sheet with the rest.
  await openSheet(page, ONION)
  const s = sheet(page)
  // Which of the menu's dishes it is for (Miguel, 2027-01-02).
  await expect(s.getByTestId('line-sheet-recipes')).toContainText(/Para: .*Alb[oó]ndigas en salsa espa[nñ]ola/i)
  await expect(s.getByRole('button', { name: `Más ${ONION}`, exact: true })).toBeVisible()
  await expect(s.getByRole('button', { name: `Menos ${ONION}`, exact: true })).toBeVisible()
  await expect(amount(page, ONION)).toBeVisible()
  await expect(s.getByLabel(`Unidad de ${ONION}`, { exact: true })).toBeVisible()
  await expect(s.getByLabel(/^Precio total estimado de /)).toBeVisible()
  await expect(s.getByRole('switch', { name: 'Habitual' })).toBeVisible()
  await expect(s.getByRole('button', { name: 'No lo compro esta semana' })).toBeVisible()
  await expect(s.getByLabel('Cuánto queda en casa')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(sheet(page)).toHaveCount(0)

  // Ticking still works from the line.
  const ticked = page.waitForResponse((r) => r.url().endsWith('/check') && r.ok())
  await tick.click()
  await ticked
  await expect(tick).toHaveAttribute('aria-pressed', 'true')

  // «Ya lo tengo en casa», from the sheet: the line goes to «Ya en casa».
  await openSheet(page, ONION)
  const stocked = page.waitForResponse((r) => r.url().endsWith('/stock') && r.ok())
  await sheet(page).getByRole('button', { name: 'Ya lo tengo en casa' }).click()
  await stocked
  await expect(sheet(page)).toHaveCount(0)
  await expect(line(page, ONION)).toHaveCount(0)
  await page.getByRole('tab', { name: 'Ya en casa' }).click()
  await expect(page.getByTestId('shopping-line').filter({ hasText: ONION }).first()).toBeVisible()
})

test('− / + in the line\'s sheet change the amount, the line shows it, and it survives a reload', async ({ page }) => {
  await openList(page)
  await openSheet(page, ONION)
  const input = amount(page, ONION)
  const before = await input.inputValue()

  let saved = lineWrite(page)
  await sheet(page).getByRole('button', { name: `Más ${ONION}`, exact: true }).click()
  await saved
  const raised = await input.inputValue()
  expect(Number(raised.replace(',', '.'))).toBeGreaterThan(Number(before.replace(',', '.')))
  await expect(line(page, ONION).getByTestId('shopping-changed')).toBeVisible()
  await expect(line(page, ONION).getByTestId('shopping-qty')).toContainText(raised)

  await page.reload()
  await expect(line(page, ONION).getByTestId('shopping-qty')).toContainText(raised, { timeout: 20_000 })
  await openSheet(page, ONION)
  await expect(amount(page, ONION)).toHaveValue(raised)

  saved = lineWrite(page)
  await sheet(page).getByRole('button', { name: `Menos ${ONION}`, exact: true }).click()
  await saved
  await expect(amount(page, ONION)).toHaveValue(before)
  await page.reload()
  await expect(line(page, ONION).getByTestId('shopping-qty')).toContainText(before, { timeout: 20_000 })
  await expect(line(page, ONION).getByTestId('shopping-changed')).toHaveCount(0)
})

test('a menu line goes from grams to units and back, keeping it bought, also after a reload', async ({ page }) => {
  await openList(page)
  // Bought first: the switch must not lose it.
  const check = line(page, ONION).getByRole('button', { name: 'Marcar como comprado' })
  const ticked = page.waitForResponse((r) => r.url().endsWith('/check') && r.ok())
  await check.click()
  await ticked
  await expect(check).toHaveAttribute('aria-pressed', 'true')

  await openSheet(page, ONION)
  const unit = sheet(page).getByLabel(`Unidad de ${ONION}`, { exact: true })
  await expect(unit).toHaveValue('g')
  const grams = await amount(page, ONION).inputValue()

  // The sheet follows the line through the unit switch (the line gets a new id).
  let saved = lineWrite(page)
  await unit.selectOption('u')
  await saved
  await expect(unit).toHaveValue('u')
  expect(Number(await amount(page, ONION).inputValue())).toBeGreaterThanOrEqual(1)
  await expect(line(page, ONION).getByTestId('shopping-changed')).toContainText(`menú: ${grams} g`)

  await page.reload()
  await expect(line(page, ONION).getByRole('button', { name: 'Marcar como comprado' })).toHaveAttribute('aria-pressed', 'true', { timeout: 20_000 })
  await openSheet(page, ONION)
  await expect(sheet(page).getByLabel(`Unidad de ${ONION}`, { exact: true })).toHaveValue('u')

  saved = lineWrite(page)
  await sheet(page).getByLabel(`Unidad de ${ONION}`, { exact: true }).selectOption('g')
  await saved
  await page.reload()
  await expect(line(page, ONION).getByRole('button', { name: 'Marcar como comprado' })).toHaveAttribute('aria-pressed', 'true', { timeout: 20_000 })
  await openSheet(page, ONION)
  await expect(sheet(page).getByLabel(`Unidad de ${ONION}`, { exact: true })).toHaveValue('g')
  await expect(amount(page, ONION)).toHaveValue(grams)
})

test('«Quitar» takes a line off and «Deshacer» brings it back, also after a reload', async ({ page }) => {
  await openList(page)
  let saved = lineWrite(page)
  await page.getByRole('button', { name: `Quitar ${ONION}`, exact: true }).click()
  await saved
  await expect(line(page, ONION)).toHaveCount(0)
  const toast = page.getByTestId('shopping-undo')
  await expect(toast).toContainText(`Quitado: ${ONION}`)

  saved = lineWrite(page)
  await toast.getByRole('button', { name: 'Deshacer' }).click()
  await saved
  await expect(line(page, ONION)).toBeVisible()
  await page.reload()
  await expect(line(page, ONION)).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('shopping-skipped')).toHaveCount(0)
})

test('«Añadir a la lista» on top adds a product that stays after a reload, and it can be removed and undone too', async ({ page }) => {
  await openList(page)
  const field = page.getByLabel('Añadir a la lista', { exact: true })
  await expect(field).toBeVisible()
  await field.fill('Pan de pueblo')
  await field.press('Enter')
  await expect(line(page, 'Pan de pueblo')).toBeVisible()
  await expect(field).toHaveValue('')

  await page.reload()
  await expect(line(page, 'Pan de pueblo')).toBeVisible({ timeout: 20_000 })

  // A line typed by hand: + works on it too, from its sheet.
  await openSheet(page, 'Pan de pueblo')
  let saved = lineWrite(page)
  await sheet(page).getByRole('button', { name: 'Más Pan de pueblo', exact: true }).click()
  await saved
  await expect(amount(page, 'Pan de pueblo')).toHaveValue('2')
  await page.keyboard.press('Escape')
  await expect(line(page, 'Pan de pueblo').getByTestId('shopping-qty')).toContainText('2')

  saved = lineWrite(page)
  await page.getByRole('button', { name: 'Quitar Pan de pueblo', exact: true }).click()
  await saved
  await expect(line(page, 'Pan de pueblo')).toHaveCount(0)
  await page.getByTestId('shopping-undo').getByRole('button', { name: 'Deshacer' }).click()
  await expect(line(page, 'Pan de pueblo')).toBeVisible()
  await page.reload()
  await expect(line(page, 'Pan de pueblo').getByTestId('shopping-qty')).toContainText('2', { timeout: 20_000 })
})
