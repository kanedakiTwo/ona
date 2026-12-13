/**
 * Mimo, the companion (D-023, specs/advisor.md): a floating button on every
 * page opens the same assistant; it knows which page you are on, keeps the
 * conversation while you move around, and /advisor now just opens it.
 * The assistant reply is mocked: this is about the companion, not the LLM.
 */

import { test, expect, type Page } from '@playwright/test'
import { registerFreshUser, completeOnboarding, generateWeekWithListRows } from './_helpers'
import { pinClock } from './_clock'

const API = process.env.API_URL ?? 'http://localhost:8765'

test.beforeEach(async ({ page }) => {
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)
})

test('ask Mimo from the menu, keep the conversation on another page, page context sent', async ({ page }) => {
  test.setTimeout(60_000)
  const bodies: any[] = []
  await page.route('**/assistant/*/chat', async (route) => {
    bodies.push(route.request().postDataJSON())
    await route.fulfill({ json: { message: 'Hoy toca lentejas con verduras.', uiHint: 'text' } })
  })

  await page.goto('/menu')
  // No «Asesor» tab any more: Mimo is the floating button.
  await expect(page.getByRole('navigation', { name: 'Navegación principal' }).getByText('Asesor', { exact: true })).toHaveCount(0)
  await page.getByTestId('mimo-button').click()
  const panel = page.getByTestId('mimo-panel')
  await expect(panel).toBeVisible()

  await page.getByTestId('mimo-input').fill('¿Qué toca hoy?')
  await page.getByRole('button', { name: 'Enviar' }).click()
  await expect(panel.getByText('Hoy toca lentejas con verduras.')).toBeVisible()
  expect(bodies[0]).toMatchObject({ message: '¿Qué toca hoy?', mode: 'text', context: { path: '/menu' } })

  // Mimo's own face (PRO-137) in the header and beside Mimo's bubble — not
  // beside the user's; the floating button keeps the logo.
  const headerAvatar = panel.locator('header').getByTestId('mimo-avatar')
  await expect(headerAvatar).toHaveAttribute('src', '/brand/mimo-avatar-64.svg')
  await expect.poll(() => headerAvatar.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
  await expect(panel.getByTestId('mimo-messages').getByTestId('mimo-avatar')).toHaveCount(1)

  // Close, go elsewhere, reopen: the conversation is still there.
  await page.getByRole('button', { name: 'Cerrar' }).click()
  await expect(panel).toHaveCount(0)
  await expect(page.getByTestId('mimo-button').getByTestId('mimoia-symbol')).toBeVisible()
  await expect(page.getByTestId('mimo-button').getByTestId('mimo-avatar')).toHaveCount(0)
  await page.goto('/recipes')
  await page.getByTestId('mimo-button').click()
  await expect(page.getByTestId('mimo-panel').getByText('Hoy toca lentejas con verduras.')).toBeVisible()

  // The next turn carries the new page and the history.
  await page.getByTestId('mimo-input').fill('¿Y mañana?')
  await page.getByRole('button', { name: 'Enviar' }).click()
  await expect.poll(() => bodies.length).toBe(2)
  expect(bodies[1].context).toEqual({ path: '/recipes' })
  expect(bodies[1].history.map((m: any) => m.content)).toEqual(['¿Qué toca hoy?', 'Hoy toca lentejas con verduras.'])
})

test('/advisor opens Mimo on the menu', async ({ page }) => {
  await page.goto('/advisor')
  await expect(page).toHaveURL(/\/menu$/, { timeout: 10_000 })
  await expect(page.getByTestId('mimo-panel')).toBeVisible()
  await expect(page.getByTestId('ai-disclosure')).toBeVisible()
})

/**
 * Reenfoque (2026-12-11): the empty panel suggests what a household that
 * cooks because it has to asks, and a failed turn reads plain Spanish (the
 * raw «Internal server error» goes to the console only).
 */
test('the empty panel suggests «¿Qué cenamos hoy?»…, and a server error reads plain Spanish', async ({ page }) => {
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route('**/assistant/*/chat', (route) =>
    route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Internal server error"}' }),
  )
  const consoleErrors: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text())
  })

  await page.goto('/profile')
  await page.getByTestId('mimo-button').click()
  const panel = page.getByTestId('mimo-panel')
  await expect(panel).toBeVisible()
  for (const s of ['¿Qué cenamos hoy?', 'Hoy no llego: algo rápido', 'Hazme la lista de la compra']) {
    await expect(panel.getByRole('button', { name: s, exact: true })).toBeVisible()
  }
  await expect(panel.getByText('Quiero crear una receta nueva')).toHaveCount(0)
  await expect(panel.getByText(/mantequilla/)).toHaveCount(0)

  await page.getByTestId('mimo-input').fill('¿Qué cenamos hoy?')
  await page.getByRole('button', { name: 'Enviar' }).click()
  await expect(panel.getByText('Ahora mismo no puedo contestar. Prueba otra vez en un momento.')).toBeVisible({ timeout: 10_000 })
  await expect(panel.getByText(/Internal server error|No he podido responder/)).toHaveCount(0)
  expect(consoleErrors.some((e) => e.includes('Mimo no ha podido responder'))).toBe(true)
})

