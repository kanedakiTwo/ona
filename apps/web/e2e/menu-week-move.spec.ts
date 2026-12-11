/**
 * PRO-1031 · Ver la semana entera en el móvil y mover platos.
 *
 * Hecho cuando (a 390×844):
 *   - «Semana» (el selector «Día | Semana») enseña los 7 días sin
 *     desplazamiento lateral;
 *   - «···» → «Mover a otro día…» mueve un plato a un hueco vacío e
 *     intercambia dos platos, y sigue así al recargar; «Deshacer» lo devuelve;
 *   - mover pollo a una cena con pollo en la comida da el aviso y el
 *     movimiento se hace;
 *   - arrastrar con pulsación larga (toque simulado) mueve y un desplazamiento
 *     corto no.
 *
 * Es la semana que viene: todos sus días son futuros a cualquier hora.
 */
import { test, expect, type Locator, type Page } from '@playwright/test'
import { completeOnboarding, registerFreshUser } from './_helpers'
import { madridMondayIn } from './_clock'

const API = process.env.API_URL ?? 'http://localhost:8765'
const MON = 0
const TUE = 1
const WED = 2
const THU = 3

type Recipe = { id: string; name: string }

/** A new household: next week with chicken on Monday's and Thursday's lunch and a catalogue dish on Tuesday's dinner. */
async function weekWithChicken(page: Page) {
  await registerFreshUser(page)
  await completeOnboarding(page)
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const userId = await page.evaluate(() => JSON.parse(localStorage.getItem('ona_user') ?? '{}').id as string)
  const headers = { Authorization: `Bearer ${token}` }
  const weekStart = madridMondayIn(1)
  const gen = await page.request.post(`${API}/menu/generate`, { headers, data: { userId, weekStart, empty: true, force: true } })
  expect(gen.ok(), `generate: ${gen.status()}`).toBeTruthy()
  const menu = await (await page.request.get(`${API}/menu/${userId}/${weekStart}`, { headers })).json()

  // Two chicken dishes of the household's own (the CI catalogue has none with chicken as the main).
  const ing = await page.request.post(`${API}/ingredients/auto-create`, { headers, data: { name: 'pechuga de pollo' } })
  expect(ing.ok(), `ingredient: ${ing.status()}`).toBeTruthy()
  const ingredientId = (await ing.json()).ingredient.id as string
  const chicken = async (name: string): Promise<Recipe> => {
    const r = await page.request.post(`${API}/recipes`, {
      headers,
      data: {
        name,
        servings: 2,
        meals: ['lunch', 'dinner'],
        seasons: ['spring', 'summer', 'autumn', 'winter'],
        ingredients: [{ ingredientId, quantity: 300, unit: 'g' }],
        steps: [{ index: 0, text: 'Asa la pechuga de pollo con sal y limón.' }],
        force: true,
      },
    })
    expect(r.status(), `recipe: ${await r.text()}`).toBe(201)
    return { id: (await r.json()).id, name }
  }
  const asado = await chicken('Pollo asado al limón')
  const plancha = await chicken('Pollo a la plancha con hierbas')
  const all: Recipe[] = await (await page.request.get(`${API}/recipes?perPage=100&fitsMe=1`, { headers })).json()
  const other = all.find((r) => /lentejas/i.test(r.name)) ?? all.find((r) => !/pollo|ternera|cocido/i.test(r.name))
  expect(other, 'un plato del catálogo sin carne').toBeTruthy()

  for (const [day, meal, recipe] of [[MON, 'lunch', asado], [TUE, 'dinner', other!], [THU, 'lunch', plancha]] as const) {
    const path = `${API}/menu/${menu.id}/day/${day}/meal/${meal}`
    const r = menu.days?.[day]?.[meal]
      ? await page.request.put(path, { headers, data: { recipeId: recipe.id } })
      : await page.request.post(path, { headers, data: { recipeId: recipe.id } })
    expect(r.ok(), `${day} ${meal}: ${r.status()}`).toBeTruthy()
  }
  /** The first recipe of each meal, as the API has it now. */
  const at = async (day: number, meal: string): Promise<string | null> => {
    const m = await (await page.request.get(`${API}/menu/${userId}/${weekStart}`, { headers })).json()
    return m.days?.[day]?.[meal]?.dishes?.find((d: { kind: string }) => d.kind === 'recipe')?.recipeId ?? null
  }
  return { asado, plancha, other: other!, at }
}

async function toNextWeek(page: Page) {
  await page.goto('/menu')
  await page.getByRole('main').getByRole('button', { name: 'Semana siguiente' }).first().click()
  await expect(page.getByRole('button', { name: /próxima semana · volver a hoy/i })).toBeVisible({ timeout: 20_000 })
}

const row = (page: Page, day: number, meal: string) => page.locator(`[data-week-row="${day}-${meal}"]`)

