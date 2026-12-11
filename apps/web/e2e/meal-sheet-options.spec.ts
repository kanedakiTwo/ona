/**
 * La hoja de un plato de un día que viene (2026-12-11; PRO-1175 hasta entonces).
 *
 * Hecho cuando (a 390×844 y a 1440×900), en la cena del sábado de la semana que viene:
 *   - arriba, dos botones: «Elegir otro» y «Que elija Mimo»; debajo «Cuántos
 *     sois» (− número +, en la misma hoja), «Ya lo tengo en casa», «Más» y,
 *     en rojo, «Esta noche no cenamos en casa»; ni «Ver receta» ni «No la
 *     pongas más esta semana»;
 *   - «Más» abre su hoja: «‹ <plato>» para volver, «Añadir otro plato», el
 *     interruptor «Que no cambie si rehago la semana», «Que sea así todos los
 *     sábados» y «No nos gusta esta receta»;
 *   - «Que elija Mimo» (PUT sin cuerpo) cierra la hoja, cambia el plato y el
 *     aviso dice «Cambiado: <nuevo> en lugar de <antiguo>.» con «Deshacer» y
 *     «Que <antiguo> no vuelva esta semana»; «Deshacer» devuelve el de antes;
 *   - «Elegir otro» → chip «Legumbres» → «Que elija Mimoia» deja una receta de
 *     legumbres (el PUT lleva `dishType`);
 *   - «Cuántos sois» a 4 deja «Solo hoy: 4».
 *
 * El sábado de la semana que viene es futuro a cualquier hora y sin el tope de
 * 30 minutos de lunes a viernes, que dejaría fuera las legumbres del catálogo
 * de prueba (Lentejas guisadas, 60 min; Falafel, 40).
 */
import { test, expect, type Page } from '@playwright/test'
import { completeOnboarding, registerFreshUser } from './_helpers'
import { madridMondayIn } from './_clock'

const API = process.env.API_URL ?? 'http://localhost:8765'
const SATURDAY = 5

async function futureDinner(page: Page) {
  await registerFreshUser(page)
  await completeOnboarding(page)
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const userId = await page.evaluate(() => JSON.parse(localStorage.getItem('ona_user') ?? '{}').id as string)
  const headers = { Authorization: `Bearer ${token}` }
  const weekStart = madridMondayIn(1)
  // Una semana sin platos, para que las legumbres no estén ya puestas en otro día.
  const gen = await page.request.post(`${API}/menu/generate`, { headers, data: { userId, weekStart, empty: true, force: true } })
  expect(gen.ok(), `generate: ${gen.status()}`).toBeTruthy()
  const menu = await (await page.request.get(`${API}/menu/${userId}/${weekStart}`, { headers })).json()

  const legumes: Array<{ id: string; name: string }> = await (
    await page.request.get(`${API}/recipes?perPage=100&fitsMe=1&dishType=legumbres`, { headers })
  ).json()
  expect(legumes.length, 'el catálogo de prueba tiene legumbres').toBeGreaterThan(0)
  const all: Array<{ id: string; name: string }> = await (await page.request.get(`${API}/recipes?perPage=100&fitsMe=1`, { headers })).json()
  const other = all.find((r) => !legumes.some((l) => l.id === r.id))
  expect(other, 'una receta que no es de legumbres').toBeTruthy()

  const path = `${API}/menu/${menu.id}/day/${SATURDAY}/meal/dinner`
  const put = menu.days?.[SATURDAY]?.dinner
    ? await page.request.put(path, { headers, data: { recipeId: other!.id } })
    : await page.request.post(path, { headers, data: { recipeId: other!.id } })
  expect(put.ok(), `cena del sábado: ${put.status()}`).toBeTruthy()

  const dinnerNow = async () =>
    (await (await page.request.get(`${API}/menu/${userId}/${weekStart}`, { headers })).json()).days?.[SATURDAY]?.dinner
  return { legumes, dinnerNow, otherName: other!.name }
}

const openSheet = (page: Page) => page.getByRole('button', { name: /^Más opciones de cena/ }).first().click()

