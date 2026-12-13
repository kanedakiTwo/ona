/**
 * PRO-138: the onboarding asks, in one tap, how the user likes to cook on
 * weekdays (total time vs hands-on time) with an optional free field below.
 * Since 2026-12-11 it is on the same screen as how they organise («¿Cómo
 * cocináis en casa?»): one question on top, both answers marked, so the web
 * sign-up has one screen less before the first menu.
 * The answer is stored as `time_available` in the memory and shows in
 * «Lo que recuerdo de ti». At 390×844 (iPhone 14).
 */
import { test, expect } from '@playwright/test'
import { answerShopper, registerFreshUser } from './_helpers'

test.use({ viewport: { width: 390, height: 844 } })

test('weekday cooking question + «tu caso» field → time limits in the memory', async ({ page }) => {
  test.setTimeout(90_000)
  await registerFreshUser(page)
  await page.goto('/onboarding')
  // If WhatsApp is available the first screen offers the channel: stay on the web.
  const web = page.getByRole('button', { name: /prefiero la web/i })
  const household = page.getByRole('heading', { name: /cuántos coméis en casa/i })
  await expect(web.or(household)).toBeVisible({ timeout: 15_000 })
  if (await web.isVisible()) await web.click()

  const next = page.getByRole('button', { name: /siguiente/i })
  await next.click()
  await answerShopper(page) // PRO-383: two adults (the default)
  // «¿Cómo cocináis en casa?» (PRO-217): how they organise and the weekday time, one screen.
  await expect(page.getByRole('heading', { name: /cómo cocináis en casa/i })).toBeVisible()
  await expect(page.getByText('Primeros pasos · 3 de 4')).toBeVisible()
  await page.getByRole('button', { name: /^cocino cada día/i }).click()
  // «Lo mínimo» comes marked (reenfoque, 2026-12-11), so the step can go on as it is.
  await expect(page.getByRole('button', { name: /^lo mínimo/i })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('Y el fin de semana, igual de sencillo.')).toBeVisible()
  await expect(next).toBeEnabled()
  for (const label of [/^lo mínimo/i, /^rápido/i, /^poco rato de trabajo/i, /^sin prisa/i]) {
    await expect(page.getByRole('button', { name: label })).toBeVisible()
  }
  const note = page.getByLabel(/algo más\? cuéntanos tu caso/i)
  await expect(note).toBeVisible()
  await expect(note).toHaveAttribute('placeholder', /pasta los miércoles/)
  await page.getByRole('button', { name: /^poco rato de trabajo/i }).click()
  await expect(page.getByRole('button', { name: /^poco rato de trabajo/i })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: /^lo mínimo/i })).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByText('El fin de semana, sin prisa.')).toBeVisible()
  await note.fill('teletrabajo y puedo dejar algo al fuego')
  // Nothing spills sideways on a phone.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  const onboarding = page.waitForRequest((r) => r.method() === 'POST' && /\/user\/[^/]+\/onboarding$/.test(r.url()))
  await next.click()
  await page.getByRole('button', { name: /empezar/i }).click() // no restrictions

  const body = JSON.parse((await onboarding).postData() ?? '{}')
  expect(body.weekdayCooking).toBe('poco_trabajo')
  expect(body.cookingNote).toBe('teletrabajo y puedo dejar algo al fuego')
  await expect(page).toHaveURL(/\/menu/, { timeout: 30_000 })

  // «Lo que recuerdo de ti»: weekdays with 20 minutes of work.
  await page.goto('/profile/memoria')
  await expect(page.getByText(/lunes: 20 min de trabajo/)).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText(/viernes: 20 min de trabajo/)).toBeVisible()
  await expect(page.getByText(/sabado:/)).toHaveCount(0)
})

/**
 * Reenfoque (2026-12-10): «Lo mínimo · Cosas sencillas: veinte minutos y a la
 * mesa», the first answer and, since 2026-12-11, already marked: 20 minutes
 * of work the seven days, weekend included, and the first menu comes out
 * without touching the question.
 */
test('one screen with «Lo mínimo» and «Cocino cada día» marked → only «Siguiente», 20 min of work every day and the first menu', async ({ page }) => {
  test.setTimeout(90_000)
  await registerFreshUser(page)
  await page.goto('/onboarding')
  const web = page.getByRole('button', { name: /prefiero la web/i })
  const household = page.getByRole('heading', { name: /cuántos coméis en casa/i })
  await expect(web.or(household)).toBeVisible({ timeout: 15_000 })
  if (await web.isVisible()) await web.click()

  const next = page.getByRole('button', { name: /siguiente/i })
  await next.click()
  await answerShopper(page)
  // ONE screen for how they cook (2026-12-11): one question on top, both answers
  // already marked, freezing unanswered. Whoever doesn't want to think taps «Siguiente».
  await expect(page.getByRole('heading', { name: /cómo cocináis en casa/i })).toBeVisible()
  await expect(page.getByRole('heading', { name: /entre semana/i })).toHaveCount(0)
  await expect(page.getByText('Primeros pasos · 3 de 4')).toBeVisible()
  await expect(page.getByTestId('onboarding-cooking-style').getByRole('button', { name: /^cocino cada día/i })).toHaveAttribute('aria-pressed', 'true')
  for (const b of await page.getByTestId('onboarding-freeze').getByRole('button').all()) await expect(b).toHaveAttribute('aria-pressed', 'false')
  const options = page.getByRole('button', { name: /^(lo mínimo|rápido|poco rato de trabajo|sin prisa)/i })
  await expect(options.first()).toHaveAccessibleName(/^lo mínimo/i)
  const minimal = page.getByRole('button', { name: /^lo mínimo/i })
  await expect(minimal).toContainText('Cosas sencillas: veinte minutos y a la mesa')
  // Marked from the start: no tap needed.
  await expect(minimal).toHaveAttribute('aria-pressed', 'true')
  await expect(next).toBeEnabled()
  // Not «sin prisa» at the weekend with this one.
  await expect(page.getByText('Y el fin de semana, igual de sencillo.')).toBeVisible()
  await expect(page.getByText('El fin de semana, sin prisa.')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  const onboarding = page.waitForRequest((r) => r.method() === 'POST' && /\/user\/[^/]+\/onboarding$/.test(r.url()))
  await next.click()
  // The next screen is already the last one (allergies): no second cooking question.
  await expect(page.getByText('Primeros pasos · 4 de 4')).toBeVisible()
  await page.getByRole('button', { name: /empezar/i }).click() // no restrictions
  const body = JSON.parse((await onboarding).postData() ?? '{}')
  expect(body.weekdayCooking).toBe('lo_minimo')
  expect(body.cookingStyle).toBe('daily')
  expect(body.freezesMeatFish).toBeUndefined()
  await expect(page).toHaveURL(/\/menu/, { timeout: 30_000 })

  await page.goto('/profile/memoria')
  for (const day of ['lunes', 'viernes', 'sabado', 'domingo']) {
    await expect(page.getByText(new RegExp(`${day}: 20 min de trabajo`))).toBeVisible({ timeout: 15_000 })
  }
})