/** What Mimo's button covers right now: texts to read and controls to tap in the page. */
async function coveredByMimo(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const button = document.querySelector('[data-testid="mimo-button"]') as HTMLElement | null
    if (!button) return ['(no Mimo button)']
    const b = button.getBoundingClientRect()
    const hit = (r: DOMRect) => r.width > 0 && r.height > 0 && r.left < b.right && b.left < r.right && r.top < b.bottom && b.top < r.bottom
    const main = document.querySelector('main')!
    const out: string[] = []
    const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent?.trim()
      const parent = n.parentElement
      if (!text || !parent || getComputedStyle(parent).visibility === 'hidden') continue
      const range = document.createRange()
      range.selectNodeContents(n)
      // Only text really on screen there (not clipped by a scroller or under a bar).
      const onScreen = [...range.getClientRects()].some((r) => {
        if (!hit(r)) return false
        const x = (Math.max(r.left, b.left) + Math.min(r.right, b.right)) / 2
        const y = (Math.max(r.top, b.top) + Math.min(r.bottom, b.bottom)) / 2
        return document.elementsFromPoint(x, y).includes(parent)
      })
      if (onScreen) out.push(`«${text.slice(0, 40)}»`)
    }
    for (const el of main.querySelectorAll('a, button, input, select, textarea, [role="button"]')) {
      if (getComputedStyle(el).visibility === 'hidden') continue
      const r = el.getBoundingClientRect()
      if (!hit(r)) continue
      const x = (Math.max(r.left, b.left) + Math.min(r.right, b.right)) / 2
      const y = (Math.max(r.top, b.top) + Math.min(r.bottom, b.bottom)) / 2
      if (document.elementsFromPoint(x, y).some((e) => el.contains(e)))
        out.push(`${el.tagName} «${(el.textContent || (el as HTMLInputElement).placeholder || '').trim().slice(0, 40)}»`)
    }
    return out
  })
}

/** Scrolled to the end, the page leaves room for the button: nothing to read or tap under it. */
async function expectRoomAtEnd(page: Page, label: string) {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await page.waitForTimeout(450)
  await expect(page.getByTestId('mimo-button'), `${label}: the button is there`).toBeVisible()
  expect(await coveredByMimo(page), `${label}, at the end`).toEqual([])
}

/**
 * PRO-1420: the spoon covered the first step of the crema de calabacín and
 * the «En casa» of the list (hogares de prueba, 2026-12-09/10). At 390×844
 * the end of the recipe's steps and of the list leaves room for the button.
 */
test('el botón de Mimo no tapa nada al final de los pasos ni de la lista a 390×844', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await pinClock(page)
  const day = await generateWeekWithListRows(page)

  // The list, with its rows and their «En casa».
  await page.goto('/shopping')
  await expect(page.getByTestId('shopping-line').first()).toBeVisible({ timeout: 20_000 })
  await expectRoomAtEnd(page, '/shopping')
  await page.screenshot({ path: test.info().outputPath('mimo-lista-final-390.png') })

  // A recipe of the week, on «Pasos».
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const userId = await page.evaluate(() => JSON.parse(localStorage.getItem('ona_user') ?? '{}').id as string)
  const menu = await (await page.request.get(`${API}/menu/${userId}/${day.weekStart}`, { headers: { Authorization: `Bearer ${token}` } })).json()
  const recipeId = Object.values(menu.days[day.dayIdx] ?? {})
    .flatMap((slot: any) => slot?.dishes ?? [])
    .find((d: any) => d.kind === 'recipe')?.recipeId as string | undefined
  expect(recipeId, 'a recipe on the pinned day').toBeTruthy()
  await page.goto(`/recipes/${recipeId}`)
  await page.getByRole('tab', { name: /^Pasos/ }).click({ timeout: 20_000 })
  await expect(page.getByRole('tabpanel', { name: /^Pasos/ })).toBeVisible({ timeout: 20_000 })
  await expectRoomAtEnd(page, 'recipe steps')
  await page.screenshot({ path: test.info().outputPath('mimo-pasos-final-390.png') })
})
