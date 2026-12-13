/**
 * 2026-12-09 · «La semana tipo, aplicada» (Miguel: «cuando accedo a una
 * semana sin menú porque todavía no se ha generado, debería estar con la
 * plantilla de la semana tipo, no vacía, y hacer el resto de preguntas ya
 * sobre la plantilla generada»).
 *
 * Hecho cuando (a 390×844):
 *   - con semana tipo, una semana que nadie había llenado se abre ya hecha
 *     con ella: sin «Tu semana está en blanco» ni «Llenar con mi semana tipo»;
 *   - encima, «Hecha con tu semana tipo. ¿Algo distinto esta semana?» con las
 *     tres preguntas; «Jue · Cena fuera» y «Sáb: somos N» → «Aplicar a esta
 *     semana» quita esa cena y pone los comensales del sábado, y los demás
 *     platos son los mismos; la tarjeta se va y no vuelve;
 *   - cerrarla («Nada distinto esta semana») también la quita para siempre;
 *   - una semana vaciada a propósito sigue en blanco con su botón: no se
 *     rellena sola.
 *
 * La lógica, en apps/api/src/tests/weekPlanAdjust.test.ts; las rutas, en
 * weekTypeAppliedRoute.smoke.ts.
 */
import { test, expect, type Page } from '@playwright/test'
import { completeOnboarding, registerFreshUser } from './_helpers'
import { madridMondayIn } from './_clock'

const API = process.env.API_URL ?? 'http://localhost:8765'
const THURSDAY = 3
const FRIDAY = 4
const SATURDAY = 5

test.use({ viewport: { width: 390, height: 844 } })

async function auth(page: Page) {
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const userId = await page.evaluate(() => JSON.parse(localStorage.getItem('ona_user') ?? '{}').id as string)
  return { headers: { Authorization: `Bearer ${token}` }, userId }
}

type Week = { id: string; days: Array<Record<string, { servings?: number | null; dishes?: Array<{ recipeId?: string; text?: string }> } | undefined>> }
const dishesOf = (week: Week, day: number, meal: string) => (week.days[day]?.[meal]?.dishes ?? []).map((d) => d.recipeId ?? d.text)