/** «···» of a meal in Vista semana → «Mover a otro día…» → that day and meal; waits for the move. */
async function moveWithSheet(page: Page, from: { day: number; meal: string; name: string }, to: { day: number; meal: string }) {
  const r = row(page, from.day, from.meal)
  await r.scrollIntoViewIfNeeded()
  await r.getByRole('button', { name: from.name, exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Mover a otro día…', exact: true }).click()
  const sheet = page.getByRole('dialog').filter({ hasText: 'Mover a otro día' })
  await expect(sheet.getByTestId('move-meal-days')).toBeVisible()
  const moved = page.waitForResponse((res) => res.url().endsWith('/move-slot') && res.request().method() === 'POST')
  await sheet.locator(`[data-move-target="${to.day}-${to.meal}"]`).click()
  expect((await moved).ok()).toBeTruthy()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

/** A finger on `source` (CDP touch events): held `holdMs`, then dragged to `target` (or 60 px down). */
async function touchDrag(page: Page, source: Locator, target: Locator | null, holdMs: number) {
  const s = (await source.boundingBox())!
  const from = { x: s.x + 30, y: s.y + s.height / 2 }
  const t = target ? (await target.boundingBox())! : null
  const to = t ? { x: t.x + 30, y: t.y + t.height / 2 } : { x: from.x, y: from.y + 60 }
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] })
  if (holdMs) await page.waitForTimeout(holdMs)
  const steps = 12
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }],
    })
    if (holdMs) await page.waitForTimeout(16)
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await cdp.detach()
}

test.describe('móvil · la semana entera y mover platos', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('Semana enseña los 7 días; «Mover a otro día…» mueve, intercambia, avisa y se deshace; la pulsación larga arrastra', async ({ page }) => {
    test.setTimeout(240_000)
    const s = await weekWithChicken(page)
    await toNextWeek(page)

    // ── «Día | Semana»: la semana entera, sin desplazamiento lateral.
    await page.getByTestId('menu-view-switch').getByRole('radio', { name: 'Semana' }).click()
    await expect(page.getByTestId('menu-view-switch').getByRole('radio', { name: 'Semana' })).toHaveAttribute('aria-checked', 'true')
    await expect(page.locator('section[data-day]')).toHaveCount(7, { timeout: 20_000 })
    await expect(row(page, MON, 'lunch')).toContainText('Pollo asado', { timeout: 20_000 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)

    // ── A un hueco vacío: el pollo del lunes a la comida del miércoles.
    await moveWithSheet(page, { day: MON, meal: 'lunch', name: 'Más opciones de comida del lunes' }, { day: WED, meal: 'lunch' })
    await expect(page.getByTestId('menu-notice')).toContainText('Movido a la comida del miércoles')
    await expect.poll(() => s.at(WED, 'lunch')).toBe(s.asado.id)
    expect(await s.at(MON, 'lunch')).toBeNull()

    // ── Intercambiar: el pollo del miércoles por la cena del martes; «Deshacer» lo devuelve.
    await moveWithSheet(page, { day: WED, meal: 'lunch', name: 'Más opciones de comida del miércoles' }, { day: TUE, meal: 'dinner' })
    await expect(page.getByTestId('menu-notice')).toContainText('Cambiado por la cena del martes')
    await expect.poll(() => s.at(TUE, 'dinner')).toBe(s.asado.id)
    expect(await s.at(WED, 'lunch')).toBe(s.other.id)
    const undone = page.waitForResponse((res) => res.url().endsWith('/move-slot') && res.request().method() === 'POST')
    await page.getByTestId('menu-notice').getByRole('button', { name: 'Deshacer' }).click()
    expect((await undone).ok()).toBeTruthy()
    await expect.poll(() => s.at(WED, 'lunch')).toBe(s.asado.id)
    expect(await s.at(TUE, 'dinner')).toBe(s.other.id)

    // ── Otra vez, y sigue así al recargar.
    await moveWithSheet(page, { day: WED, meal: 'lunch', name: 'Más opciones de comida del miércoles' }, { day: TUE, meal: 'dinner' })
    await expect.poll(() => s.at(TUE, 'dinner')).toBe(s.asado.id)
    await page.reload()
    await expect(page.locator('section[data-day]')).toHaveCount(7, { timeout: 20_000 })
    await expect(row(page, TUE, 'dinner')).toContainText('Pollo asado', { timeout: 20_000 })
    await expect(row(page, WED, 'lunch')).toContainText(s.other.name.split(' ')[0])

    // ── Pollo a una cena con pollo en la comida: el aviso, y el movimiento se hace.
    await moveWithSheet(page, { day: TUE, meal: 'dinner', name: 'Más opciones de cena del martes' }, { day: THU, meal: 'dinner' })
    await expect(page.getByTestId('menu-notice')).toContainText('El jueves ya hay pollo en la comida.')
    await expect.poll(() => s.at(THU, 'dinner')).toBe(s.asado.id)
    await expect(page.getByTestId('menu-notice')).toHaveCount(0, { timeout: 15_000 })

    // ── El dedo: un desplazamiento corto no mueve nada; una pulsación larga arrastra.
    const posts: string[] = []
    page.on('request', (req) => {
      if (req.method() === 'POST' && req.url().endsWith('/move-slot')) posts.push(req.url())
    })
    const dinner = row(page, THU, 'dinner')
    const lunch = row(page, THU, 'lunch')
    await dinner.scrollIntoViewIfNeeded()
    await touchDrag(page, dinner, null, 0)
    await page.waitForTimeout(1500)
    expect(posts, 'un desplazamiento corto no mueve').toEqual([])
    await expect(page).toHaveURL(/\/menu/)

    await dinner.scrollIntoViewIfNeeded()
    const dragged = page.waitForResponse((res) => res.url().endsWith('/move-slot') && res.request().method() === 'POST')
    await touchDrag(page, dinner, lunch, 450)
    const res = await dragged
    expect(res.ok()).toBeTruthy()
    expect(JSON.parse(res.request().postData() ?? '{}')).toMatchObject({ fromDay: THU, fromMeal: 'dinner', toDay: THU, toMeal: 'lunch' })
    await expect.poll(() => s.at(THU, 'lunch')).toBe(s.asado.id)
    expect(await s.at(THU, 'dinner')).toBe(s.plancha.id)
  })
})
