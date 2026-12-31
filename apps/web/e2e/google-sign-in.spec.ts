/**
 * PRO-1503 «Continuar con Google» (specs/auth.md). Google itself can't run in
 * CI, so its script (accounts.google.com/gsi/client) is a stand-in whose button
 * hands back a fixed credential, and /auth/providers and /auth/google are
 * answered here: the page is what's tested (the API's rules are in
 * googleIdToken.test.ts and authRoute.smoke.ts).
 */
import { test, expect, type Page } from '@playwright/test'

const FAKE_GSI = `
window.google = { accounts: { id: {
  initialize(o) { window.__gsi = o },
  renderButton(el) {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = 'Continuar con Google'
    b.onclick = () => window.__gsi.callback({ credential: 'credencial-de-prueba-de-google-0123456789' })
    el.appendChild(b)
  },
} } }`

async function fakeGoogle(page: Page, answer: (body: Record<string, unknown>) => Record<string, unknown>) {
  const sent: Record<string, unknown>[] = []
  await page.route('https://accounts.google.com/gsi/client', (r) =>
    r.fulfill({ contentType: 'application/javascript', body: FAKE_GSI }),
  )
  await page.route(/\/auth\/providers$/, (r) => r.fulfill({ json: { google: { clientId: 'cliente-de-prueba' } } }))
  await page.route(/\/auth\/google$/, async (r) => {
    const body = r.request().postDataJSON()
    sent.push(body)
    const json = answer(body)
    await r.fulfill({ status: json.status === 'created' ? 201 : 200, json })
  })
  return sent
}

const SESSION = {
  token: 'token-de-prueba',
  user: { id: '00000000-0000-0000-0000-000000000000', username: 'Ana', email: 'ana@gmail.com', role: 'user', onboardingDone: false },
}

test('a new account with Google asks for «Tengo 14 años o más» first, then goes to the sign-up', async ({ page }) => {
  const sent = await fakeGoogle(page, (b) =>
    b.ageConfirmed ? { status: 'created', ...SESSION } : { status: 'needs_signup', email: 'ana@gmail.com' },
  )
  await page.goto('/login')
  await page.getByRole('button', { name: 'Continuar con Google' }).click()

  const card = page.getByTestId('google-new-account')
  await expect(card).toContainText('Vas a crear tu cuenta con ana@gmail.com')
  const create = card.getByRole('button', { name: /crear cuenta gratis/i })
  await expect(create).toBeDisabled()
  await card.getByRole('checkbox', { name: 'Tengo 14 años o más' }).check()
  await Promise.all([page.waitForURL(/\/onboarding/, { timeout: 20_000 }), create.click()])

  expect(sent).toHaveLength(2)
  expect(sent[0].ageConfirmed).toBeUndefined()
  expect(sent[1]).toMatchObject({ credential: sent[0].credential, ageConfirmed: true, newsletterOptIn: false })
  expect(JSON.parse((await page.evaluate(() => localStorage.getItem('ona_user')))!).email).toBe('ana@gmail.com')
})

test('an existing account signs in with Google straight to the menu', async ({ page }) => {
  await fakeGoogle(page, () => ({ status: 'signed_in', ...SESSION, user: { ...SESSION.user, onboardingDone: true } }))
  await page.goto('/register')
  await Promise.all([
    page.waitForURL(/\/menu/, { timeout: 20_000 }),
    page.getByRole('button', { name: 'Continuar con Google' }).click(),
  ])
})

test('without Google configured there is no button and the forms are as before', async ({ page }) => {
  await page.route(/\/auth\/providers$/, (r) => r.fulfill({ json: { google: null } }))
  await page.goto('/login')
  await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible()
  await expect(page.getByTestId('google-sign-in')).toHaveCount(0)
})
