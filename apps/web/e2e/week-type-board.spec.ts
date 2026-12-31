/**
 * «Tu semana tipo» a pantalla completa (2026-12-12, from Miguel's mock-up),
 * at 390×844 (one day per row, the panel as a sheet) and 1440×900 (seven
 * columns, the panel on the right only while something is selected):
 *   - no white «Toca un hueco…» card any more;
 *   - the time goes per day and starts as the sign-up's answer, or ours when
 *     there is none («Sin prisa»: the tests' sign-up sends no time answer; the
 *     real households that never answered got «Lo mínimo» with migration
 *     0129); since 2026-12-15 a day keeps both limits at once: Thursday →
 *     «Preparar: Hasta 20 min» and «Total: Hasta una hora» saves
 *     `time_available.jueves` = { activo: 20, total: 60 } and leaves the other
 *     days as they were; then «Preparar: Sin límite» keeps only the total;
 *   - Thursday dinner: one more diner (in terracotta: not the household's
 *     number) and «¿Cenáis en casa? → Este día no» («No cenamos en casa»).
 * Unit side: apps/api/src/tests/weekTypeBoard.test.ts.
 */
import { test, expect, type Page } from '@playwright/test'
import { completeOnboarding, registerFreshUser } from './_helpers'

const API = process.env.API_URL ?? 'http://localhost:8765'
const THURSDAY = 3

async function headers(page: Page) {
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  return { Authorization: `Bearer ${token}` }
}

async function run(page: Page, desktop: boolean) {
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)
  const h = await headers(page)
  const memory = async () => (await (await page.request.get(`${API}/memory`, { headers: h })).json()).time_available?.value
  const weekType = async () => (await (await page.request.get(`${API}/households/me/week-type`, { headers: h })).json()).days
  const before = await memory()

  const loaded = page.waitForResponse((r) => r.url().includes('/households/me/week-type') && r.request().method() === 'GET')
  await page.goto('/profile/semana-tipo')
  await loaded
  await expect(page.getByRole('heading', { name: /Tu semana tipo/ })).toBeVisible()
  await expect(page.getByText('Toca un hueco de la semana para cambiarlo.')).toHaveCount(0)

  // The day's time: the tests' sign-up doesn't answer the time question, so
  // it's ours by default («Sin prisa»), as the menu uses it.
  const time = page.getByTestId(`wt-time-${THURSDAY}`)
  await expect(time).toHaveAttribute('aria-label', /sin prisa/)
  await time.click()
  const panel = desktop ? page.getByRole('complementary', { name: /Todos los jueves/ }) : page.getByRole('dialog')
  const dayTime = panel.getByTestId('wt-day-time')
  await expect(dayTime).toContainText('El tiempo de los jueves')

  // Both limits, each in its own row of chips.
  const prep = dayTime.getByRole('group', { name: 'Tiempo para preparar' })
  const total = dayTime.getByRole('group', { name: 'Tiempo total, hasta la mesa' })
  await expect(dayTime.getByText('¿Puede quedarse algo haciéndose solo?')).toHaveCount(0)
  let saved = page.waitForResponse((r) => r.url().endsWith('/memory') && r.request().method() === 'PATCH')
  await prep.getByRole('button', { name: 'Hasta 20 min' }).click()
  await saved
  await expect(prep.getByRole('button', { name: 'Hasta 20 min' })).toHaveAttribute('aria-pressed', 'true')
  saved = page.waitForResponse((r) => r.url().endsWith('/memory') && r.request().method() === 'PATCH')
  await total.getByRole('button', { name: 'Hasta una hora' }).click()
  await saved
  await expect.poll(async () => (await memory())?.jueves).toEqual({ activo: 20, total: 60 })
  await expect(prep.getByRole('button', { name: 'Hasta 20 min' })).toHaveAttribute('aria-pressed', 'true')
  await expect(total.getByRole('button', { name: 'Hasta una hora' })).toHaveAttribute('aria-pressed', 'true')
  const after = await memory()
  for (const day of ['lunes', 'martes', 'miercoles', 'viernes', 'sabado', 'domingo']) expect(after?.[day]).toEqual(before?.[day])
  await expect(time).toHaveAttribute('aria-label', /preparar como mucho 20 min y como mucho 1 h en total/)
  if (desktop) {
    await expect(time).toContainText('20 min')
    await expect(time).toContainText('1 h')
  } else {
    await expect(time).toContainText('Prep. 20 min · Total 1 h')
    await page.screenshot({ path: test.info().outputPath('semana-tipo-dos-tiempos-390.png') })
  }

  // «Preparar: Sin límite» keeps the total alone.
  saved = page.waitForResponse((r) => r.url().endsWith('/memory') && r.request().method() === 'PATCH')
  await prep.getByRole('button', { name: 'Sin límite' }).click()
  await saved
  await expect.poll(async () => (await memory())?.jueves).toEqual({ total: 60 })
  await expect(time).toHaveAttribute('aria-label', /como mucho 1 h en total/)
  if (!desktop) await expect(time).toContainText('1 h en total')

  // Thursday dinner: one more diner, then not at home.
  if (!desktop) await page.keyboard.press('Escape')
  await page.getByTestId(`wt-cell-${THURSDAY}-dinner`).click()
  const slot = (desktop ? page.getByRole('complementary', { name: /Todos los jueves/ }) : page.getByRole('dialog')).getByTestId('wt-panel')
  await expect(slot.getByRole('group', { name: '¿Cenáis en casa?' })).toBeVisible()
  const usual = Number((await slot.getByText(/^Lo normal en casa: \d+$/).textContent())!.match(/\d+/)![0])
  await slot.getByRole('button', { name: 'Más comensales' }).click()
  await expect.poll(async () => (await weekType())[THURSDAY].dinner.diners).toBe(usual + 1)
  await expect(page.getByTestId(`wt-diners-${THURSDAY}-dinner`)).toHaveAttribute('data-differs', 'true')

  await slot.getByRole('group', { name: '¿Cenáis en casa?' }).getByRole('button', { name: 'Este día no' }).click()
  await expect.poll(async () => (await weekType())[THURSDAY].dinner.off).toBe(true)
  await expect(page.getByTestId(`wt-cell-${THURSDAY}-dinner`)).toHaveAttribute('aria-label', 'Jueves, cena: no cenamos en casa')
  if (desktop) {
    await expect(page.getByTestId(`wt-cell-${THURSDAY}-dinner`)).toContainText('No cenamos en casa')
    // Closing the panel gives the board the whole width again.
    await page.getByRole('complementary', { name: /Todos los jueves/ }).getByRole('button', { name: 'Cerrar' }).click()
    await expect(page.getByRole('complementary', { name: /Todos los jueves/ })).toHaveCount(0)
  } else {
    await page.keyboard.press('Escape')
    await expect(page.getByTestId(`wt-cell-${THURSDAY}-dinner`)).toContainText('Fuera')
  }
}

test.describe('móvil', () => {
  test.use({ viewport: { width: 390, height: 844 } })
  test('«Tu semana tipo»: el tiempo por día y la cena del jueves', async ({ page }) => {
    test.setTimeout(120_000)
    await run(page, false)
  })
})

test.describe('escritorio', () => {
  test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false })
  test('«Tu semana tipo»: el tiempo por día y la cena del jueves', async ({ page }) => {
    test.setTimeout(120_000)
    await run(page, true)
  })
})
