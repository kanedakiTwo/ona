/**
 * «Primeros pasos» (PRO-07): the first time a new account lands on /menu,
 * five steps over the real screen (2026-12-15, texts approved by Miguel on
 * 2026-12-11), each lighting up the thing it names: the dish on screen
 * («Este es tu menú de la semana»; with nothing today, the menu moves to the
 * next dish and the line names its day), Compra, Recetas and Perfil (the
 * bottom bar on the phone, the left menu on a computer) and Mimo's button.
 * The last button says «Ver mi menú». Over a blank week it doesn't show.
 * Skippable; saved on the account (not the browser), so after skipping and
 * reloading it doesn't come back; finishing or skipping says the step it was
 * on (first_steps_completed / _skipped with `step`, specs/metrics.md).
 * Accounts that predate it never see it: the column defaults to "seen", which
 * is the same state as an account that already skipped it (see
 * apps/api/src/tests/firstStepsPending.test.ts for the rule).
 * Mobile (390×844) and a laptop (1280×800), the browser clock pinned to a weekday.
 * From 768 px step 1 lights up the whole week instead of the dish (PRO-1508,
 * e2e/menu-ipad-week.spec.ts for the iPad).
 */
import { test, expect, type Page } from '@playwright/test'
import { completeOnboarding, menuWithRecipesOn, registerFreshUser } from './_helpers'
import { pinClock } from './_clock'

const API = process.env.API_URL ?? 'http://localhost:8765'

test.use({ timezoneId: 'Europe/Madrid', viewport: { width: 390, height: 844 } })

async function session(page: Page) {
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const userId = await page.evaluate(() => JSON.parse(localStorage.getItem('ona_user') ?? '{}').id as string)
  return { headers: { Authorization: `Bearer ${token}` }, userId }
}

async function firstStepsPending(page: Page): Promise<boolean> {
  const { headers, userId } = await session(page)
  const res = await page.request.get(`${API}/user/${userId}`, { headers })
  expect(res.ok()).toBeTruthy()
  return Boolean((await res.json()).firstStepsPending)
}

/** The spotlight sits on the element of `selector` (+ 6 px on each side). */
async function expectSpotlightOn(page: Page, selector: string) {
  const spotlight = page.getByTestId('first-steps-spotlight')
  await expect(spotlight).toBeVisible({ timeout: 10_000 })
  await expect
    .poll(async () => {
      const s = await spotlight.boundingBox()
      const b = await page.evaluate((sel) => {
        const r = Array.from(document.querySelectorAll(sel))
          .map((el) => el.getBoundingClientRect())
          .find((x) => x.width > 0 && x.height > 0)
        return r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null
      }, selector)
      if (!b || !s) return false
      return (
        Math.abs(s.x + s.width / 2 - (b.x + b.width / 2)) < 3 &&
        Math.abs(s.y + s.height / 2 - (b.y + b.height / 2)) < 3 &&
        Math.abs(s.width - (b.width + 12)) < 3 &&
        Math.abs(s.height - (b.height + 12)) < 3
      )
    })
    .toBe(true)
}

/** A new account with the guide pending, on the pinned day (0 = Monday). */
async function newAccount(page: Page, weekday: number) {
  const day = await pinClock(page, weekday)
  await registerFreshUser(page, { keepFirstSteps: true })
  await completeOnboarding(page, { keepFirstSteps: true })
  return day
}

const MENU_REST =
  'pulsa Empezar a cocinar y te lo cuento paso a paso. Si alguno no te apetece, cámbialo o arrástralo a otro día. También puedes imprimirlo y ponerlo en la nevera.'

