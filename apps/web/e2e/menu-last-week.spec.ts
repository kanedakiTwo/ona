/**
 * PRO-1143: «Menú» in the navigation goes back to the last week seen. Miguel
 * was preparing next week, went to Recetas, came back through «Menú» and saw
 * this week, as if his menu «had fixed itself». During the session «Menú»
 * opens the last week seen; on another day, or once it is past, this week.
 * Mobile (390×844, bottom bar) and desktop (1440×900, sidebar).
 */
import { test, expect, type Page } from '@playwright/test'
import { completeOnboarding, registerFreshUser } from './_helpers'
import { madridMondayIn, pinClock } from './_clock'

test.use({ timezoneId: 'Europe/Madrid' })

// The mobile bar is a <nav>, the desktop sidebar an <aside>; same label, only one visible.
const nav = (page: Page) => page.locator('[aria-label="Navegación principal"]')

async function goToRecipesAndBack(page: Page) {
  await nav(page).getByRole('link', { name: 'Recetas' }).click()
  await expect(page).toHaveURL(/\/recipes/, { timeout: 15_000 })
  await nav(page).getByRole('link', { name: 'Menú' }).click()
  await expect(page).toHaveURL(/\/menu/, { timeout: 15_000 })
}

for (const [name, viewport] of [
  ['mobile', { width: 390, height: 844 }],
  ['desktop', { width: 1440, height: 900 }],
] as const) {
  test.describe(name, () => {
    test.use(viewport.width > 1000 ? { viewport, isMobile: false, hasTouch: false } : { viewport })

    test.beforeEach(async ({ page }) => {
      test.setTimeout(90_000)
      await pinClock(page)
      // The Next dev badge sits bottom-left, over «Menú» of the mobile bar.
      await page.addInitScript(() => {
        document.addEventListener('DOMContentLoaded', () => {
          const style = document.createElement('style')
          style.textContent = 'nextjs-portal { display: none !important; }'
          document.head.appendChild(style)
        })
      })
      await registerFreshUser(page)
      if (page.url().includes('/onboarding')) await completeOnboarding(page)
    })

    test('«Menú» comes back to next week after Recetas', async ({ page }) => {
      await page.goto('/menu')
      const range = page.getByTestId('menu-week-range').first()
      await expect(range).toBeVisible({ timeout: 15_000 })
      const thisWeek = (await range.textContent()) ?? ''

      await page.getByRole('button', { name: 'Semana siguiente' }).first().click()
      await expect(range).not.toHaveText(thisWeek)
      const nextWeek = (await range.textContent()) ?? ''

      await goToRecipesAndBack(page)
      await expect(page).toHaveURL(new RegExp(`week=${madridMondayIn(1)}`))
      await expect(page.getByTestId('menu-week-range').first()).toHaveText(nextWeek, { timeout: 15_000 })
      await expect(page.getByRole('button', { name: /próxima semana · volver a hoy/i })).toBeVisible()

      // Seen on another day (yesterday): «Menú» opens this week.
      await nav(page).getByRole('link', { name: 'Recetas' }).click()
      await expect(page).toHaveURL(/\/recipes/, { timeout: 15_000 })
      await page.evaluate(() => {
        const raw = JSON.parse(sessionStorage.getItem('ona.lastMenuWeek') ?? '{}')
        sessionStorage.setItem('ona.lastMenuWeek', JSON.stringify({ ...raw, seenOn: '2000-01-01' }))
        window.dispatchEvent(new Event('ona.lastMenuWeek'))
      })
      await nav(page).getByRole('link', { name: 'Menú' }).click()
      await expect(page).toHaveURL(/\/menu/, { timeout: 15_000 })
      await expect(page).not.toHaveURL(/week=/)
      await expect(page.getByTestId('menu-week-range').first()).toHaveText(thisWeek, { timeout: 15_000 })
    })

    test('a last week already past: «Menú» opens this week', async ({ page }) => {
      await page.goto('/menu')
      const range = page.getByTestId('menu-week-range').first()
      await expect(range).toBeVisible({ timeout: 15_000 })
      const thisWeek = (await range.textContent()) ?? ''

      await page.getByRole('button', { name: 'Semana anterior' }).first().click()
      await expect(range).not.toHaveText(thisWeek)
      await expect(page).toHaveURL(new RegExp(`week=${madridMondayIn(-1)}`))

      await goToRecipesAndBack(page)
      await expect(page).not.toHaveURL(/week=/)
      await expect(page.getByTestId('menu-week-range').first()).toHaveText(thisWeek, { timeout: 15_000 })
    })
  })
}
