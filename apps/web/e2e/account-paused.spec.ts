/**
 * PRO-385 (D-158, specs/billing.md): a trial that ended without a plan is on
 * Gratis «lo haces tú», at 390×844. It generates its week, sees «Estás en el
 * plan Gratis», and Mimo's panel says Mimo rests, with «Elegir plan». Gratis
 * only exists from launch day (2026-12-15), so the real API says `beta`
 * today: the spec answers `GET /billing` as the API does after the trial (the
 * rule and the API guards are tested in apps/api/src/tests/planGratis.test.ts).
 * PRO-1569: on Gratis, Mimo's panel (menu, recipe, cook mode) offers nothing
 * Mimo won't answer: no «Soy Mimo…», suggestions, «Escribe o habla» or hands-free,
 * only the notice and «Elegir plan»; and the tour skips «Este es Mimo».
 */

import { test, expect, type Page } from '@playwright/test'
import { completeOnboarding, menuWithRecipesOn, registerFreshUser } from './_helpers'
import { madridMondayIn, pinClock } from './_clock'

const API = process.env.API_URL ?? 'http://localhost:8765'

type Access = {
  state: 'beta' | 'trial' | 'gratis' | 'subscribed'
  trialDays?: number
  trialEndsAt: string
  trialLastDay: string
  daysLeft: number | null
}

async function billingAs(page: Page, access: Access) {
  await page.route(/\/billing$/, (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({
          json: {
            enabled: true,
            beta: false,
            launchDate: '2026-12-15',
            canManage: true,
            firstChargeAt: '2027-02-16T11:00:00.000Z',
            access,
            subscription: null,
          },
        })
      : route.continue(),
  )
}

const GRATIS: Access = { state: 'gratis', trialEndsAt: '2027-01-24T23:00:00.000Z', trialLastDay: '2027-01-24', daysLeft: null }

/** PRO-1569: Mimo's panel on Gratis is only the notice and «Elegir plan», with nothing to ask. */
async function expectMimoResting(page: Page) {
  await page.getByTestId('mimo-button').click()
  const panel = page.getByTestId('mimo-panel')
  await expect(panel.getByTestId('plan-gratis')).toContainText('En el plan Gratis, Mimo descansa.')
  await expect(panel.getByTestId('plan-gratis-cta')).toHaveText('Elegir plan')
  await expect(panel.getByTestId('mimo-input')).toHaveCount(0)
  await expect(panel.getByTestId('mimo-status')).toHaveCount(0)
  await expect(panel.getByTestId('mimo-handsfree')).toHaveCount(0)
  await expect(panel).not.toContainText('Pregúntame lo que quieras')
  for (const chip of ['¿Qué cenamos hoy?', 'Cambia la cena del jueves', 'Hazme el menú de la semana', 'Adáptala para 4 personas', 'Ponla en el menú del jueves', 'Siguiente paso']) {
    await expect(panel.getByRole('button', { name: chip })).toHaveCount(0)
  }
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
}

test('trial over: «Estás en el plan Gratis» on /menu, Mimo rests, «Elegir plan» opens the plans', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)

  await billingAs(page, GRATIS)
  await page.goto('/menu')
  const card = page.getByTestId('plan-gratis').first()
  await expect(card).toBeVisible({ timeout: 15_000 })
  await expect(card).toContainText('Estás en el plan Gratis')
  await expect(card).toContainText('no se borra nada')

  // Mimo: no composer, «Mimo descansa» and the plans.
  await page.getByTestId('mimo-button').click()
  await expect(page.getByTestId('mimo-input')).toHaveCount(0)
  const panel = page.getByTestId('mimo-panel').getByTestId('plan-gratis')
  await expect(panel).toContainText('En el plan Gratis, Mimo descansa. Con Esencial vuelve a haceros la semana él solo.')
  await expect(panel.getByTestId('plan-gratis-cta')).toHaveText('Elegir plan')
  await page.keyboard.press('Escape')

  await card.getByTestId('plan-gratis-cta').click()
  await expect(page).toHaveURL(/\/profile\/suscripcion/)
  await expect(page.getByTestId('subscription-gratis')).toContainText('Estás en el plan Gratis')
  // Choosing a plan: the paid plans and the pay button.
  await expect(page.getByTestId('subscribe-cta')).toHaveText(/Suscribirme a Esencial · pago el 16 de febrero/)
  // Legal's pre-contract line right above the button (launch review E-153 §B1).
  const legal = page.getByTestId('subscribe-legal')
  await expect(legal).toHaveText(
    'Al suscribirte aceptas los Términos y la Privacidad. No hay permanencia: cancelas cuando quieras desde Perfil → Suscripción, sin llamar y sin dar motivos. Tienes 14 días para desistir sin dar razones y, como no se cobra nada hasta el 16 de febrero de 2027, cancelar antes no te cuesta nada.',
  )
  await expect(legal.getByRole('link', { name: 'Términos' })).toHaveAttribute('href', '/terminos')
  await expect(legal.getByRole('link', { name: 'Privacidad' })).toHaveAttribute('href', '/privacidad')
})

