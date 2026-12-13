/**
 * Mimo's column on a computer: drag its left edge to change its width; the
 * page makes room and the width is remembered (specs/advisor.md, 2026-12-11).
 */
import { test, expect } from '@playwright/test'
import { completeOnboarding, registerFreshUser } from './_helpers'

test('drag the edge of Mimo wider; it stays after a reload', async ({ page }) => {
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)

  await page.goto('/recipes')
  await page.getByTestId('mimo-button').click()
  const panel = page.getByTestId('mimo-panel')
  await expect(panel).toBeVisible()
  expect(Math.round((await panel.boundingBox())!.width)).toBe(400)

  const handle = (await page.getByTestId('mimo-resizer').boundingBox())!
  const y = handle.y + handle.height / 2
  await page.mouse.move(handle.x + handle.width / 2, y)
  await page.mouse.down()
  await page.mouse.move(handle.x - 200, y, { steps: 8 })
  await page.mouse.up()
  const wide = (await panel.boundingBox())!.width
  expect(wide).toBeGreaterThan(560)
  expect(wide).toBeLessThan(640)
  // The page made room: its right padding is the panel's width.
  const pad = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('main')!).paddingRight))
  expect(Math.abs(pad - wide)).toBeLessThan(2)

  await page.reload()
  await page.getByTestId('mimo-button').click()
  await expect(panel).toBeVisible()
  expect(Math.abs((await panel.boundingBox())!.width - wide)).toBeLessThan(2)
})
