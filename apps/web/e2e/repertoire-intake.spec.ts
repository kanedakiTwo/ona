/**
 * «Lo que ya cocináis» (specs/taste.md) at 390×844. The
 * `/taste/repertoire/*` routes are mocked with the contract's shapes
 * (`@ona/shared` types/repertoire.ts), so the deck is fixed and no model
 * runs; the rest (sign-up, menu) is the real API.
 *  - sign-up (2026-12-11): after household, how they cook and what they
 *    don't eat, «¿Qué soléis cocinar en casa?» and then the cards «¿Cocináis
 *    algo parecido a esto?» with the named dish first, four answers,
 *    «Deshacer» and «Ya está: hacer mi menú»; the first menu after them;
 *  - a reload on the cards comes back to the cards (the sign-up step is only
 *    stamped as shown when they end);
 *  - «No sé, de todo un poco» goes on to the cards with nothing written;
 *  - /menu: the one-time card, «Ahora no» removes it for good;
 *  - /menu: «Contárselo» → /repertorio → back to /menu with «Listo…».
 */
import { test, expect, type Page } from '@playwright/test'
import { completeOnboarding, registerFreshUser, walkAltaToRestrictions } from './_helpers'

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

/** Counts the sign-up step stamped as shown (`POST /taste/offers` «onboarding»). */
function countStamps(page: Page): { n: number } {
  const stamps = { n: 0 }
  page.on('request', (r) => {
    if (r.method() === 'POST' && /\/taste\/offers$/.test(r.url()) && r.postDataJSON()?.event === 'onboarding') stamps.n++
  })
  return stamps
}

async function reachIntake(page: Page) {
  await page.goto('/onboarding')
  await walkAltaToRestrictions(page)
  // With the cards still to come, «¿Hay algo que no coméis?» is not the last screen.
  await expect(page.getByText('Primeros pasos · 3 de 5')).toBeVisible()
  await page.getByRole('button', { name: /^siguiente$/i }).click()
  await expect(page.getByRole('heading', { name: /qué soléis cocinar en casa/i })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByText('Primeros pasos · 4 de 5')).toBeVisible()
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
})

