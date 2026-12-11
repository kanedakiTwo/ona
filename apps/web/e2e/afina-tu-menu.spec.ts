/**
 * «Afina tu menú» (PRO-146, specs/taste.md) at 390×844. The sign-up's
 * cards are the repertoire intake since D-1037 (`repertoire-intake.spec.ts`).
 *  - an account onboarded without it sees «Novedad» once and, after
 *    «Ahora no», the card above the menu until its own «Ahora no»;
 *  - /afinar: dragging a card right is «Me apetece»;
 *  - /afinar (PRO-200): the counter counts the batch («3 de 10»), the
 *    buttons say what they do, and after 10 the summary of the session with
 *    «Seguir con 10 más».
 */
import { test, expect, type Page } from '@playwright/test'
import { completeOnboarding, registerFreshUser } from './_helpers'
import { madridWeekStart } from './_clock'

const API_URL = process.env.API_URL ?? 'http://localhost:8765'

async function auth(page: Page) {
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  return { Authorization: `Bearer ${token}` }
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
})

test('an account onboarded without it: «Novedad» once, then the card until «Ahora no»', async ({ page }) => {
  test.setTimeout(90_000)
  // An account from before PRO-146: the sign-up page it lands on must not
  // stamp the sign-up step (it would, as soon as it renders).
  await page.route(/\/taste\/offers$/, (route) =>
    route.request().postDataJSON()?.event === 'onboarding'
      ? route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' })
      : route.continue(),
  )
  // D-1037: with the repertoire done, «Novedad» is not held back by its card.
  await page.route(/\/taste\/repertoire\/status$/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ done: true, dismissed: false, formats: [] }) }),
  )
  await registerFreshUser(page, { keepTaste: true, keepFirstSteps: true })
  await completeOnboarding(page, { keepTaste: true, keepFirstSteps: true })
  // A week with dishes: the guide doesn't show over a blank week (reenfoque, 2026-12-11).
  const userId = await page.evaluate(() => JSON.parse(localStorage.getItem('ona_user') ?? '{}').id as string)
  const gen = await page.request.post(`${API_URL}/menu/generate`, { headers: await auth(page), data: { userId, weekStart: madridWeekStart() } })
  expect(gen.ok(), `menu/generate ${gen.status()}`).toBeTruthy()
  await page.goto('/menu')

  const intro = page.getByTestId('taste-intro')
  await expect(intro).toBeVisible({ timeout: 20_000 })
  // The first-steps guide never shows on top of «Novedad»; it comes after.
  await page.waitForTimeout(1500)
  await expect(page.getByText(/primeros pasos/i)).toHaveCount(0)
  await expect(intro.getByRole('heading', { name: /afina tu menú en un minuto/i })).toBeVisible()
  await intro.getByRole('button', { name: 'Ahora no' }).click()
  await expect(intro).toHaveCount(0)
  await expect(page.getByText(/primeros pasos/i).first()).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Saltar', exact: true }).click()

  const offer = page.getByTestId('taste-card-offer')
  await expect(offer).toBeVisible({ timeout: 15_000 })
  await page.reload()
  await expect(offer).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('taste-intro')).toHaveCount(0)
  await offer.getByRole('button', { name: 'Ahora no' }).click()
  await expect(offer).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('taste-card-offer')).toHaveCount(0)
})

test('/afinar: dragging the card to the right is «Me apetece»', async ({ page }) => {
  test.setTimeout(60_000)
  await registerFreshUser(page)
  await completeOnboarding(page)
  await page.goto('/afinar')
  await page.getByRole('button', { name: 'Empezar' }).click()
  const card = page.getByTestId('taste-card')
  await expect(card).toBeVisible({ timeout: 15_000 })
  const first = (await card.getByRole('heading').textContent())!.trim()
  const box = (await card.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2, { steps: 5 })
  await expect(card.getByText('ME APETECE')).toHaveCSS('opacity', /^(0\.[3-9]\d*|1)$/)
  await page.mouse.move(box.x + box.width / 2 + 180, box.y + box.height / 2, { steps: 5 })
  await page.mouse.up()
  await expect(card.getByRole('heading')).not.toHaveText(first, { timeout: 10_000 })

  await page.getByRole('button', { name: 'Ya está por hoy' }).click()
  await expect(page.getByRole('heading', { name: /tu menú ya te conoce un poco más/i })).toBeVisible()
  await expect(page.getByText(first)).toBeVisible()

  const verdicts = (await (await page.request.get(`${API_URL}/taste/verdicts`, { headers: await auth(page) })).json()).verdicts
  expect(verdicts).toEqual([expect.objectContaining({ name: first, verdict: 'like' })])
})

