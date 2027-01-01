/**
 * The landing after Miguel's walk-through as a new user (2026-12-11), on a
 * phone (390×844): the value line under the headline, the hero's six-message
 * stories (crema de calabaza first, with its label), «Tres pasos. Y luego,
 * solo cocinar.», and the week board that replaced the comparison with the
 * calorie apps (specs/design-system.md → landing).
 */

import { test, expect } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 } })

const SUBTITLE =
  'Cada semana, Mimoia te deja pensado qué coméis cada día y hecha la lista de la compra, con platos sencillos de los que ya hacéis en casa. Menos pensar, menos tiempo en la cocina y menos comida a la basura.'

test('landing: the new value line, the label of the crema, the three steps and the week board', async ({ page }) => {
  await page.goto('/')

  await expect(page.getByTestId('hero-subtitle')).toHaveText(SUBTITLE, { timeout: 15_000 })
  // The main button stays on the first screen of a phone.
  const cta = await page.getByTestId('hero-cta').boundingBox()
  expect(cta, 'the hero button is on the page').not.toBeNull()
  expect(cta!.y + cta!.height).toBeLessThanOrEqual(844)

  await expect(page.getByTestId('hero-rotulo')).toHaveText(
    'Esta noche cenáis: Crema de calabaza · Mañana: Tortilla de patatas',
  )
  await expect(page.getByTestId('hero-pase-mimo')).toHaveText('Ya tienes pensada la semana que viene.')

  await expect(page.getByRole('heading', { name: /Tres pasos\.\s*Y luego, solo cocinar\./ })).toBeAttached()
  await expect(page.getByText('Le cuentas a Mimoia cómo sois en casa una vez, y ella se encarga del resto.', { exact: true })).toBeAttached()

  const board = page.getByTestId('week-board')
  await board.scrollIntoViewIfNeeded()
  await expect(board.getByRole('heading', { name: 'Una pechuga a la plancha también cuenta.' })).toBeVisible()
  await expect(board.getByTestId('week-day')).toHaveCount(7)
  await expect(board.getByTestId('week-day').first()).toContainText('Pechugas de pollo a la plancha con ajitos')
  for (const note of [
    'los miércoles, siempre una crema',
    'ninguno pasa de 20 minutos de trabajo',
    'martes y jueves cenáis solo dos',
    'este ya lo hacíais: nos lo dijiste al empezar',
    'este dijiste que te apetecía probarlo',
  ]) {
    await expect(board.getByTestId('week-note').filter({ hasText: note }).first()).toBeAttached()
  }
  await expect(board.getByText('Legumbre').first()).toBeVisible()
  await expect(board.getByText('Pescado').first()).toBeVisible()
  await expect(board.getByTestId('week-promises')).toContainText(
    /No pensar la cena\s*·\s*Menos tiempo\s*·\s*Sano y variado\s*·\s*Tirar menos\s*·\s*Recetas a vuestra medida/,
  )
  // Nothing on the page is wider than the phone.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  // The manifesto below is warm black, not a second green band.
  const manifestoBg = await page.locator('#manifiesto').evaluate((el) => getComputedStyle(el).backgroundColor)
  expect(manifestoBg).toBe('rgb(26, 22, 18)')

  for (const old of [
    'Una pechuga a la plancha también cuenta. Mimoia os piensa',
    'Y luego, casi nada',
    'Lo contrario de esas apps',
    'Mimoia no es una app de',
    'MyFitnessPal',
    'Crema de calabaza y tortilla',
  ]) {
    await expect(page.locator('body')).not.toContainText(old)
  }
})