test('sign-up: what they cook, the cards (named first, four answers), «Deshacer», «Ya está: hacer mi menú», then the menu', async ({ page }) => {
  test.setTimeout(120_000)
  await keepSignUpStep(page)
  const stamps = countStamps(page)
  // The API's order puts an unnamed one first: the web shows the named dish first anyway.
  const calls = await mockRepertoire(page, { cards: [card(2, false), card(1, true), card(3, false)], deckDelayMs: 1500 })
  const said: Array<Record<string, unknown>> = []
  page.on('request', (req) => {
    if (req.method() === 'POST' && req.url().endsWith('/usage/event') && req.postDataJSON()?.name === 'repertoire_said') said.push(req.postDataJSON().props)
  })
  await registerFreshUser(page, { keepTaste: true })
  await reachIntake(page)

  await expect(page.getByText('Cuéntamelo como te salga: los platos que más se repiten y si algún día es distinto.')).toBeVisible()
  await expect(page.getByText('No hace falta que me cuentes alergias ni temas de salud: eso ya lo hemos apuntado antes.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'No sé, de todo un poco' })).toBeVisible()
  const box = page.getByRole('textbox', { name: /qué soléis cocinar en casa/i })
  await box.fill('Lentejas, tortilla y pasta los miércoles')
  await page.getByRole('button', { name: /^siguiente$/i }).click()

  // No dish-type screen any more: straight to the cards.
  await expect(page.getByRole('heading', { name: /cocináis algo parecido a esto/i })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText('Primeros pasos · 5 de 5')).toBeVisible()
  const counter = page.getByTestId('repertoire-counter')
  const shown = page.getByTestId('repertoire-card')
  await expect(counter).toHaveText('1 de 3')
  await expect(shown.getByRole('heading')).toHaveText('Lentejas estofadas')
  await expect(shown.getByText('Lo has dicho tú')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Deshacer' })).toHaveCount(0)
  const answers = page.getByTestId('repertoire-answers').getByRole('button')
  await expect(answers).toHaveText(['A menudo', 'A veces', 'Me apetece probarlo', 'No es para nosotros'])
  await expect(page.getByRole('button', { name: 'Ya está: hacer mi menú' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.getByRole('button', { name: 'A menudo', exact: true }).click()

  await expect(counter).toHaveText('2 de 3')
  await expect(shown.getByRole('heading')).toHaveText('Pollo al horno con patatas')
  await expect(shown.getByText('Lo has dicho tú')).toHaveCount(0)
  await page.getByRole('button', { name: 'No es para nosotros', exact: true }).click()
  await expect(counter).toHaveText('3 de 3')
  // «Deshacer»: back to the previous card, and its new answer is sent again.
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(counter).toHaveText('2 de 3')
  await page.getByRole('button', { name: 'A veces', exact: true }).click()
  await expect(counter).toHaveText('3 de 3')
  expect(stamps.n).toBe(0)
  const onboarding = page.waitForRequest((r) => r.method() === 'POST' && /\/user\/[^/]+\/onboarding$/.test(r.url()))
  await page.getByRole('button', { name: 'Me apetece probarlo', exact: true }).click()

  // The first menu is made only now, with the wait and what was understood.
  const body = JSON.parse((await onboarding).postData() ?? '{}')
  expect(body.cookingNote).toBe('Lentejas, tortilla y pasta los miércoles')
  const wait = page.getByTestId('onboarding-wait')
  await expect(wait).toBeVisible()
  await expect(wait.getByTestId('understood-line')).toContainText(['Lentejas estofadas, a menudo'])
  await wait.getByRole('button', { name: 'Ver mi menú' }).click({ timeout: 60_000 })
  await expect(page).toHaveURL(/\/menu/, { timeout: 30_000 })
  expect(stamps.n).toBe(1)

  expect(calls.deck).toEqual([{ text: 'Lentejas, tortilla y pasta los miércoles', source: 'alta' }])
  expect(calls.formats).toEqual([])
  expect(calls.answers).toEqual([
    { recipeId: card(1, true).recipeId, answer: 'often', source: 'alta' },
    { recipeId: card(2, false).recipeId, answer: 'notForUs', source: 'alta' },
    { recipeId: card(2, false).recipeId, answer: 'sometimes', source: 'alta' },
    { recipeId: card(3, false).recipeId, answer: 'wantSometimes', source: 'alta' },
  ])
  expect(calls.dismissed).toBe(0)
  // How long the open question took and whether the microphone was used.
  expect(said).toHaveLength(1)
  expect(said[0]).toMatchObject({ source: 'alta', action: 'siguiente', voice: false, empty: false })
})

test('sign-up: a reload on the cards comes back to the cards, with what was written; the step is stamped only at the end', async ({ page }) => {
  test.setTimeout(120_000)
  await keepSignUpStep(page)
  const stamps = countStamps(page)
  const calls = await mockRepertoire(page, { cards: [card(1, true), card(2, false), card(3, false)] })
  await registerFreshUser(page, { keepTaste: true })
  await reachIntake(page)
  await page.getByRole('textbox', { name: /qué soléis cocinar en casa/i }).fill('Lentejas los lunes')
  const saved = page.waitForResponse((r) => r.request().method() === 'PUT' && /\/onboarding-draft$/.test(r.url()))
  await page.getByRole('button', { name: /^siguiente$/i }).click()
  expect((await saved).ok()).toBe(true)
  await expect(page.getByTestId('repertoire-counter')).toHaveText('1 de 3', { timeout: 15_000 })
  await page.getByRole('button', { name: 'A veces', exact: true }).click()
  await expect(page.getByTestId('repertoire-counter')).toHaveText('2 de 3')

  await page.reload()

  // Back on the cards (not on the household, not on /menu without them).
  await expect(page).toHaveURL(/\/onboarding/)
  await expect(page.getByRole('heading', { name: /cocináis algo parecido a esto/i })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByText('Primeros pasos · 5 de 5')).toBeVisible()
  expect(calls.deck).toEqual([
    { text: 'Lentejas los lunes', source: 'alta' },
    { text: 'Lentejas los lunes', source: 'alta' },
  ])
  expect(stamps.n).toBe(0)

  // «Ya está: hacer mi menú» before the end: the menu is made and the step stamped.
  await page.getByRole('button', { name: 'A menudo', exact: true }).click()
  await page.getByRole('button', { name: 'Ya está: hacer mi menú' }).click()
  await page.getByTestId('onboarding-wait').getByRole('button', { name: 'Ver mi menú' }).click({ timeout: 60_000 })
  await expect(page).toHaveURL(/\/menu/, { timeout: 30_000 })
  expect(stamps.n).toBe(1)
  // And it doesn't come back.
  await page.goto('/onboarding')
  await expect(page).toHaveURL(/\/menu/, { timeout: 20_000 })
})

test('sign-up: «No sé, de todo un poco» goes on to the cards with nothing written', async ({ page }) => {
  test.setTimeout(90_000)
  await keepSignUpStep(page)
  const calls = await mockRepertoire(page, { cards: [card(1, false)] })
  await registerFreshUser(page, { keepTaste: true })
  await reachIntake(page)
  await page.getByRole('button', { name: 'No sé, de todo un poco' }).click()
  await expect(page.getByRole('heading', { name: /cocináis algo parecido a esto/i })).toBeVisible({ timeout: 15_000 })
  expect(calls.deck).toEqual([{ text: '', source: 'alta' }])
  expect(calls.dismissed).toBe(0)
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
  // Empty is fine («No sé, de todo»). No dish-type screen any more (2026-12-11).
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByRole('heading', { name: /cocináis algo parecido a esto/i })).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'A menudo', exact: true }).click()

  await expect(page).toHaveURL(/\/menu/, { timeout: 15_000 })
  await expect(page.getByTestId('menu-notice').first()).toHaveText('Listo: tu próximo menú saldrá de vuestros platos')
  await expect(page.getByTestId('repertoire-offer')).toHaveCount(0)
  expect(calls.deck).toEqual([{ text: '', source: 'menu' }])
  expect(calls.formats).toEqual([])
  expect(calls.answers).toEqual([{ recipeId: card(1, true).recipeId, answer: 'often', source: 'menu' }])
})
