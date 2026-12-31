/**
 * The section swipe follows the bottom tab bar (PRO-403): Menú → Compra with
 * a finger. «Cocinar» was the second tab from PRO-1107 and left the bar (and
 * the swipe) on 2026-12-11: it is reached from the menu now.
 */
import { test, expect, type Page } from '@playwright/test'
import { completeOnboarding, registerFreshUser, touchSwipe } from './_helpers'

/** Right-to-left finger swipe across the page's h1, past the 30 % threshold. */
async function swipeLeftOnHeading(page: Page): Promise<void> {
  const h1 = page.getByRole('heading', { level: 1 }).first()
  await expect(h1).toBeVisible({ timeout: 15_000 })
  const box = (await h1.boundingBox())!
  const y = box.y + box.height / 2
  const w = page.viewportSize()!.width
  await touchSwipe(page, { x: w - 30, y }, { x: 30, y }, 24)
}

test('a finger swipe goes Menú → Compra, as the bar', async ({ page }) => {
  test.setTimeout(90_000)
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)

  await page.goto('/menu')
  await swipeLeftOnHeading(page)
  await expect(page).toHaveURL(/\/shopping/, { timeout: 10_000 })
})
