/**
 * «Lo que ya cocináis» (D-1037, specs/taste.md) at 390×844. The
 * `/taste/repertoire/*` routes are mocked with the contract's shapes
 * (`@ona/shared` types/repertoire.ts), so the deck is fixed and no model
 * runs; the rest (sign-up, menu) is the real API.
 *  - sign-up: after the allergies, «¿Qué soléis cocinar en casa?» (the
 *    health line under the box), «¿Cómo cocináis entre semana?» covering the
 *    deck's wait («Preparando tus platos…» when it's still not there), the
 *    cards «¿Cocináis algo parecido a esto?» with the named dish first and
 *    «Lo has dicho tú» only on it, six answers in two groups, «Deshacer» and «Ya está»;
 *    then the usual questions;
 *  - «Saltar» goes straight on and closes the /menu card;
 *  - /menu: the one-time card, «Ahora no» removes it for good;
 *  - /menu: «Contárselo» → /repertorio → back to /menu with «Listo…».
 */
import { test, expect, type Page } from '@playwright/test'
import { completeOnboarding, registerFreshUser } from './_helpers'

const JSON_OK = { status: 200, contentType: 'application/json', body: '{"ok":true}' }

function card(n: number, named: boolean) {
  return {
    recipeId: `3f1c0b8e-0000-4000-8000-00000000000${n}`,
    name: ['Lentejas estofadas', 'Pollo al horno con patatas', 'Merluza a la plancha'][n - 1],
    imageUrl: null,
    meta: 'Cuchara · 45 min',
    mainIngredients: [],
    protein: null,
    named,
    saidAs: named ? 'lentejas' : null,
  }
}

interface Calls {
  deck: Array<Record<string, unknown>>
  formats: Array<Record<string, unknown>>
  answers: Array<Record<string, unknown>>
  dismissed: number
}

/** Mocks `/taste/repertoire/*`; `status` is the household's before anything happens. */
async function mockRepertoire(page: Page, opts: { cards: ReturnType<typeof card>[]; deckDelayMs?: number; done?: boolean }): Promise<Calls> {
  const calls: Calls = { deck: [], formats: [], answers: [], dismissed: 0 }
  let done = Boolean(opts.done)
  await page.route(/\/taste\/repertoire\/deck$/, async (route) => {
    calls.deck.push(route.request().postDataJSON())
    if (opts.deckDelayMs) await new Promise((r) => setTimeout(r, opts.deckDelayMs))
    done = true
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ cards: opts.cards, recognizedDishes: ['lentejas'], fallback: false }) })
  })
  await page.route(/\/taste\/repertoire\/formats$/, (route) => {
    calls.formats.push(route.request().postDataJSON())
    return route.fulfill(JSON_OK)
  })
  await page.route(/\/taste\/repertoire\/answer$/, (route) => {
    calls.answers.push(route.request().postDataJSON())
    return route.fulfill(JSON_OK)
  })
  await page.route(/\/taste\/repertoire\/dismiss$/, (route) => {
    calls.dismissed++
    return route.fulfill(JSON_OK)
  })
  await page.route(/\/taste\/repertoire\/status$/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ done, dismissed: calls.dismissed > 0, formats: [] }) }),
  )
  return calls
}

/** The page after /register would stamp the sign-up step as shown before /onboarding loads. */
async function keepSignUpStep(page: Page) {
  await page.route(/\/taste\/offers$/, (route) =>
    route.request().postDataJSON()?.event === 'onboarding' ? route.fulfill(JSON_OK) : route.continue(),
  )
}

async function reachIntake(page: Page) {
  await page.goto('/onboarding')
  const allergies = page.getByTestId('onboarding-allergies-first')
  await allergies.getByRole('button', { name: 'Siguiente' }).click({ timeout: 20_000 })
  await expect(page.getByRole('heading', { name: /qué soléis cocinar en casa/i })).toBeVisible({ timeout: 20_000 })
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
})