test('con semana tipo, la semana se abre ya hecha y las preguntas se contestan sobre ella', async ({ page }) => {
  test.setTimeout(240_000)
  await registerFreshUser(page)
  await completeOnboarding(page)
  const { headers, userId } = await auth(page)
  // La casa dice algo de su semana: los viernes, pizza para cenar.
  const put = await page.request.put(`${API}/households/me/week-type/${FRIDAY}/dinner`, { headers, data: { options: [{ kind: 'type', type: 'pizza' }] } })
  expect(put.ok(), `semana tipo: ${put.status()}`).toBeTruthy()
  const weekStart = madridMondayIn(1)
  const read = async (): Promise<Week> => (await page.request.get(`${API}/menu/${userId}/${weekStart}`, { headers })).json()

  // ── Se abre ya hecha: nadie pulsa nada.
  const [made] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/menu/generate') && r.request().method() === 'POST' && r.request().postDataJSON()?.auto === true, { timeout: 60_000 }),
    page.goto(`/menu?week=${weekStart}`),
  ])
  expect(made.status()).toBe(201)
  const card = page.getByTestId('week-adjust-card')
  await expect(card).toBeVisible({ timeout: 60_000 })
  await expect(card).toContainText('Hecha con tu semana tipo.')
  await expect(card).toContainText('¿Algo distinto esta semana?')
  await expect(card.getByRole('link', { name: 'semana tipo' })).toHaveAttribute('href', '/profile/semana-tipo')
  await expect(page.getByText('Tu semana está en blanco')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Llenar con mi semana tipo' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Más opciones de / }).first()).toBeVisible({ timeout: 20_000 })
  const before = await read()
  expect(dishesOf(before, 0, 'lunch').length, 'el lunes tiene comida').toBeGreaterThan(0)
  expect(dishesOf(before, THURSDAY, 'dinner').length, 'el jueves tiene cena').toBeGreaterThan(0)

  // ── Las preguntas, sobre la semana hecha: «Jue · Cena fuera» y «Sáb: somos N».
  await card.getByRole('button', { name: /¿Alguna comida fuera de casa\?/ }).click()
  await card.getByRole('button', { name: 'Jue · Cena fuera' }).click()
  await card.getByRole('button', { name: /¿Viene alguien\?/ }).click()
  await card.getByRole('group', { name: 'Días con invitados' }).getByRole('button', { name: 'Sáb', exact: true }).click()
  const diners = Number(await card.getByTestId(`guests-${SATURDAY}`).textContent())
  expect(diners).toBeGreaterThan(1)
  const [applied] = await Promise.all([
    page.waitForResponse((r) => /\/menu\/[^/]+\/week-plan$/.test(r.url()) && r.request().method() === 'POST', { timeout: 30_000 }),
    card.getByRole('button', { name: 'Aplicar a esta semana' }).click(),
  ])
  expect(applied.status()).toBe(200)
  expect(applied.request().postDataJSON()).toEqual({ weekPlan: { mealsOut: [{ day: THURSDAY, meal: 'dinner' }], guests: [{ day: SATURDAY, diners }] } })
  await expect(card).toHaveCount(0, { timeout: 20_000 })

  const after = await read()
  expect(after.id, 'la misma semana, no una nueva').toBe(before.id)
  expect(after.days[THURSDAY]?.dinner).toBeUndefined()
  for (const meal of Object.keys(after.days[SATURDAY] ?? {})) expect(after.days[SATURDAY]?.[meal]?.servings).toBe(diners)
  // Los demás platos, los mismos que vio.
  for (let day = 0; day < 7; day++) {
    for (const meal of Object.keys(before.days[day] ?? {})) {
      if (day === THURSDAY && meal === 'dinner') continue
      expect(dishesOf(after, day, meal), `día ${day}, ${meal}`).toEqual(dishesOf(before, day, meal))
    }
  }

  // Contestada: al volver, la semana sigue así y la tarjeta no vuelve.
  await page.goto(`/menu?week=${weekStart}`)
  await expect(page.getByRole('button', { name: /^Más opciones de / }).first()).toBeVisible({ timeout: 20_000 })
  await expect(card).toHaveCount(0)

  // ── Otra semana: se abre hecha también; cerrar la tarjeta la quita para siempre.
  const later = madridMondayIn(2)
  await page.goto(`/menu?week=${later}`)
  await expect(card).toBeVisible({ timeout: 60_000 })
  await card.getByRole('button', { name: 'Nada distinto esta semana: cerrar' }).click()
  await expect(card).toHaveCount(0)
  await page.goto(`/menu?week=${later}`)
  await expect(page.getByRole('button', { name: /^Más opciones de / }).first()).toBeVisible({ timeout: 20_000 })
  await expect(card).toHaveCount(0)

  // ── Vaciada a propósito: en blanco, con su resumen y su botón; no se rellena sola.
  const emptied = await page.request.post(`${API}/menu/generate`, { headers, data: { userId, weekStart: later, empty: true, force: true } })
  expect(emptied.ok(), `vaciar: ${emptied.status()}`).toBeTruthy()
  await page.goto(`/menu?week=${later}`)
  await expect(page.getByText('Tu semana está en blanco')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('blank-week-type')).toContainText('viernes cena: pizza')
  await expect(page.getByRole('button', { name: 'Llenar con mi semana tipo', exact: true })).toBeVisible()
  const still: Week = await (await page.request.get(`${API}/menu/${userId}/${later}`, { headers })).json()
  expect(still.days.flatMap((d) => Object.values(d ?? {}).flatMap((s) => s?.dishes ?? []))).toEqual([])
})