/** The five steps: what each one lights up, its title and its line. */
const STEPS = [
  { target: '[data-first-steps="dish"]', title: 'Este es tu menú de la semana', text: `El primer plato es el de hoy: ${MENU_REST}` },
  {
    target: '[data-first-steps="shopping"]',
    title: 'La lista de la compra se hace sola',
    text: 'Sale de tu menú, ordenada por pasillos. Márcala mientras compras o mándasela a quien vaya a comprar.',
  },
  {
    target: '[data-first-steps="recipes"]',
    title: 'Tus recetas también caben',
    text: 'En Recetas está todo el recetario. Sube las tuyas con una foto o un enlace y saldrán en tu menú.',
  },
  {
    target: '[data-first-steps="profile"]',
    title: 'En Perfil, vuestra casa',
    text: 'Termina de contarme cómo coméis: vuestra semana tipo, quién come cada día y lo que no os gusta.',
  },
  {
    target: '[data-testid="mimo-button"]',
    title: 'Este es Mimo',
    text: 'Pídele lo que quieras, escrito o hablado: cámbiame el jueves; los miércoles, una crema.',
  },
]

/** A new account on the pinned day with a dish today, the guide pending, on /menu. */
async function newAccountWithDishToday(page: Page) {
  const { weekStart, dayIdx } = await newAccount(page, 2)
  const { headers, userId } = await session(page)
  const gen = await page.request.post(`${API}/menu/generate`, { headers, data: { userId, weekStart } })
  expect(gen.ok(), `menu/generate ${gen.status()}`).toBeTruthy()
  await menuWithRecipesOn(page, headers, userId, weekStart, [[dayIdx, 'lunch']])
  await page.goto('/menu')
}

/** The card doesn't cover the lit element. */
async function expectCardClearOf(page: Page, selector: string) {
  const card = await page.getByTestId('first-steps').getByRole('dialog').boundingBox()
  const lit = await page.locator(selector).filter({ visible: true }).first().boundingBox()
  expect(card && lit).toBeTruthy()
  const overlapX = Math.min(card!.x + card!.width, lit!.x + lit!.width) - Math.max(card!.x, lit!.x)
  const overlapY = Math.min(card!.y + card!.height, lit!.y + lit!.height) - Math.max(card!.y, lit!.y)
  expect(overlapX <= 0 || overlapY <= 0, 'the card covers what it talks about').toBe(true)
}

test('a new account: five steps, each lighting up what it names; «Ver mi menú» closes it for good', async ({ page }) => {
  test.setTimeout(120_000)
  const { weekStart, dayIdx } = await newAccount(page, 2)
  // With the week still blank the guide doesn't show (it covered «Decir mis alergias»).
  await expect(page.getByTestId('menu-week-range')).toBeVisible({ timeout: 20_000 })
  await page.waitForTimeout(1_500)
  await expect(page.getByTestId('first-steps')).toHaveCount(0)

  const { headers, userId } = await session(page)
  const gen = await page.request.post(`${API}/menu/generate`, { headers, data: { userId, weekStart } })
  expect(gen.ok(), `menu/generate ${gen.status()}`).toBeTruthy()
  await menuWithRecipesOn(page, headers, userId, weekStart, [[dayIdx, 'lunch']])
  await page.goto('/menu')

  const guide = page.getByTestId('first-steps')
  await expect(guide).toBeVisible({ timeout: 20_000 })
  const dialog = guide.getByRole('dialog')
  // The dish lit up in step 1 has its «Empezar a cocinar», the one the line names.
  await expect(page.locator('[data-first-steps="dish"] [data-first-steps="cook"]')).toHaveText(/Empezar a cocinar/)
  for (const [i, s] of STEPS.entries()) {
    await expect(dialog).toContainText(`Primeros pasos · ${i + 1} de 5`)
    await expect(dialog.getByRole('heading')).toHaveText(s.title)
    await expect(dialog.locator('#first-steps-text')).toHaveText(s.text)
    // Nothing asks to tap what the guide covers.
    await expect(dialog).not.toContainText(/Tócalo|Este es el próximo/)
    await expectSpotlightOn(page, s.target)
    await expectCardClearOf(page, s.target)
    if (i < STEPS.length - 1) await dialog.getByRole('button', { name: 'Siguiente' }).click()
  }
  // Mimo's button is on screen under the guide.
  await expect(page.getByTestId('mimo-button')).toBeVisible()

  // «Ver mi menú» → gone, saved on the account, and the request says it was
  // finished on the last step (first_steps_completed, specs/metrics.md).
  const done = page.waitForRequest((r) => r.method() === 'POST' && /\/user\/[^/]+\/first-steps$/.test(r.url()))
  await dialog.getByRole('button', { name: 'Ver mi menú' }).click()
  expect((await done).postDataJSON()).toEqual({ outcome: 'completed', step: 'mimo' })
  await expect(guide).toHaveCount(0)
  await expect.poll(() => firstStepsPending(page)).toBe(false)

  // Reload: the dismissal lives on the account, so it stays gone.
  await page.reload()
  await expect(page.getByTestId('menu-week-range')).toBeVisible({ timeout: 20_000 })
  await page.waitForTimeout(1_500)
  await expect(page.getByTestId('first-steps')).toHaveCount(0)
})

