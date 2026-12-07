/**
 * PRO-1350 — «Opinión» no tapa el nombre del plato (specs/feedback.md). On the
 * phone the pill kept landing on something of each page: a dish's name,
 * «Añadir comida», «Empezar a cocinar», «Semana tipo», a recipe's season
 * (hogares de prueba, 2026-11-26 → 12-04). Now, below 768 px, it steps aside
 * while the page scrolls and whenever text, a control's icon or a field is
 * under it. At 390×844, all down the menu and a recipe, the pill is either
 * hidden or over nothing to read; at the end of the page (its reserved room)
 * it shows.
 */
import { test, expect, type Page } from '@playwright/test'
import { completeOnboarding, menuWithRecipesOn, registerFreshUser } from './_helpers'
import { madridMondayIn } from './_clock'

const API = process.env.API_URL ?? 'http://localhost:8765'

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

/** What the visible pill covers right now: texts and fields under it ([] when hidden). */
async function coveredByPill(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const pill = document.querySelector('[data-testid="feedback-button"]') as HTMLElement | null
    if (!pill || getComputedStyle(pill).visibility === 'hidden') return []
    const p = pill.getBoundingClientRect()
    const hit = (r: DOMRect) => r.width > 0 && r.left < p.right && p.left < r.right && r.top < p.bottom && p.top < r.bottom
    const out: string[] = []
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent?.trim()
      const parent = n.parentElement
      if (!text || !parent || pill.contains(parent)) continue
      if (parent.closest('nav') || getComputedStyle(parent).visibility === 'hidden') continue
      const range = document.createRange()
      range.selectNodeContents(n)
      // Only text really on screen there (not clipped by a scroller or under a bar).
      const onScreen = [...range.getClientRects()].some((r) => {
        if (!hit(r)) return false
        const x = (Math.max(r.left, p.left) + Math.min(r.right, p.right)) / 2
        const y = (Math.max(r.top, p.top) + Math.min(r.bottom, p.bottom)) / 2
        return document.elementsFromPoint(x, y).includes(parent)
      })
      if (onScreen) out.push(`«${text.slice(0, 40)}»`)
    }
    for (const el of document.querySelectorAll('main input, main select, main textarea')) {
      if (hit(el.getBoundingClientRect())) out.push(el.tagName)
    }
    return out
  })
}

/** Down the whole page, one screen at a time: the pill never covers anything. */
async function expectNothingCoveredWhileScrolling(page: Page, label: string) {
  const height = await page.evaluate(() => document.documentElement.scrollHeight)
  for (let y = 0; y <= height; y += 300) {
    await page.evaluate((y) => window.scrollTo(0, y), y)
    await page.waitForTimeout(450)
    expect(await coveredByPill(page), `${label}, scrolled to ${y}px`).toEqual([])
  }
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await page.waitForTimeout(450)
  await expect(page.getByTestId('feedback-button'), `${label}: shows in the room at the end`).toBeVisible()
  expect(await coveredByPill(page), `${label}, at the end`).toEqual([])
}

async function session(page: Page) {
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const userId = await page.evaluate(() => JSON.parse(localStorage.getItem('ona_user') ?? '{}').id as string)
  return { headers: { Authorization: `Bearer ${token}` }, userId }
}

test('«Opinión» no tapa nada del menú ni de la receta a 390×844', async ({ page }) => {
  test.setTimeout(180_000)
  await registerFreshUser(page)
  await completeOnboarding(page)
  const { headers, userId } = await session(page)
  const weekStart = madridMondayIn(0)
  const gen = await page.request.post(`${API}/menu/generate`, { headers, data: { userId, weekStart, force: true } })
  expect(gen.ok(), `generate: ${gen.status()}`).toBeTruthy()
  const today = (new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Madrid' })).getDay() + 6) % 7
  const menu = await menuWithRecipesOn(page, headers, userId, weekStart, [[today, 'lunch'], [today, 'dinner']])
  const dish = ['lunch', 'dinner']
    .map((meal) => menu.days[today][meal]?.dishes?.find((d: { kind: string }) => d.kind === 'recipe'))
    .find(Boolean) as { recipeId: string } | undefined
  expect(dish).toBeTruthy()

  await page.goto('/menu')
  await expect(page.getByRole('button', { name: /^este día no cocino$/i })).toBeVisible({ timeout: 20_000 })
  await page.waitForTimeout(450)
  expect(await coveredByPill(page), '/menu at the top').toEqual([])
  await page.screenshot({ path: test.info().outputPath('opinion-menu-390.png') })
  await expectNothingCoveredWhileScrolling(page, '/menu')
  await page.screenshot({ path: test.info().outputPath('opinion-menu-final-390.png') })

  await page.goto(`/recipes/${dish!.recipeId}`)
  await expect(page.getByText(/Empezar a cocinar/).first()).toBeVisible({ timeout: 20_000 })
  await page.waitForTimeout(450)
  expect(await coveredByPill(page), 'recipe at the top').toEqual([])
  await page.screenshot({ path: test.info().outputPath('opinion-receta-390.png') })
  await expectNothingCoveredWhileScrolling(page, 'recipe')
})
