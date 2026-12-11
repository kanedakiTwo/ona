/**
 * PRO-27: closed beta. With REGISTRATION_MODE=invite (the e2e API runs so,
 * see global-setup.ts) an account can only be created:
 *   - via a campaign link mimoia.com/i/<code> (counted per campaign in /admin/metrics);
 *   - with the one-time link of a waitlist invitation (/entrar/<token>, PRO-97;
 *     the invited email alone is rejected);
 *   - from a household invitation /invites/<token>;
 * and anyone else gets «Mimoia está en beta cerrada» + the waitlist link
 * (API: 403 REGISTRATION_INVITE_REQUIRED).
 */

import { test, expect, type Page } from '@playwright/test'
import { completeOnboarding, fillUntilEnabled, freshCreds, submitRegisterForm, uniqueId, type TestCreds } from './_helpers'

const API_URL = process.env.API_URL ?? 'http://localhost:8765'
const admin = () => ({ Authorization: `Bearer ${process.env.E2E_ADMIN_TOKEN}` })

test.skip(!process.env.E2E_CAMPAIGN_CODE, 'needs the closed-beta API (REGISTRATION_MODE=invite + ADMIN_EMAILS), see global-setup.ts')

/** Fill /register (already loaded) WITHOUT the e2e campaign and submit. */
async function submitBare(page: Page, creds: TestCreds) {
  await page.evaluate(() => sessionStorage.removeItem('ona.campana'))
  const form = page.locator('form')
  const submit = form.getByRole('button', { name: /^crear cuenta/i })
  await fillUntilEnabled(submit, async () => {
    await form.locator('input').nth(0).fill(creds.username)
    await form.locator('input[type="email"]').fill(creds.email)
    await form.locator('input[type="password"]').fill(creds.password)
    await form.getByRole('checkbox', { name: 'Tengo 14 años o más' }).check()
  })
  await submit.click()
}

test('no invitation → rejected and sent to the waitlist', async ({ page }) => {
  const api = await page.request.post(`${API_URL}/register`, {
    data: { ...freshCreds(), ageConfirmed: true },
  })
  expect(api.status()).toBe(403)
  expect((await api.json()).code).toBe('REGISTRATION_INVITE_REQUIRED')

  await page.goto('/register')
  await submitBare(page, freshCreds())
  const notice = page.getByTestId('closed-beta')
  await expect(notice).toContainText('Mimoia está en beta cerrada', { timeout: 15_000 })
  await expect(notice.getByRole('link', { name: /lista de espera/i })).toHaveAttribute('href', '/#lista-de-espera')
  expect(await page.evaluate(() => localStorage.getItem('ona_token'))).toBeNull()
})

/** The element's box is on screen (top and bottom inside the viewport). */
async function expectOnScreen(page: Page, selector: string) {
  await expect(page.locator(selector)).toBeVisible({ timeout: 15_000 })
  await expect
    .poll(
      () =>
        page.evaluate((sel) => {
          const el = document.querySelector(sel)
          if (!el) return false
          const r = el.getBoundingClientRect()
          return r.top >= 0 && r.bottom <= window.innerHeight
        }, selector),
      { timeout: 10_000 },
    )
    .toBe(true)
}

test('without invitation the beta is said before filling anything, and the waitlist gets what was typed (PRO-1411)', async ({ page }) => {
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 390, height: 844 })

  // /login: «Apúntate a la lista de espera», not «Crear cuenta gratis».
  await page.goto('/login')
  const toWaitlist = page.getByTestId('login-waitlist-link')
  await expect(toWaitlist).toHaveText(/Apúntate a la lista de espera/, { timeout: 15_000 })
  await expect(page.getByRole('link', { name: /crear cuenta gratis/i })).toHaveCount(0)
  await toWaitlist.click()
  await expect(page).toHaveURL(/\/#lista-de-espera$/)
  await expectOnScreen(page, '#waitlist-email')

  // /register: the notice is there on arrival, before the form, and no «Dos minutos».
  await page.goto('/register')
  const notice = page.getByTestId('closed-beta')
  await expect(notice).toContainText('Mimoia está en beta cerrada', { timeout: 15_000 })
  await expect(page.getByText('Dos minutos')).toHaveCount(0)
  const form = page.locator('form')
  const email = `beta_${uniqueId()}@test.local`
  await form.locator('input[type="email"]').fill(email)
  await form.getByRole('checkbox', { name: /receta de la semana/i }).check()
  await notice.getByRole('link', { name: /lista de espera/i }).click()

  await expect(page).toHaveURL(/\/#lista-de-espera$/)
  await expect(page.locator('#waitlist-email')).toHaveValue(email, { timeout: 15_000 })
  await expect(page.locator('#waitlist-newsletter')).toBeChecked()
  await expectOnScreen(page, '#waitlist-email')
})