test('«Saltar» on step 3 says where it was left (recetas)', async ({ page }) => {
  test.setTimeout(120_000)
  await newAccountWithDishToday(page)
  const dialog = page.getByTestId('first-steps').getByRole('dialog')
  await expect(dialog).toContainText('1 de 5', { timeout: 20_000 })
  await dialog.getByRole('button', { name: 'Siguiente' }).click()
  await dialog.getByRole('button', { name: 'Siguiente' }).click()
  await expect(dialog.getByRole('heading')).toHaveText('Tus recetas también caben')
  const skipped = page.waitForRequest((r) => r.method() === 'POST' && /\/user\/[^/]+\/first-steps$/.test(r.url()))
  await dialog.getByRole('button', { name: 'Saltar' }).click()
  expect((await skipped).postDataJSON()).toEqual({ outcome: 'skipped', step: 'recetas' })
  await expect(page.getByTestId('first-steps')).toHaveCount(0)
})

test.describe('on a computer (1280×800)', () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false })

  test('step 1 lights up the week; Compra, Recetas and Perfil light up in the left menu, with the card beside them', async ({ page }) => {
    test.setTimeout(120_000)
    await newAccountWithDishToday(page)
    const dialog = page.getByTestId('first-steps').getByRole('dialog')
    await expect(dialog).toContainText('1 de 5', { timeout: 20_000 })
    // From 768 px step 1 lights the whole week up, on top of the menu (PRO-1508).
    await expectSpotlightOn(page, '[data-first-steps="week"]')
    const sidebar = page.getByRole('complementary', { name: 'Navegación principal' })
    for (const s of STEPS.slice(1, 4)) {
      await dialog.getByRole('button', { name: 'Siguiente' }).click()
      await expect(dialog.getByRole('heading')).toHaveText(s.title)
      // The left menu's item, not the phone's bar (hidden here).
      await expect(sidebar.locator(s.target)).toBeVisible()
      await expectSpotlightOn(page, s.target)
      const item = (await sidebar.locator(s.target).boundingBox())!
      const card = (await dialog.boundingBox())!
      expect(card.x).toBeGreaterThan(item.x + item.width)
    }
    await dialog.getByRole('button', { name: 'Siguiente' }).click()
    await expectSpotlightOn(page, '[data-testid="mimo-button"]')
    await expect(dialog.getByRole('button', { name: 'Ver mi menú' })).toBeVisible()
  })
})

