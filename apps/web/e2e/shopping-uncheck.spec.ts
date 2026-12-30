/**
 * PRO-1428 (Familia Ruiz, 2026-12-10): a line unticked on the list came back
 * ticked on the next read («Ya comprado» again), also after its amount had
 * been changed. Tick, change the amount, untick, reload: «por comprar».
 * Prefers a line that joins several catalogue ingredients (the two olive
 * oils, PRO-177): that is the one that gathered an old tick.
 */
import { test, expect, type Page } from '@playwright/test'
import { registerFreshUser, completeOnboarding, generateWeekWithListRows } from './_helpers'
import { pinClock } from './_clock'

test.use({ timezoneId: 'Europe/Madrid' })

test.beforeEach(async ({ page }) => {
  test.setTimeout(90_000)
  await pinClock(page)
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)
  await generateWeekWithListRows(page)
})

/** A line whose name appears once, a joined one if there is any. */
async function pickLine(page: Page, joined: Set<string>) {
  const buttons = page.getByRole('button', { name: /^Cambiar / })
  await expect(buttons.first()).toBeVisible({ timeout: 15_000 })
  const labels = (await buttons.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''))).map((l) => l.replace(/^Cambiar /, ''))
  const unique = labels.filter((l) => labels.filter((x) => x === l).length === 1)
  const name = unique.find((l) => joined.has(l.toLowerCase())) ?? unique[0]
  expect(name, 'a line with a unique name').toBeTruthy()
  return name!
}

const line = (page: Page, name: string) =>
  page.getByTestId('shopping-line').filter({ has: page.getByRole('button', { name: `Cambiar ${name}`, exact: true }) })

test('unticking a line stays «por comprar» after a reload, also with its amount changed', async ({ page }) => {
  const listRead = page.waitForResponse((r) => r.url().includes('/shopping-list?') && r.ok())
  await page.goto('/shopping')
  const body = await (await listRead).json()
  const joined = new Set(
    ((body.items ?? []) as Array<{ name: string; mergedIngredientIds?: string[] }>)
      .filter((i) => (i.mergedIngredientIds ?? []).length > 0)
      .map((i) => i.name.toLowerCase()),
  )
  const name = await pickLine(page, joined)
  const check = () => line(page, name).getByRole('button', { name: 'Marcar como comprado' })

  // Ticked: still ticked after a reload.
  await check().click()
  await expect(check()).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await expect(check()).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 })

  // Its amount changed (what Mimo does when asked), then unticked.
  await page.getByRole('button', { name: `Cambiar ${name}`, exact: true }).click()
  const saved = page.waitForResponse((r) => r.url().endsWith('/edit') && r.request().method() === 'PUT' && r.ok())
  const input = page.getByRole('dialog').getByLabel(`Cantidad de ${name}`, { exact: true })
  await input.fill('777')
  await input.press('Enter')
  await saved
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(line(page, name).getByTestId('shopping-qty')).toContainText('777')

  await expect(check()).toHaveAttribute('aria-pressed', 'true')
  const unticked = page.waitForResponse((r) => r.url().endsWith('/check') && r.request().method() === 'PUT' && r.ok())
  await check().click()
  await unticked
  await expect(check()).toHaveAttribute('aria-pressed', 'false')

  // Reloaded twice (each read rebuilds the list): «por comprar» both times.
  await page.reload()
  await expect(check()).toHaveAttribute('aria-pressed', 'false', { timeout: 15_000 })
  await expect(line(page, name).getByTestId('shopping-qty')).toContainText('777')
  await page.reload()
  await expect(check()).toHaveAttribute('aria-pressed', 'false', { timeout: 15_000 })
})