test('/afinar: swiping up with a thumb that drifts left is «Me encanta», not «No para mí» (2026-10-22)', async ({ page }) => {
  test.setTimeout(60_000)
  await registerFreshUser(page)
  await completeOnboarding(page)
  await page.goto('/afinar')
  await page.getByRole('button', { name: 'Empezar' }).click()
  const card = page.getByTestId('taste-card')
  await expect(card).toBeVisible({ timeout: 15_000 })
  const first = (await card.getByRole('heading').textContent())!.trim()
  const box = (await card.boundingBox())!
  const cx = box.x + box.width / 2
  const cy = box.y + box.height / 2
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx - 70, cy - 120, { steps: 5 })
  await expect(card.getByText('NO PARA MÍ')).toHaveCSS('opacity', '0')
  await page.mouse.move(cx - 130, cy - 210, { steps: 5 })
  await page.mouse.up()
  await expect(card.getByRole('heading')).not.toHaveText(first, { timeout: 10_000 })

  const verdicts = (await (await page.request.get(`${API_URL}/taste/verdicts`, { headers: await auth(page) })).json()).verdicts
  expect(verdicts).toEqual([expect.objectContaining({ name: first, verdict: 'love' })])
})

test('/afinar: «3 de 10», buttons with words, «Si sale, vale» goes on, and the summary after 10 (PRO-200)', async ({ page }) => {
  test.setTimeout(90_000)
  await registerFreshUser(page)
  await completeOnboarding(page)
  await page.goto('/afinar?empezar=1')
  const card = page.getByTestId('taste-card')
  const counter = page.getByTestId('taste-counter')
  await expect(card).toBeVisible({ timeout: 15_000 })
  // ✕ ♥ ✓ say what they do.
  for (const word of ['No', 'Me encanta', 'Me apetece']) await expect(page.getByText(word, { exact: true })).toBeVisible()

  const liked: string[] = []
  for (let i = 1; i <= 10; i++) {
    await expect(counter).toHaveText(`${i} de 10`, { timeout: 15_000 })
    const name = (await card.getByRole('heading').textContent())!.trim()
    if (i % 2) liked.push(name)
    // «Si sale, vale» and «No la conozco» go on to the next card, never out
    // of the questionnaire (2026-10-22: «saltar» read as leaving it).
    await page.getByRole('button', { name: i % 2 ? 'Me apetece' : i % 4 === 0 ? 'Si sale, vale' : 'No la conozco' }).click()
  }
  const answered = (await (await page.request.get(`${API_URL}/taste/verdicts`, { headers: await auth(page) })).json()).verdicts as Array<{ verdict: string }>
  expect(answered.filter((v) => v.verdict === 'skip')).toHaveLength(5)
  // The batch ends in the summary, with what was rated in this session.
  await expect(page.getByRole('heading', { name: /tu menú ya te conoce un poco más/i })).toBeVisible({ timeout: 15_000 })
  const summary = page.getByTestId('taste-summary')
  for (const name of liked) await expect(summary).toContainText(name)
  await expect(summary).not.toContainText('Ninguna por ahora')
  await expect(page.getByText('No volverán a salir')).toHaveCount(0)

  await page.getByRole('button', { name: 'Seguir con 10 más' }).click()
  await expect(counter).toHaveText('1 de 10', { timeout: 15_000 })
})