test('with a campaign the sign-up looks as before, and /login offers it (PRO-1411)', async ({ page }) => {
  await page.goto(`/register?campana=${process.env.E2E_CAMPAIGN_CODE}`)
  await expect(page.getByText('Sin tarjeta. Sin compromiso. Dos minutos.')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByTestId('closed-beta')).toHaveCount(0)
  await page.goto('/login')
  await expect(page.getByRole('link', { name: /crear cuenta gratis/i })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByTestId('login-waitlist-link')).toHaveCount(0)
})

test('an email that has an account: without invitation the same 403, with one in Spanish with a way in (PRO-1351)', async ({ page }) => {
  test.setTimeout(60_000)
  // An account that already exists: signed up through the e2e campaign.
  const taken = freshCreds()
  const first = await page.request.post(`${API_URL}/register`, {
    data: { ...taken, ageConfirmed: true, inviteCode: process.env.E2E_CAMPAIGN_CODE },
  })
  expect(first.status()).toBe(201)

  // Without invitation: exactly what a new email gets, so nobody learns which emails have an account.
  const fresh = await page.request.post(`${API_URL}/register`, { data: { ...freshCreds(), ageConfirmed: true } })
  const repeated = await page.request.post(`${API_URL}/register`, {
    data: { ...freshCreds(), email: taken.email.toUpperCase(), ageConfirmed: true },
  })
  expect(repeated.status()).toBe(fresh.status())
  expect(repeated.status()).toBe(403)
  expect(await repeated.json()).toEqual(await fresh.json())

  // With invitation: 409 EMAIL_TAKEN, in Spanish, and the page offers «Entrar» and «¿Has olvidado la contraseña?».
  const withInvite = await page.request.post(`${API_URL}/register`, {
    data: { ...freshCreds(), email: taken.email, ageConfirmed: true, inviteCode: process.env.E2E_CAMPAIGN_CODE },
  })
  expect(withInvite.status()).toBe(409)
  expect((await withInvite.json()).code).toBe('EMAIL_TAKEN')

  await page.goto('/register')
  await submitRegisterForm(page, { ...freshCreds(), email: taken.email })
  const notice = page.getByTestId('email-taken')
  await expect(notice).toContainText('Ya hay una cuenta con este email', { timeout: 15_000 })
  await expect(notice.getByRole('link', { name: 'Entrar' })).toHaveAttribute('href', /^\/login/)
  await expect(notice.getByRole('link', { name: '¿Has olvidado la contraseña?' })).toHaveAttribute('href', '/recuperar')
  expect(await page.evaluate(() => localStorage.getItem('ona_token'))).toBeNull()
})

test('campaign link: /i/<code> → account counted under its campaign', async ({ page }) => {
  test.setTimeout(60_000)
  const name = `camp-${uniqueId()}`
  const created = await page.request.post(`${API_URL}/admin/invite-campaigns`, { headers: admin(), data: { name, maxUses: 5 } })
  expect(created.status()).toBe(201)
  const campaign = await created.json()
  expect(campaign.url).toMatch(new RegExp(`/i/${campaign.code}$`))

  await page.goto(`/i/${campaign.code}`)
  await expect(page).toHaveURL(new RegExp(`/register\\?campana=${campaign.code}`))
  await submitRegisterBare(page)
  await expect(page).toHaveURL(/\/onboarding|\/menu/, { timeout: 20_000 })
  await completeOnboarding(page) // activity in the signup week

  const metrics = await (await page.request.get(`${API_URL}/admin/metrics?weeks=2`, { headers: admin() })).json()
  const row = metrics.campaigns.find((c: { campaign: string }) => c.campaign === name)
  expect(row).toMatchObject({ signups: 1 })
  const list = await (await page.request.get(`${API_URL}/admin/invite-campaigns`, { headers: admin() })).json()
  expect(list.find((c: { code: string }) => c.code === campaign.code).uses).toBe(1)
})

