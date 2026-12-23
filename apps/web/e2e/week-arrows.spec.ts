/**
 * Week arrows (Miguel, 2026-10-10): on /menu and /shopping the week changes
 * with ‹ › in the header, on mobile and desktop, without opening "···".
 * Plus the /shopping progress regression of the same day: a row bought and
 * then marked "en casa" counts once (it showed "72/56 · 129 % listo").
 */
import { test, expect } from '@playwright/test'
import { registerFreshUser, completeOnboarding, generateWeekWithListRows } from './_helpers'
import { pinClock } from './_clock'

// Pinned to one weekday of the current week (Friday by default,
// `E2E_WEEKDAY`): on a real Saturday the list from «today» was empty because
// the generator leaves the weekend without dishes (PRO-186). The API's clock
// is the real one: `generateWeekWithListRows` puts dishes on two days so its
// «meals already past today» cut never empties the list (Friday evenings).
test.use({ timezoneId: 'Europe/Madrid' })

test.beforeEach(async ({ page }) => {
  test.setTimeout(60_000)
  await pinClock(page)
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)
  await generateWeekWithListRows(page)
})

test('/menu: ‹ › change the week from the header', async ({ page }) => {
  await page.goto('/menu')
  const range = page.getByTestId('menu-week-range').first()
  await expect(range).toBeVisible({ timeout: 15_000 })
  // textContent, not innerText: the eyebrow is uppercased with CSS.
  const thisWeek = (await range.textContent()) ?? ''

  await page.getByRole('button', { name: 'Semana siguiente' }).first().click()
  await expect(range).not.toHaveText(thisWeek)
  await expect(page.getByRole('button', { name: /volver a hoy/i })).toBeVisible()

  await page.getByRole('button', { name: 'Semana anterior' }).first().click()
  await expect(range).toHaveText(thisWeek)
})

test('/shopping: ‹ › move the dates a week; progress counts each row once', async ({ page }) => {
  await page.goto('/shopping')
  const range = page.getByTestId('shopping-range')
  await expect(range).toBeVisible({ timeout: 15_000 })
  const thisWeek = (await range.textContent()) ?? ''
  // The first list is in (its rows enabled) before the arrows: a › tapped
  // while it still loads made the API rebuild the next range's list after
  // this one, and the rows kept a list id with other items (404 on «Marcar»).
  await expect(page.getByRole('button', { name: 'Marcar como comprado' }).first()).toBeEnabled({ timeout: 15_000 })

  // The range starts today: nothing before it.
  await expect(page.getByRole('button', { name: 'Semana anterior' })).toBeDisabled()
  await page.getByRole('button', { name: 'Semana siguiente' }).click()
  await expect(range).not.toHaveText(thisWeek)
  await page.getByRole('button', { name: 'Semana anterior' }).click()
  await expect(range).toHaveText(thisWeek)

  // Bought, then "en casa": still one row done, not two. Back on a range
  // already seen, the rows wait (disabled) for the rebuilt list before writing.
  // Nothing ticked yet: no progress card (it shows once a product is ticked).
  const done = page.getByTestId('shopping-done')
  await expect(done).toHaveCount(0)
  await page.getByRole('button', { name: 'Marcar como comprado' }).first().click()
  await expect(done).toHaveText('1')
  const stocked = page.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith('/stock'))
  // «En casa» is in the line's sheet (tap the name).
  await page.getByTestId('shopping-line').first().getByRole('button', { name: /^Cambiar / }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Ya lo tengo en casa' }).click()
  // `menu:<ingredientId>:<unit>`: "en casa" is kept per product (item_state).
  const ingredientId = decodeURIComponent((await stocked).url()).split('/item/')[1]?.split(':')[1]
  await expect(done).toHaveText('1')

  // What was marked survives a look at another week (item_state, 2026-10-10:
  // the next week has other products and the "en casa" used to be lost).
  const atHome = page.getByTestId('shopping-athome')
  await expect(atHome).toHaveText('1')
  const nextList = page.waitForResponse((r) => r.url().includes('/shopping-list?') && r.ok())
  await page.getByRole('button', { name: 'Semana siguiente' }).click()
  await expect(range).not.toHaveText(thisWeek)
  await nextList
  const rebuilt = page.waitForResponse((r) => r.url().includes('/shopping-list?') && r.ok())
  await page.getByRole('button', { name: 'Semana anterior' }).click()
  await expect(range).toHaveText(thisWeek)
  // A product the menu asks for in two units (aceite in g and ml) is two rows,
  // both "en casa" once the list is rebuilt: one per row of that product.
  const body = await (await rebuilt).json()
  const rows = ((body.items ?? []) as Array<{ ingredientId?: string }>).filter((i) => i.ingredientId === ingredientId).length
  await expect(atHome).toHaveText(String(Math.max(rows, 1)), { timeout: 10_000 })
})