test('Gratis (PRO-1569): Mimo offers nothing on the menu, the recipe or cook mode', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)
  await billingAs(page, GRATIS)

  await page.goto('/menu')
  await expect(page.getByTestId('plan-gratis').first()).toBeVisible({ timeout: 15_000 })
  await expectMimoResting(page)

  await page.goto('/recipes')
  const card = page.getByRole('main').locator('a[href^="/recipes/"]:not([href="/recipes/new"]):not([href="/recipes/mias"]):not([href="/recipes/recetarios"])').first()
  await expect(card).toBeVisible({ timeout: 10_000 })
  await Promise.all([page.waitForURL(/\/recipes\/[a-z0-9-]+-[0-9a-f]{8}(\?|$)/), card.click()])
  await expect(page.getByTestId('recipe-action-bar')).toBeVisible({ timeout: 10_000 })
  await expectMimoResting(page)

  await Promise.all([
    page.waitForURL(/\/cook(\?|$)/),
    page.getByTestId('recipe-action-bar').getByRole('link', { name: /^empezar a cocinar$/i }).click(),
  ])
  await expect(page.getByTestId('mimo-button')).toBeVisible({ timeout: 10_000 })
  await expect(page.getByTestId('cook-handsfree')).toHaveCount(0)
  await expect(page.getByText('Mimo, manos libres')).toHaveCount(0)
  await expectMimoResting(page)
})

// The browser clock pinned to a weekday in Madrid, as first-steps.spec.ts.
test.describe(() => {
  test.use({ timezoneId: 'Europe/Madrid' })

  test('Gratis (PRO-1569): the first-steps tour has four steps, without «Este es Mimo»', async ({ page }) => {
    test.setTimeout(120_000)
    await page.setViewportSize({ width: 390, height: 844 })
    const { weekStart, dayIdx } = await pinClock(page, 2)
    await registerFreshUser(page, { keepFirstSteps: true })
    await completeOnboarding(page, { keepFirstSteps: true })
    await billingAs(page, GRATIS)
    const token = await page.evaluate(() => localStorage.getItem('ona_token'))
    const userId = await page.evaluate(() => JSON.parse(localStorage.getItem('ona_user') ?? '{}').id as string)
    const headers = { Authorization: `Bearer ${token}` }
    const gen = await page.request.post(`${API}/menu/generate`, { headers, data: { userId, weekStart } })
    expect(gen.ok(), `menu/generate ${gen.status()}`).toBeTruthy()
    await menuWithRecipesOn(page, headers, userId, weekStart, [[dayIdx, 'lunch']])
    await page.goto('/menu')

    const dialog = page.getByTestId('first-steps').getByRole('dialog')
    await expect(dialog).toBeVisible({ timeout: 20_000 })
    for (let i = 1; i <= 4; i++) {
      await expect(dialog).toContainText(`Primeros pasos · ${i} de 4`)
      await expect(dialog).not.toContainText('Este es Mimo')
      await dialog.getByRole('button', { name: i === 4 ? 'Ver mi menú' : 'Siguiente' }).click()
    }
    await expect(page.getByTestId('first-steps')).toHaveCount(0)
  })
})

test('trial over: the account still generates its week from the web', async ({ page }) => {
  // Same flow as week-plan-questions.spec.ts («skipping the questions generates the week»).
  test.setTimeout(90_000)
  await registerFreshUser(page)
  await completeOnboarding(page)
  await billingAs(page, GRATIS)
  // Two weeks ahead: never generated by the sign-up, so it's blank.
  await page.goto(`/menu?week=${madridMondayIn(2)}`)
  await expect(page.getByRole('button', { name: 'Hacer mi menú' })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('plan-gratis').first()).toBeVisible()

  await Promise.all([
    page.waitForRequest((r) => r.url().endsWith('/menu/generate') && r.method() === 'POST' && !r.postDataJSON()?.empty),
    page.getByRole('button', { name: 'Hacer mi menú' }).click(),
  ])
  // Generated: the blank-week button is gone (a 402 would leave it there).
  await expect(page.getByRole('button', { name: 'Hacer mi menú' })).toHaveCount(0, { timeout: 30_000 })
})

test('two days left: /menu warns once, with the last day and what Gratis keeps', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)

  await billingAs(page, { state: 'trial', trialEndsAt: '2027-01-24T23:00:00.000Z', trialLastDay: '2027-01-24', daysLeft: 2 })
  await page.goto('/menu')
  const notice = page.getByTestId('trial-ending')
  await expect(notice).toBeVisible({ timeout: 15_000 })
  await expect(notice).toContainText('Te quedan 2 días de prueba')
  await expect(notice).toContainText('hasta el 24 de enero')
  await expect(notice).toContainText('pasas al plan Gratis')
  await expect(page.getByTestId('plan-gratis')).toHaveCount(0)
})

test('a creator link (PRO-353): Suscripción says the trial is 28 days, with its own last day', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)

  await billingAs(page, { state: 'trial', trialDays: 28, trialEndsAt: '2027-02-07T23:00:00.000Z', trialLastDay: '2027-02-07', daysLeft: 20 })
  await page.goto('/profile/suscripcion')
  await expect(page.getByTestId('subscription-trial')).toHaveText('Estás en tu prueba de 28 días: dura hasta el 7 de febrero, incluido.', { timeout: 15_000 })
})