test('sign-up: what they cook, how they cook on weekdays, the cards (named first), «Deshacer», «Ya está», then the questions', async ({ page }) => {
  test.setTimeout(90_000)
  await keepSignUpStep(page)
  // The API's order puts an unnamed one first: the web shows the named dish first anyway.
  const calls = await mockRepertoire(page, { cards: [card(2, false), card(1, true), card(3, false)], deckDelayMs: 3000 })
  const said: Array<Record<string, unknown>> = []
  page.on('request', (req) => {
    if (req.method() === 'POST' && req.url().endsWith('/usage/event') && req.postDataJSON()?.name === 'repertoire_said') said.push(req.postDataJSON().props)
  })
  await registerFreshUser(page, { keepTaste: true })
  await reachIntake(page)

  await expect(page.getByText('No hace falta que me cuentes alergias ni temas de salud: eso ya lo hemos apuntado antes.')).toBeVisible()
  const box = page.getByRole('textbox', { name: /qué soléis cocinar en casa/i })
  await expect(box).toHaveAttribute('placeholder', /Lentejas, tortilla, pescado a la plancha/)
  await box.fill('Lentejas, tortilla y pasta los miércoles')
  await page.getByRole('button', { name: 'Siguiente' }).click()

  // The formats cover the deck's wait.
  await expect(page.getByRole('heading', { name: /cómo cocináis entre semana/i })).toBeVisible()
  await page.getByRole('button', { name: 'Legumbres' }).click()
  await page.getByRole('button', { name: 'Huevos y tortillas' }).click()
  await expect(page.getByRole('button', { name: 'Legumbres' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByText('Preparando tus platos…')).toBeVisible()

  await expect(page.getByRole('heading', { name: /cocináis algo parecido a esto/i })).toBeVisible({ timeout: 15_000 })
  const counter = page.getByTestId('repertoire-counter')
  const shown = page.getByTestId('repertoire-card')
  await expect(counter).toHaveText('1 de 3')
  await expect(shown.getByRole('heading')).toHaveText('Lentejas estofadas')
  await expect(shown.getByText('Lo has dicho tú')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Ya está' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Deshacer' })).toHaveCount(0)
  for (const label of ['A menudo', 'A veces', 'Mejor en fin de semana', 'No, pero podría comerlo a menudo', 'No, pero me apetece de vez en cuando', 'No es para nosotros']) {
    await expect(page.getByRole('button', { name: label, exact: true })).toBeVisible()
  }
  await page.getByRole('button', { name: 'A menudo', exact: true }).click()

  await expect(counter).toHaveText('2 de 3')
  await expect(shown.getByRole('heading')).toHaveText('Pollo al horno con patatas')
  await expect(shown.getByText('Lo has dicho tú')).toHaveCount(0)
  await page.getByRole('button', { name: 'No es para nosotros', exact: true }).click()
  await expect(counter).toHaveText('3 de 3')
  // «Deshacer»: back to the previous card, and its new answer is sent again.
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(counter).toHaveText('2 de 3')
  await expect(shown.getByRole('heading')).toHaveText('Pollo al horno con patatas')
  await page.getByRole('button', { name: 'A veces', exact: true }).click()
  await expect(counter).toHaveText('3 de 3')
  // 2026-12-03: the two groups of three, «Mejor en fin de semana» among them.
  await expect(page.getByRole('group', { name: 'Sí, lo cocinamos' })).toBeVisible()
  await expect(page.getByRole('group', { name: 'No lo cocinamos' })).toBeVisible()
  await page.getByRole('button', { name: 'Mejor en fin de semana', exact: true }).click()

  // Then the usual sign-up: channel choice (when WhatsApp is on) or the first question.
  const web = page.getByRole('button', { name: /prefiero la web/i })
  const firstQuestion = page.getByRole('heading', { name: /cuántos coméis en casa/i })
  await expect(web.or(firstQuestion)).toBeVisible({ timeout: 15_000 })

  expect(calls.deck).toEqual([{ text: 'Lentejas, tortilla y pasta los miércoles', source: 'alta' }])
  expect(calls.formats).toEqual([{ formats: ['legumbre', 'huevos'], source: 'alta' }])
  expect(calls.answers).toEqual([
    { recipeId: card(1, true).recipeId, answer: 'often', source: 'alta' },
    { recipeId: card(2, false).recipeId, answer: 'notForUs', source: 'alta' },
    { recipeId: card(2, false).recipeId, answer: 'sometimes', source: 'alta' },
    { recipeId: card(3, false).recipeId, answer: 'weekend', source: 'alta' },
  ])
  expect(calls.dismissed).toBe(0)
  // How long the open question took and whether the microphone was used.
  expect(said).toHaveLength(1)
  expect(said[0]).toMatchObject({ source: 'alta', action: 'siguiente', voice: false, empty: false })
  expect(typeof said[0].seconds).toBe('number')
})