test('nothing today (signed up at night): «Hoy» says when the first dish comes, and the guide shows that one, naming its day', async ({ page }) => {
  test.setTimeout(120_000)
  // Wednesday; the menu starts on Thursday.
  const { weekStart } = await newAccount(page, 2)
  const { headers, userId } = await session(page)
  const gen = await page.request.post(`${API}/menu/generate`, { headers, data: { userId, weekStart } })
  expect(gen.ok(), `menu/generate ${gen.status()}`).toBeTruthy()
  const menu = await menuWithRecipesOn(page, headers, userId, weekStart, [[3, 'lunch']])
  for (const day of [0, 1, 2]) {
    for (const meal of Object.keys(menu.days?.[day] ?? {})) {
      const del = await page.request.delete(`${API}/menu/${menu.id}/day/${day}/meal/${meal}`, { headers })
      expect(del.ok(), `empty ${meal} on day ${day}: ${del.status()}`).toBeTruthy()
    }
  }

  await page.goto('/menu')
  const guide = page.getByTestId('first-steps')
  await expect(guide).toBeVisible({ timeout: 20_000 })
  const dialog = guide.getByRole('dialog')
  await expect(dialog.getByRole('heading')).toHaveText('Este es tu menú de la semana')
  // The menu moved to Thursday, the next dish, lights it up, and the line names its day.
  await expect(dialog.locator('#first-steps-text')).toHaveText(`El primer plato es el del jueves: ${MENU_REST}`)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/jueves/i)
  await expectSpotlightOn(page, '[data-first-steps="dish"]')
  const skipped = page.waitForRequest((r) => r.method() === 'POST' && /\/user\/[^/]+\/first-steps$/.test(r.url()))
  await dialog.getByRole('button', { name: 'Saltar' }).click()
  // Where it was left (first_steps_skipped, specs/metrics.md).
  expect((await skipped).postDataJSON()).toEqual({ outcome: 'skipped', step: 'menu' })
  await expect(guide).toHaveCount(0)

  // Back on «Hoy» (no `?day=`): one plain line over «Añadir comida», and it takes you there.
  await page.goto('/menu')
  const line = page.getByTestId('today-empty')
  await expect(line).toBeVisible({ timeout: 20_000 })
  await expect(line).toHaveText('Hoy no hay nada que cocinar. Tu primer plato es mañana.')
  // `exact`: the empty «Comida» row is also a button («Añadir comida al miércoles»).
  const add = page.getByRole('button', { name: 'Añadir comida', exact: true })
  expect((await line.boundingBox())!.y).toBeLessThan((await add.boundingBox())!.y)
  await line.getByRole('button', { name: 'Tu primer plato es mañana.' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/jueves/i)
  await expect(page.locator('[data-first-steps="cook"]').first()).toBeVisible()
  await expect(page.getByTestId('today-empty')).toHaveCount(0)

  // A day the household doesn't cook («Este día no cocino»): no line.
  const skip = await page.request.post(`${API}/menu/${menu.id}/day/2/skip`, { headers })
  expect(skip.ok(), `skip ${skip.status()}`).toBeTruthy()
  await page.goto('/menu')
  await expect(page.getByRole('button', { name: 'Volver a cocinar este día' })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('today-empty')).toHaveCount(0)
})

test('PRO-1364: with the week blank the guide waits, and «Decir mis alergias» answers the first tap', async ({ page }) => {
  test.setTimeout(90_000)
  // The newcomer (hogares de prueba, 2026-11-30): a new account, no allergies said, a blank week.
  await registerFreshUser(page, { keepFirstSteps: true })
  await completeOnboarding(page, { keepFirstSteps: true })
  await expect(page).toHaveURL(/\/menu/)

  const notice = page.getByTestId('household-allergies-notice')
  await expect(notice).toBeVisible({ timeout: 20_000 })
  await page.waitForTimeout(1_500)
  await expect(page.getByTestId('first-steps')).toHaveCount(0)
  // Still pending: it shows over the first menu.
  expect(await firstStepsPending(page)).toBe(true)

  // No `force`: Playwright fails if anything intercepts the tap.
  await notice.getByRole('link', { name: 'Decir mis alergias' }).click({ timeout: 5_000 })
  await expect(page).toHaveURL(/\/profile\/casa\/alergias/)
})

test('an account that is not new (guide already marked as seen) never sees it', async ({ page }) => {
  test.setTimeout(60_000)
  // Default helpers: the account is in the same state as one created before
  // the guide existed (first_steps_pending = false).
  await registerFreshUser(page)
  await completeOnboarding(page)
  expect(await firstStepsPending(page)).toBe(false)

  await expect(page.getByTestId('menu-week-range')).toBeVisible({ timeout: 20_000 })
  await page.waitForTimeout(1_500)
  await expect(page.getByTestId('first-steps')).toHaveCount(0)
})
