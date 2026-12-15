/**
 * «Semana tipo» in the sign-up: «¿Qué soléis cocinar en casa?» (since
 * 2026-12-11 the only free box: dishes and the days that are different) is
 * read into the household's week type, and the wait «Preparando tu menú»
 * shows what was understood, with «Ver mi menú» and «Corregir algo» (back to
 * the text, the slots as they were). The AI is simulated at the onboarding
 * answer: the route writes the slot through the real week-type route, as the
 * analysis would, and answers what it wrote. The cards are mocked (one).
 * At 390×844.
 */
import { test, expect, type Page } from '@playwright/test'
import { registerFreshUser, walkAltaToRestrictions } from './_helpers'

test.use({ viewport: { width: 390, height: 844 } })

const API = process.env.API_URL ?? 'http://localhost:8765'
const PIZZA = { options: [{ kind: 'type', type: 'pizza' }] }

/** Screenshots for the review, only when E2E_SHOTS points at a folder. */
async function shot(page: Page, name: string) {
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png` })
}

async function fridayDinner(page: Page): Promise<Record<string, unknown>> {
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const res = await page.request.get(`${API}/households/me/week-type`, { headers: { Authorization: `Bearer ${token}` } })
  return (await res.json()).days[4].dinner
}

test('«¿Qué soléis cocinar en casa?» → the cards → what was understood → «Corregir algo» → «Ver mi menú»', async ({ page }) => {
  test.setTimeout(150_000)
  // The cards: one, mocked; the sign-up step is not stamped by anything else.
  const ok = { status: 200, contentType: 'application/json', body: '{"ok":true}' }
  await page.route(/\/taste\/offers$/, (route) => (route.request().postDataJSON()?.event === 'onboarding' ? route.fulfill(ok) : route.continue()))
  const decks: string[] = []
  await page.route(/\/taste\/repertoire\/deck$/, (route) => {
    decks.push(route.request().postDataJSON()?.text)
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ cards: [{ recipeId: '3f1c0b8e-0000-4000-8000-000000000001', name: 'Pizza casera', imageUrl: null, meta: 'Horno · 40 min', mainIngredients: [], protein: null, named: true, saidAs: 'pizza' }], recognizedDishes: ['pizza'], fallback: false }),
    })
  })
  await page.route(/\/taste\/repertoire\/answer$/, (route) => route.fulfill(ok))
  await registerFreshUser(page, { keepTaste: true })
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))

  // The simulated AI: three slots written through the real route, as the analysis would.
  const notes: string[] = []
  await page.route(/\/user\/[0-9a-f-]{36}\/onboarding$/, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    notes.push(JSON.parse(route.request().postData() ?? '{}').cookingNote ?? '')
    const real = await route.fetch()
    const user = await real.json()
    const put = (path: string, data: unknown) => page.request.put(`${API}/households/me/week-type/${path}`, { headers: { Authorization: `Bearer ${token}` }, data })
    await put('4/dinner', PIZZA)
    await put('5/lunch', { options: [{ kind: 'type', type: 'legumbres' }, { kind: 'any' }] })
    await put('5/dinner', { off: true })
    await route.fulfill({
      response: real,
      json: {
        ...user,
        weekTypeUnderstood: {
          rows: [
            { icon: 'pizza', what: 'Pizza', when: 'Viernes · cena · cada semana' },
            { icon: 'legumbres', what: 'Legumbres', when: 'Sábado · comida · cada 2 semanas' },
            { icon: 'off', what: 'No hay', when: 'Sábado · cena' },
          ],
          undo: [
            { day: 4, meal: 'dinner', slot: {} },
            { day: 5, meal: 'lunch', slot: {} },
            { day: 5, meal: 'dinner', slot: {} },
          ],
        },
      },
    })
  })

  await page.goto('/onboarding')
  await walkAltaToRestrictions(page)
  const next = page.getByRole('button', { name: /^siguiente$/i })
  await next.click()

  // The only free box: the dishes and the days that are different.
  const note = page.getByRole('textbox', { name: /qué soléis cocinar en casa/i })
  await expect(note).toHaveAttribute('placeholder', /Los martes llego tarde; los jueves cenamos dos/)
  await shot(page, '0-ayuda')
  await note.fill('los jueves por la noche, pizza')
  await shot(page, '1-texto')
  await next.click()
  await page.getByRole('button', { name: 'Ya está: hacer mi menú' }).click({ timeout: 15_000 })

  // The wait: «Preparando tu menú» and what was understood, one row per slot.
  const wait = page.getByTestId('onboarding-wait')
  const understood = page.getByTestId('onboarding-understood')
  const rows = understood.getByTestId('understood-row')
  await expect(rows).toHaveCount(3, { timeout: 20_000 })
  await expect(rows.first()).toContainText('Pizza')
  await expect(rows.first()).toContainText('Viernes · cena · cada semana')
  // Stroke icons, as in Perfil → Tu semana tipo: no emoji.
  await expect(rows.first().locator('svg')).toHaveCount(1)
  expect(await understood.textContent()).not.toMatch(/\p{Extended_Pictographic}/u)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await shot(page, '2-entendido')

  // «Corregir algo»: the slot goes back as it was and the text opens again.
  const undo = page.waitForRequest((r) => r.method() === 'PUT' && /\/households\/me\/week-type\/4\/dinner$/.test(r.url()))
  await wait.getByRole('button', { name: 'Corregir algo' }).click()
  expect(JSON.parse((await undo).postData() ?? 'null')).toEqual({})
  await expect(note).toBeVisible()
  await expect(note).toHaveValue('los jueves por la noche, pizza')
  await expect.poll(() => fridayDinner(page)).toEqual({})

  // Sent again: no second round of cards, straight to the wait.
  await note.fill('los viernes por la noche, pizza')
  await next.click()
  await expect(rows).toHaveCount(3, { timeout: 20_000 })
  expect(notes).toEqual(['los jueves por la noche, pizza', 'los viernes por la noche, pizza'])
  expect(decks).toEqual(['los jueves por la noche, pizza'])

  // «Ver mi menú»: the first menu, with the week type kept.
  await wait.getByRole('button', { name: 'Ver mi menú' }).click({ timeout: 60_000 })
  await expect(page).toHaveURL(/\/menu/, { timeout: 60_000 })
  expect((await fridayDinner(page)).options).toEqual(PIZZA.options)
  await shot(page, '3-menu')
})
