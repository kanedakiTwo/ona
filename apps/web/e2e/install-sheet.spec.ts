/**
 * «Añade Mimoia a tu inicio» (specs/pwa.md). Reenfoque (2026-12-11): never
 * on the day a new household first reaches its menu (it came right after
 * the «Primeros pasos» guide); from the day after. Its line says what it
 * does: «Abre Mimoia con un toque desde tu pantalla de inicio.» (no «Cocina
 * sin pestañas»). An iPhone browser, so the sheet can show (no native
 * prompt in Chromium); mobile, 390×844.
 */
import { test, expect } from '@playwright/test'
import { completeOnboarding, registerFreshUser } from './_helpers'

test.use({
  viewport: { width: 390, height: 844 },
  userAgent:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
})

test('not on the first day of the menu; the day after, with its plain line', async ({ page }) => {
  test.setTimeout(90_000)
  await registerFreshUser(page)
  await completeOnboarding(page)
  const sheet = page.getByRole('dialog').filter({ hasText: 'Añade Mimoia a tu inicio' })

  // First day: several visits to the menu, and the sheet doesn't come.
  await expect(page.getByTestId('menu-week-range')).toBeVisible({ timeout: 20_000 })
  await page.reload()
  await expect(page.getByTestId('menu-week-range')).toBeVisible({ timeout: 20_000 })
  expect(Number(await page.evaluate(() => localStorage.getItem('ona-pwa-menu-visits')))).toBeGreaterThanOrEqual(2)
  await page.waitForTimeout(4_500) // the sheet checks every 2 s
  await expect(sheet).toHaveCount(0)

  // The day after the first menu on this phone: it comes.
  await page.evaluate(() => {
    const d = new Date()
    d.setDate(d.getDate() - 1)
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    localStorage.setItem('ona-pwa-first-menu-day', iso)
  })
  await page.reload()
  await expect(sheet).toBeVisible({ timeout: 15_000 })
  await expect(sheet).toContainText('Abre Mimoia con un toque desde tu pantalla de inicio.')
  await expect(sheet).not.toContainText('Cocina sin pestañas')
})