test('the stories move on by themselves and stop when tapped', async ({ page }) => {
  await page.goto('/')
  const pase = page.getByTestId('hero-pase')
  await expect(pase).toHaveAttribute('data-active', '0', { timeout: 15_000 })
  await expect(pase.getByRole('button', { name: /^Mensaje \d de 6$/ })).toHaveCount(6)

  // About four seconds a message.
  await expect(pase).toHaveAttribute('data-active', '1', { timeout: 7_000 })
  await expect(page.getByTestId('hero-pase-mimo')).toHaveText('Aquí tienes la compra de la semana, por pasillos.')

  await page.getByTestId('hero-pase-tap').click()
  await expect(pase).toHaveAttribute('data-paused', 'true')
  const stopped = await pase.getAttribute('data-active')
  await page.waitForTimeout(5_000)
  await expect(pase).toHaveAttribute('data-active', stopped!)

  // A second tap goes on.
  await page.getByTestId('hero-pase-tap').click()
  await expect(pase).toHaveAttribute('data-paused', 'false')
  await expect(pase).not.toHaveAttribute('data-active', stopped!, { timeout: 7_000 })

  // A bar jumps to its message and holds it.
  await pase.getByRole('button', { name: 'Mensaje 6 de 6' }).click()
  await expect(page.getByTestId('hero-pase-mimo')).toHaveText('Tu receta ya está en tu recetario.')
  await expect(pase).toHaveAttribute('data-paused', 'true')
})

test('reduced motion: the stories never move by themselves; a tap shows the next one', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const pase = page.getByTestId('hero-pase')
  await expect(pase).toHaveAttribute('data-active', '0', { timeout: 15_000 })
  await page.waitForTimeout(5_000)
  await expect(pase).toHaveAttribute('data-active', '0')
  await page.getByTestId('hero-pase-tap').click()
  await expect(pase).toHaveAttribute('data-active', '1')
})

test('the allergy message swaps to a dish with no egg and the label line sits under the frame (Legal, 2026-12-15)', async ({ page }) => {
  await page.goto('/')
  const pase = page.getByTestId('hero-pase')
  await expect(pase).toHaveAttribute('data-active', '0', { timeout: 15_000 })
  await pase.getByRole('button', { name: 'Mensaje 4 de 6' }).click()
  await expect(page.getByTestId('hero-pase-mimo')).toHaveText('Apuntado, y cambiado el plato.')
  const body = page.getByTestId('hero-pase-body')
  await expect(body).toContainText('Merluza a la gallega')
  await expect(body).not.toContainText('Bacalao con tomate')
  await expect(page.getByTestId('hero-pase-alergias')).toHaveText('Con alergias, revisa siempre las etiquetas de lo que compras.')
})

test('the shopping and Monday messages show the vegetables and the chicken, and the closing line asks the dinner question (Miguel, 2026-12-16)', async ({ page }) => {
  await page.goto('/')
  const pase = page.getByTestId('hero-pase')
  await expect(pase).toHaveAttribute('data-active', '0', { timeout: 15_000 })

  await pase.getByRole('button', { name: 'Mensaje 2 de 6' }).click()
  await expect(page.getByTestId('hero-pase-mimo')).toHaveText('Aquí tienes la compra de la semana, por pasillos.')
  await expect(page.getByTestId('hero-pase-body')).toContainText('Contramuslos de pollo · 8')
  await expect(page.getByTestId('hero-pase-body')).not.toContainText('Merluza · 4 lomos')
  await expect(page.getByRole('img', { name: 'Verduras frescas en la frutería del barrio' })).toBeAttached()

  await pase.getByRole('button', { name: 'Mensaje 3 de 6' }).click()
  await expect(page.getByTestId('hero-pase-mimo')).toHaveText('Saca el pollo del congelador para esta noche.')
  await expect(page.getByRole('img', { name: 'Contramuslos de pollo guisados' })).toBeAttached()

  const closing = page.getByTestId('final-headline')
  await closing.scrollIntoViewIfNeeded()
  await expect(closing).toHaveText(/Se acabó el\s*“hmm… ¿y hoy\s*qué cenamos\?”/)
  await expect(page.locator('body')).not.toContainText('Saca la merluza del congelador')
  await expect(page.locator('body')).not.toContainText('Las siguientes, también')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})