/** Submit /register keeping the ?campana= / ?entrada= of the URL (no e2e campaign override). */
async function submitRegisterBare(page: Page, opts: { skipEmail?: boolean } = {}) {
  const creds = freshCreds()
  const form = page.locator('form')
  const submit = form.getByRole('button', { name: /^crear cuenta/i })
  await fillUntilEnabled(submit, async () => {
    await form.locator('input').nth(0).fill(creds.username)
    if (!opts.skipEmail) await form.locator('input[type="email"]').fill(creds.email)
    await form.locator('input[type="password"]').fill(creds.password)
    await form.getByRole('checkbox', { name: 'Tengo 14 años o más' }).check()
  })
  await submit.click()
  return creds
}

test('email invited from the waitlist signs up with its one-time link (PRO-97)', async ({ page }) => {
  test.setTimeout(60_000)
  const email = `wlinv_${uniqueId()}@test.local`
  const joined = await page.request.post(`${API_URL}/waitlist`, {
    data: { email, householdSize: '2', plannerRole: 'yo', currentMethod: 'improviso', platform: 'android', consent: true },
  })
  expect(joined.ok()).toBe(true)
  // Invite the waiting batch (the e2e DB only holds test entries).
  const report = await (await page.request.get(`${API_URL}/admin/waitlist?batchSize=500`, { headers: admin() })).json()
  const invited = await page.request.post(`${API_URL}/admin/waitlist/invite`, {
    headers: admin(),
    data: { ids: report.suggestedNextBatch.ids, sendEmail: false },
  })
  expect(invited.ok()).toBe(true)
  const person = (await invited.json()).invited.find((p: { email: string }) => p.email === email)
  expect(person.entryUrl).toMatch(/\/entrar\/[A-Za-z0-9_-]{43}$/)

  // Without the link: rejected, even though the email is invited.
  await page.goto('/register')
  await submitBare(page, { ...freshCreds(), email })
  await expect(page.locator('form [role="alert"]')).toContainText('enlace es personal', { timeout: 15_000 })

  // With it: the email comes fixed and the account is created.
  await page.goto(new URL(person.entryUrl).pathname)
  await expect(page.locator('form input[type="email"]')).toHaveValue(email, { timeout: 15_000 })
  await submitRegisterBare(page, { skipEmail: true })
  await expect(page).toHaveURL(/\/onboarding|\/menu/, { timeout: 20_000 })
})

test('household invitation always gets in', async ({ page, browser }) => {
  test.setTimeout(60_000)
  // Someone already in (via the e2e campaign) invites their household.
  await page.goto('/register')
  await submitRegisterForm(page, freshCreds())
  await expect(page).toHaveURL(/\/onboarding|\/menu/, { timeout: 20_000 })
  const token = await page.evaluate(() => localStorage.getItem('ona_token'))
  const inv = await page.request.post(`${API_URL}/households/me/invites`, { headers: { Authorization: `Bearer ${token}` }, data: {} })
  expect(inv.ok(), await inv.text()).toBe(true)
  const { token: inviteToken } = await inv.json()

  // A stranger with that link, logged out, no campaign.
  const ctx = await browser.newContext()
  const guest = await ctx.newPage()
  await guest.goto(`/invites/${inviteToken}`)
  await guest.getByRole('button', { name: /crear cuenta y aceptar/i }).click()
  await expect(guest).toHaveURL(/\/register\?next=/, { timeout: 15_000 })
  await submitBare(guest, freshCreds())
  await expect(guest).toHaveURL(new RegExp(`/invites/${inviteToken}`), { timeout: 20_000 })
  await ctx.close()
})