test('sign-up: «Saltar» goes straight on to the questions and closes the /menu card', async ({ page }) => {
  test.setTimeout(60_000)
  await keepSignUpStep(page)
  const calls = await mockRepertoire(page, { cards: [card(1, true)] })
  await registerFreshUser(page, { keepTaste: true })
  await reachIntake(page)
  await page.getByRole('button', { name: 'Saltar', exact: true }).click()
  const web = page.getByRole('button', { name: /prefiero la web/i })
  const firstQuestion = page.getByRole('heading', { name: /cuántos coméis en casa/i })
  await expect(web.or(firstQuestion)).toBeVisible({ timeout: 15_000 })
  expect(calls.deck).toHaveLength(0)
  expect(calls.dismissed).toBe(1)
})

test('/menu: the one-time card «Que tu menú se parezca a tu casa»; «Ahora no» removes it for good', async ({ page }) => {
  test.setTimeout(90_000)
  const calls = await mockRepertoire(page, { cards: [card(1, true)] })
  await registerFreshUser(page)
  // The helpers close the card through the real API; the mocked status says it's still to show.
  await completeOnboarding(page)

  await page.goto('/menu')
  const offer = page.getByTestId('repertoire-offer')
  await expect(offer.getByRole('heading', { name: 'Que tu menú se parezca a tu casa' })).toBeVisible({ timeout: 30_000 })
  await expect(offer.getByText('Cuéntame en una frase qué soléis cocinar y lo tengo en cuenta desde el próximo menú.')).toBeVisible()
  await expect(offer.getByRole('link', { name: 'Contárselo' })).toHaveAttribute('href', '/repertorio')
  await offer.getByRole('button', { name: 'Ahora no' }).click()
  await expect(offer).toHaveCount(0)
  expect(calls.dismissed).toBe(1)

  const status = page.waitForResponse((r) => r.url().includes('/taste/repertoire/status'))
  await page.reload()
  await status
  await page.waitForTimeout(500)
  await expect(page.getByTestId('repertoire-offer')).toHaveCount(0)
})

test('/menu: «Contárselo» → /repertorio → back to the menu with «Listo: tu próximo menú saldrá de vuestros platos»', async ({ page }) => {
  test.setTimeout(90_000)
  const calls = await mockRepertoire(page, { cards: [card(1, true)] })
  await registerFreshUser(page)
  await completeOnboarding(page)

  await page.goto('/menu')
  await page.getByTestId('repertoire-offer').getByRole('link', { name: 'Contárselo' }).click({ timeout: 30_000 })
  await expect(page).toHaveURL(/\/repertorio$/)
  // A full load: after a client navigation the page is mounted twice for a moment (PageTransition).
  await page.goto('/repertorio')
  await expect(page.getByRole('heading', { name: /qué soléis cocinar en casa/i })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole('link', { name: 'Menú' })).toBeVisible()
  await expect(page.getByText('No hace falta que me cuentes alergias ni temas de salud: eso va en tu perfil.')).toBeVisible()
  // Empty is fine («No sé, de todo»).
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByRole('heading', { name: /cómo cocináis entre semana/i })).toBeVisible()
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByRole('heading', { name: /cocináis algo parecido a esto/i })).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'A menudo', exact: true }).click()

  await expect(page).toHaveURL(/\/menu/, { timeout: 15_000 })
  await expect(page.getByTestId('menu-notice').first()).toHaveText('Listo: tu próximo menú saldrá de vuestros platos')
  await expect(page.getByTestId('repertoire-offer')).toHaveCount(0)
  expect(calls.deck).toEqual([{ text: '', source: 'menu' }])
  expect(calls.formats).toEqual([{ formats: [], source: 'menu' }])
  expect(calls.answers).toEqual([{ recipeId: card(1, true).recipeId, answer: 'often', source: 'menu' }])
})
