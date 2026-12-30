/**
 * Brand refocus (2026-12-10): Mimoia is for households that cook because
 * they have to, not as a hobby. The public site says «No hace falta saber
 * cocinar para comer bien en casa.» and the retired lines are gone
 * (specs/design-system.md → landing, specs/recipes.md). Mobile, 390×844:
 * the longer headline must fit without overflowing or breaking words.
 */

import { test, expect } from '@playwright/test'
import { completeOnboarding, registerFreshUser } from './_helpers'

const API_URL = process.env.API_URL ?? 'http://localhost:8765'

test.use({ viewport: { width: 390, height: 844 } })

test('landing: the new headline fits at 390 px and the retired lines are gone', async ({ page }) => {
  await page.goto('/')

  const title = page.getByTestId('hero-title')
  await expect(title).toHaveText(/^No hace falta\s*saber cocinar\s*para comer bien\s*en casa\.$/, { timeout: 15_000 })
  await expect(title.locator('.italic')).toHaveText('cocinar')

  // Each of the four lines stays on one line and inside the screen.
  const lines = await title.evaluate((h1) =>
    [...h1.children].map((el) => {
      const r = el.getBoundingClientRect()
      const lineHeight = parseFloat(getComputedStyle(h1).fontSize) * 0.95
      return { text: el.textContent, right: r.right, rows: Math.round(r.height / lineHeight) }
    }),
  )
  expect(lines).toHaveLength(4)
  for (const l of lines) {
    expect(l.rows, `«${l.text}» en una línea`).toBe(1)
    expect(l.right, `«${l.text}» dentro de los 390 px`).toBeLessThanOrEqual(390)
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  await expect(page.getByRole('heading', { name: /No te falta saber cocinar\.\s*Te falta alguien que lo piense\./ })).toBeVisible()
  await expect(page.getByRole('heading', { name: /Empieza por lo vuestro\.\s*Y cada semana suma algo\./ })).toBeAttached()
  await expect(page.getByText('Las ocho y media, todos con hambre y nada pensado.')).toBeAttached()
  await expect(page.getByText(/Te lo pregunta Mimoia al darte de alta, en dos minutos\.$/)).toBeAttached()

  for (const old of [
    'Lo cansado',
    'Es decidir',
    'No te faltan',
    'Mimoia tiene criterio',
    'parte divertida de cocinar',
    'Cocinar debería ser divertido',
    'va a ser un refugio',
    // Sign-up only on the web (2026-12-11): «Cómo funciona» doesn't offer WhatsApp for it.
    'Por la app o por WhatsApp',
  ]) {
    await expect(page.locator('body')).not.toContainText(old)
  }
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    'content',
    /^No hace falta saber cocinar para comer bien en casa\./,
  )
})

test('«Cómo funciona» opens with «¿Y si casi no sé cocinar?» and ends with your own recipes', async ({ page }) => {
  await page.goto('/como-funciona')
  await expect(page.getByText('¿Y si casi no sé cocinar?')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText(/^No hace falta\. Mimoia empieza por lo que ya hacéis en casa/)).toBeVisible()
  const faq = page.locator('section').filter({ hasText: 'Preguntas frecuentes' })
  const questions = faq.locator('button span.font-display')
  await expect(questions.first()).toHaveText('¿Y si casi no sé cocinar?')
  await expect(questions.last()).toHaveText('¿Puedo añadir mis propias recetas?')
  await expect(page.getByText('De temporada, variado y hecho con lo que ya cocináis.', { exact: false })).toBeAttached()
  await expect(page.locator('body')).not.toContainText('200 combinaciones')
})

test('the public catalogue reads «Platos de casa, sin complicarte.»', async ({ page }) => {
  await page.goto('/recipes')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Platos de casa, sin complicarte.', { timeout: 15_000 })
  await expect(page.locator('body')).not.toContainText('Recetas con criterio')
})

test('recipe detail: «Hacer mi versión» explains itself and opens your copy', async ({ page }) => {
  test.setTimeout(90_000)
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)

  const list: Array<{ id: string }> = await (await page.request.get(`${API_URL}/recipes?perPage=5`)).json()
  const original = list[0]?.id
  expect(original, 'a catalogue recipe').toBeTruthy()

  await page.goto(`/recipes/${original}#notas`)
  const button = page.getByRole('button', { name: 'Hacer mi versión' })
  await expect(button).toBeVisible({ timeout: 20_000 })
  await expect(page.getByText('Te haces una copia para retocarla a tu gusto. La original no cambia.')).toBeVisible()
  await expect(page.getByText('Añadir a mis recetas')).toHaveCount(0)

  await button.click()
  await expect(page).toHaveURL(/\/recipes\/[0-9a-f-]{36}/, { timeout: 20_000 })
  await expect(page).not.toHaveURL(new RegExp(original!))
  // The copy is yours: no «Hacer mi versión» on it.
  await page.goto(`${new URL(page.url()).pathname}#notas`)
  await expect(page.getByTestId('recipe-hero-edit')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole('button', { name: 'Hacer mi versión' })).toHaveCount(0)
})
