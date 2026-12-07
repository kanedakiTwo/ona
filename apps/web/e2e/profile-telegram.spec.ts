/**
 * PRO-313 (pieces 2 and 3): Perfil has a «Telegram» row next to WhatsApp's
 * while the channel is on. «Conectar Telegram» asks for the t.me link and
 * opens it; the row turns «Conectado» by itself once «Iniciar» is pressed in
 * Telegram; then «Avisos por Telegram» and «Desconectar». With the channel
 * off there is no row. The link completes in Telegram, so /telegram/* is
 * mocked; t.me never loads.
 */

import { test, expect, type Route } from '@playwright/test'
import { registerFreshUser, completeOnboarding } from './_helpers'

test.use({ viewport: { width: 390, height: 844 } })

test.beforeEach(async ({ page, context }) => {
  // The new tab «Conectar Telegram» opens must not leave the machine.
  await context.route('https://t.me/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<p>Telegram</p>' }))
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)
})

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

const URL = 'https://t.me/MimoiaBot?start=abcDEF123_codigo'

test('Perfil → Telegram → «Conectar Telegram» opens t.me and turns «Conectado» by itself', async ({ page }) => {
  let linked = false
  await page.route('**/telegram/status', (route) =>
    json(route, { available: true, linked, notify: linked, chatLink: linked ? 'https://t.me/MimoiaBot' : null }),
  )
  await page.route('**/telegram/link-code', (route) =>
    json(route, { expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(), url: URL }, 201),
  )

  await page.goto('/profile')
  const section = page.getByTestId('profile-telegram')
  await expect(section).toBeVisible({ timeout: 20_000 })
  await expect(section.getByRole('heading', { name: 'Mimo en Telegram' })).toBeVisible()
  await expect(page.getByTestId('telegram-status')).toHaveText('Sin conectar · habla con Mimo también desde Telegram')

  const popup = page.waitForEvent('popup')
  await section.getByRole('button', { name: 'Conectar Telegram' }).click()
  expect((await popup).url()).toBe(URL)
  await expect(page.getByTestId('telegram-status')).toHaveText('Pulsa «Iniciar» en Telegram para terminar')
  await expect(section.getByRole('link', { name: 'Abrir Telegram' })).toHaveAttribute('href', URL)

  // «Iniciar» pressed in Telegram: the row asks again and flips.
  linked = true
  await expect(page.getByTestId('telegram-status')).toHaveText('Conectado', { timeout: 10_000 })
  await expect(section.getByRole('link', { name: 'Abrir chat con Mimo' })).toHaveAttribute('href', 'https://t.me/MimoiaBot')
  await expect(page.getByTestId('telegram-avisos')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('telegram-avisos')).toContainText('Te llegan por Telegram, y no por WhatsApp.')
})

test('connected: «Avisos por Telegram» switches off and «Desconectar» asks first', async ({ page }) => {
  const state = { linked: true, notify: true }
  const calls: string[] = []
  await page.route('**/telegram/status', (route) =>
    json(route, { available: true, ...state, chatLink: state.linked ? 'https://t.me/MimoiaBot' : null }),
  )
  await page.route('**/telegram/link', async (route) => {
    const req = route.request()
    calls.push(`${req.method()} ${req.postData() ?? ''}`.trim())
    if (req.method() === 'PATCH') {
      state.notify = JSON.parse(req.postData() ?? '{}').notify
      return json(route, { notify: state.notify })
    }
    state.linked = false
    state.notify = false
    return route.fulfill({ status: 204 })
  })

  await page.goto('/profile')
  const avisos = page.getByTestId('telegram-avisos')
  await expect(avisos).toBeVisible({ timeout: 20_000 })
  await avisos.click()
  await expect(avisos).toHaveAttribute('aria-pressed', 'false')
  await expect(avisos).toContainText('Apagados: si tienes WhatsApp conectado, te llegan por allí.')
  expect(calls).toEqual(['PATCH {"notify":false}'])

  const section = page.getByTestId('profile-telegram')
  await section.getByRole('button', { name: 'Desconectar' }).click()
  await expect(section).toContainText('¿Desconectar Telegram?')
  expect(calls).toHaveLength(1)
  await section.getByRole('button', { name: 'Sí, desconectar' }).click()
  await expect(page.getByTestId('telegram-status')).toHaveText('Sin conectar · habla con Mimo también desde Telegram')
  expect(calls).toEqual(['PATCH {"notify":false}', 'DELETE'])
})

test('with the channel off, Perfil has no Telegram row', async ({ page }) => {
  await page.route('**/telegram/status', (route) => json(route, { available: false, linked: false, notify: false, chatLink: null }))
  await page.goto('/profile')
  await expect(page.getByTestId('profile-shopping')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('profile-telegram')).toHaveCount(0)
})