async function checkSheet(page: Page, { legumes, dinnerNow, otherName }: Awaited<ReturnType<typeof futureDinner>>) {
  // ── Lo que sale un día que viene.
  await openSheet(page)
  const sheet = page.getByRole('dialog')
  await expect(sheet).toContainText(/Cena · sábado \d+/)
  await expect(sheet.getByRole('heading', { name: otherName })).toBeVisible()
  const top = sheet.getByTestId('meal-sheet-top').getByRole('button')
  await expect(top).toHaveCount(2)
  await expect(top.nth(0)).toHaveAccessibleName('Elegir otro')
  await expect(top.nth(1)).toHaveAccessibleName('Que elija Mimo')
  await expect(sheet.getByText('Cuántos sois', { exact: true })).toBeVisible()
  await expect(sheet.getByText('La compra se ajusta sola', { exact: true })).toBeVisible()
  await expect(sheet.getByRole('button', { name: 'Más comensales' })).toBeVisible()
  await expect(sheet.getByRole('button', { name: 'Ya lo tengo en casa', exact: true })).toBeVisible()
  await expect(sheet.getByRole('button', { name: 'Esta noche no cenamos en casa', exact: true })).toBeVisible()
  for (const gone of ['Ver receta', 'No la pongas más esta semana', 'Cámbialo por otro', 'Elegir yo', 'Cambiar al azar']) {
    await expect(sheet.getByText(gone, { exact: true })).toHaveCount(0)
  }

  // ── «Más» → su hoja, y «‹ <plato>» vuelve.
  await sheet.getByRole('button', { name: 'Más', exact: true }).click()
  const more = page.getByRole('dialog')
  await expect(more.getByRole('heading', { name: 'Más', exact: true })).toBeVisible()
  const list = more.getByTestId('meal-sheet-more')
  await expect(list.getByRole('button', { name: 'Añadir otro plato', exact: true })).toBeVisible()
  await expect(list.getByRole('switch', { name: 'Que no cambie si rehago la semana' })).toBeVisible()
  await expect(list.getByRole('button', { name: 'Que sea así todos los sábados', exact: true })).toBeVisible()
  await expect(list.getByRole('button', { name: 'No nos gusta esta receta', exact: true })).toBeVisible()
  await more.getByRole('button', { name: `Volver a ${otherName}` }).click()
  await expect(page.getByRole('dialog').getByTestId('meal-sheet-top')).toBeVisible()

  // ── «Que elija Mimo»: PUT sin cuerpo, la hoja se cierra, el plato cambia y sale el aviso.
  const swapped = page.waitForRequest((r) => r.method() === 'PUT' && /\/day\/5\/meal\/dinner$/.test(r.url()))
  await page.getByRole('dialog').getByRole('button', { name: 'Que elija Mimo', exact: true }).click()
  expect((await swapped).postData() ?? '').toBe('')
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 })
  await expect.poll(async () => (await dinnerNow())?.dishes?.[0]?.recipeName, { timeout: 15_000 }).not.toBe(otherName)
  const newName = (await dinnerNow())?.dishes?.[0]?.recipeName as string
  const notice = page.getByTestId('menu-notice')
  await expect(notice).toContainText(`Cambiado: ${newName} en lugar de ${otherName}.`, { timeout: 15_000 })
  await expect(notice.getByRole('button', { name: `Que ${otherName} no vuelva esta semana` })).toBeVisible()
  // «Deshacer» devuelve el de antes.
  await notice.getByRole('button', { name: 'Deshacer' }).click()
  await expect.poll(async () => (await dinnerNow())?.dishes?.[0]?.recipeName, { timeout: 15_000 }).toBe(otherName)

  // ── «Elegir otro» → chip «Legumbres» → «Que elija Mimoia».
  await openSheet(page)
  await page.getByRole('dialog').getByRole('button', { name: 'Elegir otro', exact: true }).click()
  const picker = page.getByTestId('recipe-picker')
  await expect(picker).toBeVisible()
  const chip = picker.getByRole('button', { name: 'Legumbres', exact: true })
  await chip.click()
  await expect(chip).toHaveAttribute('aria-pressed', 'true')
  await expect(picker.getByTestId('picker-results').getByRole('listitem')).toHaveCount(legumes.length, { timeout: 15_000 })
  const sent = page.waitForRequest((r) => r.method() === 'PUT' && /\/day\/5\/meal\/dinner$/.test(r.url()))
  await picker.getByRole('button', { name: 'Que elija Mimoia' }).click()
  expect((await sent).postDataJSON()).toEqual({ dishType: 'legumbres' })
  await expect(picker).toHaveCount(0, { timeout: 15_000 })
  await expect
    .poll(async () => {
      const id = (await dinnerNow())?.dishes?.[0]?.recipeId
      return legumes.some((l) => l.id === id)
    }, { timeout: 15_000 })
    .toBe(true)

  // ── «Cuántos sois» a 4, en la misma hoja → «Solo hoy: 4».
  await openSheet(page)
  const label = page.getByRole('dialog').getByTestId('diners-label')
  for (let i = 0; i < 24; i++) {
    const n = Number((await label.textContent())?.match(/\d+/)?.[0])
    if (n === 4) break
    await page.getByRole('dialog').getByRole('button', { name: n < 4 ? 'Más comensales' : 'Menos comensales' }).click()
    await expect(label).not.toHaveText(String(n))
  }
  await expect(label).toHaveText('4')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText('Solo hoy: 4').first()).toBeVisible()
  await expect.poll(async () => (await dinnerNow())?.servings, { timeout: 10_000 }).toBe(4)
}

test.describe('móvil', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('la hoja de una cena que viene: dos botones arriba, Cuántos sois, Ya lo tengo en casa, Más y el aviso al cambiar', async ({ page }) => {
    test.setTimeout(180_000)
    const setup = await futureDinner(page)
    await page.goto('/menu')
    await page.getByRole('main').getByRole('button', { name: 'Semana siguiente' }).click()
    await expect(page.getByRole('button', { name: /próxima semana · volver a hoy/i })).toBeVisible({ timeout: 20_000 })
    const strip = page.getByRole('navigation', { name: 'Días de la semana' })
    await strip.getByRole('button').nth(SATURDAY).click()
    await expect(strip.getByRole('button').nth(SATURDAY)).toHaveAttribute('aria-pressed', 'true')
    await checkSheet(page, setup)
  })
})

test.describe('escritorio', () => {
  test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false })

  test('la hoja de una cena que viene: dos botones arriba, Cuántos sois, Ya lo tengo en casa, Más y el aviso al cambiar', async ({ page }) => {
    test.setTimeout(180_000)
    const setup = await futureDinner(page)
    await page.goto('/menu')
    await page.getByRole('main').getByRole('button', { name: 'Semana siguiente' }).first().click()
    await expect(page.getByRole('button', { name: /próxima semana · volver a hoy/i })).toBeVisible({ timeout: 20_000 })
    await page.locator(`[data-day-column="${SATURDAY}"]`).getByRole('button', { name: /ver el sábado/i }).first().click()
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/sábado/i)
    await checkSheet(page, setup)
  })
})
