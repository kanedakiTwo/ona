/**
 * «Plazas regaladas» (11-dic, specs/billing.md), at 390×844: an admin gives a
 * seat of Esencial from /admin/plazas with the owner's email and why; the
 * household reads «Esencial · regalado» on Perfil and the gift on
 * Suscripción; «Quitar» takes it back. Against the real API.
 */

import { test, expect, type Page } from '@playwright/test'
import { E2E_ADMIN } from './global-setup'
import { freshCreds } from './_helpers'

const API_URL = process.env.API_URL ?? 'http://localhost:8765'

test.use({ viewport: { width: 390, height: 844 } })

async function signIn(page: Page, token: string, user: unknown) {
  await page.addInitScript(
    ([t, u]) => {
      localStorage.setItem('ona_token', t)
      localStorage.setItem('ona_user', u)
    },
    [token, JSON.stringify(user)] as const,
  )
}

test('give a seat, the household sees Esencial · regalado, then take it back', async ({ page, browser }) => {
  test.setTimeout(90_000)
  const login = await page.request.post(`${API_URL}/login`, { data: { username: E2E_ADMIN.username, password: E2E_ADMIN.password } })
  expect(login.ok()).toBeTruthy()
  const admin = await login.json()
  test.skip(admin.user?.role !== 'admin', 'needs ADMIN_EMAILS on the API (see global-setup.ts)')

  // The household: a fresh account (the e2e campaign link during the closed beta).
  const creds = freshCreds()
  const reg = await page.request.post(`${API_URL}/register`, {
    data: { ...creds, ageConfirmed: true, ...(process.env.E2E_CAMPAIGN_CODE ? { inviteCode: process.env.E2E_CAMPAIGN_CODE } : {}) },
  })
  expect(reg.status(), await reg.text()).toBe(201)
  const member = await reg.json()

  await signIn(page, admin.token, admin.user)
  await page.goto('/admin/plazas')
  const section = page.getByTestId('plan-grants-section')
  await expect(section).toBeVisible({ timeout: 15_000 })
  await expect(page.getByTestId('plan-grants-count')).toContainText(/de 15 en uso/)
  await section.getByLabel(/Correo del titular/).fill(creds.email)
  await section.getByLabel(/Motivo/).fill('creadora')
  await section.getByRole('button', { name: 'Regalar plaza' }).click()
  const row = page.locator('li', { hasText: creds.email })
  await expect(row).toBeVisible({ timeout: 10_000 })
  await expect(row).toContainText('Esencial')
  await expect(row).toContainText('creadora')

  // What the household sees.
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const home = await ctx.newPage()
  await signIn(home, member.token, member.user)
  await home.goto('/profile/ajustes')
  await expect(home.getByRole('link', { name: /Suscripción/ })).toContainText('Esencial · regalado', { timeout: 15_000 })
  await home.goto('/profile/suscripcion')
  await expect(home.getByTestId('subscription-grant-line')).toHaveText(
    /^Tienes Esencial gratis hasta el \d+ de \S+ de \d{4}, un regalo de Mimoia\. No hace falta tarjeta; si quieres seguir después, te avisamos antes\.$/,
    { timeout: 15_000 },
  )
  await expect(home.getByTestId('subscribe-cta')).toHaveCount(0)
  await ctx.close()

  // «Quitar», after the confirmation.
  page.once('dialog', (d) => {
    expect(d.message()).toContain('¿Quitar la plaza')
    void d.accept()
  })
  await row.getByRole('button', { name: /^Quitar la plaza de/ }).click()
  await expect(page.locator('li', { hasText: creds.email })).toHaveCount(0, { timeout: 10_000 })
})
