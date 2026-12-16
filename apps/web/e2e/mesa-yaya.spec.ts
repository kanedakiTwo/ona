/**
 * La mesa de la Yaya (/mesa, D-1045, specs/mesa-yaya.md) on an iPad in
 * landscape: the oldest draft that waits for her yes shows as households will
 * see it (its real page, in a frame) with the kitchen's labels beside it; a
 * label changed by touch stays; «No» with a reason takes it out of the queue
 * (still hidden from everyone); «Sí, vale» publishes the next one. An admin
 * account plays the revisora (same access). 1180×820.
 */
import { test, expect, type Page } from '@playwright/test'
import { E2E_ADMIN } from './global-setup'
import { submitLoginForm, submitRegisterForm, uniqueId } from './_helpers'
import { removeCatalogDrafts, seedCatalogDrafts, testDatabaseUrl } from './_catalogDrafts'

const API_URL = process.env.API_URL ?? 'http://localhost:8765'

async function loginAsAdmin(page: Page): Promise<string> {
  const r = await page.request.post(`${API_URL}/login`, { data: { username: E2E_ADMIN.username, password: E2E_ADMIN.password } })
  expect(r.ok()).toBeTruthy()
  const { token, user } = await r.json()
  test.skip(user?.role !== 'admin', 'needs ADMIN_EMAILS on the API (see global-setup.ts)')
  await page.addInitScript(
    ([t, u]) => {
      localStorage.setItem('ona_token', t)
      localStorage.setItem('ona_user', u)
    },
    [token, JSON.stringify(user)] as const,
  )
  return token
}

test.use({ viewport: { width: 1180, height: 820 } })

test('the revisora: sees the draft as households will, changes a label, says no with a reason, then yes', async ({ page }) => {
  test.skip(!testDatabaseUrl(), 'needs DATABASE_URL (the API test database) to seed drafts')
  test.setTimeout(90_000)
  const tag = uniqueId().toLowerCase()
  const batch = `e2e-mesa-${tag}`.replace(/[^a-z0-9-]/g, '-').slice(0, 60)
  const guiso = `Guiso de la mesa ${tag}`
  const crema = `Crema de la mesa ${tag}`
  // The oldest first: these two lead her queue whatever else is waiting.
  const ids = await seedCatalogDrafts(batch, [
    { name: guiso, catador: { verdict: 'Sí', why: 'dorar, rehogar y 30 min tapado' }, createdAt: '2000-01-01T00:00:00Z' },
    { name: crema, createdAt: '2000-01-01T00:00:01Z' },
  ])
  const [guisoId, cremaId] = ids
  try {
    const token = await loginAsAdmin(page)
    await page.goto('/mesa')

    const panel = page.getByRole('region', { name: 'Lo que usa la cocina' })
    await expect(panel.getByRole('heading', { name: guiso })).toBeVisible({ timeout: 20_000 })
    await expect(page.getByTestId('mesa-catador')).toContainText('dorar, rehogar y 30 min tapado')
    await expect(panel.getByText('los revisa Miguel')).toBeVisible()
    // Its real page, as households will see it.
    const ficha = page.frameLocator(`iframe[title="Así la verá la gente: ${guiso}"]`)
    await expect(ficha.getByRole('heading', { level: 1, name: guiso })).toBeVisible({ timeout: 30_000 })

    // A label changed by touch stays.
    const finde = panel.getByRole('button', { name: 'Solo el finde' })
    await finde.click()
    await expect(finde).toHaveAttribute('aria-pressed', 'true')
    await expect
      .poll(async () => {
        const q = await (await page.request.get(`${API_URL}/mesa/recetas`, { headers: { Authorization: `Bearer ${token}` } })).json()
        return q.recetas.find((r: { id: string }) => r.id === guisoId)?.frequency
      })
      .toBe('weekends_only')

    // «No», with a reason.
    await page.getByRole('button', { name: 'No', exact: true }).click()
    const sheet = page.getByRole('dialog', { name: '¿Por qué no?' })
    await expect(sheet.getByRole('button', { name: 'No la publiques' })).toBeDisabled()
    await sheet.getByRole('button', { name: 'No es casera' }).click()
    await sheet.getByRole('button', { name: 'No la publiques' }).click()
    await expect(sheet.getByRole('heading', { name: 'No se publica' })).toBeVisible()
    await sheet.getByRole('button', { name: 'Siguiente receta' }).click()

    // The next one; the first is out of her queue and still hidden from everyone.
    await expect(panel.getByRole('heading', { name: crema })).toBeVisible()
    expect((await page.request.get(`${API_URL}/recipes/${guisoId}`)).status()).toBe(404)
    const q = await (await page.request.get(`${API_URL}/mesa/recetas`, { headers: { Authorization: `Bearer ${token}` } })).json()
    expect(q.recetas.map((r: { id: string }) => r.id)).not.toContain(guisoId)

    // «Sí, vale»: out for everyone.
    await page.getByRole('button', { name: 'Sí, vale' }).click()
    await expect(page.getByRole('status').filter({ hasText: `«${crema}» ya está a la vista de todos` })).toBeVisible({ timeout: 10_000 })
    expect((await page.request.get(`${API_URL}/recipes/${cremaId}`)).status()).toBe(200)
  } finally {
    await removeCatalogDrafts(ids, batch)
  }
})

test('a household account never sees the mesa', async ({ page }) => {
  const r = await page.request.post(`${API_URL}/register`, { data: { username: `casa_${uniqueId()}`.slice(0, 30), email: `casa-${uniqueId()}@test.local`, password: 'casa-pass-1', ageConfirmed: true } })
  test.skip(!r.ok(), 'registration closed on this API')
  const { token, user } = await r.json()
  await page.addInitScript(
    ([t, u]) => {
      localStorage.setItem('ona_token', t)
      localStorage.setItem('ona_user', u)
    },
    [token, JSON.stringify(user)] as const,
  )
  await page.goto('/mesa')
  await expect(page).not.toHaveURL(/\/mesa/, { timeout: 20_000 })
  expect((await page.request.get(`${API_URL}/mesa/recetas`, { headers: { Authorization: `Bearer ${token}` } })).status()).toBe(403)
})

test('her email makes her a revisora from sign-up: she lands on the mesa, «Por hoy, basta» closes there, and her home-screen icon (/menu) brings her back', async ({ page }) => {
  const email = 'e2e-yaya@test.local'
  test.skip(!(process.env.REVIEWER_EMAILS ?? '').split(',').includes(email), 'needs REVIEWER_EMAILS=e2e-yaya@test.local on the API (ci.yml, test-e2e.sh)')
  test.setTimeout(90_000)
  const creds = { username: `yaya_${uniqueId()}`.slice(0, 30), email, password: 'e2epass123' }
  await page.goto('/register')
  await submitRegisterForm(page, creds)
  // A retry on this database finds the email taken: then the same account logs in.
  const landed = await page.waitForURL(/\/mesa$/, { timeout: 20_000 }).then(() => true, () => false)
  if (!landed) {
    await page.goto('/login')
    await submitLoginForm(page, { username: email, password: creds.password })
    await expect(page).toHaveURL(/\/mesa$/, { timeout: 20_000 })
  }
  // No household sign-up and no way out to a menu she doesn't use.
  await expect(page.getByTestId('mesa')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Inicio' })).toHaveCount(0)
  const basta = page.getByRole('button', { name: 'Por hoy, basta' })
  await expect(basta.or(page.getByTestId('mesa-fin'))).toBeVisible({ timeout: 20_000 })
  if (await basta.isVisible()) {
    await basta.click()
    await expect(page.getByRole('heading', { name: 'Por hoy has terminado' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Seguir' })).toBeVisible()
  }
  // The home-screen icon opens /menu (manifest start_url): it brings her back to her mesa.
  await page.goto('/menu')
  await expect(page).toHaveURL(/\/mesa$/, { timeout: 20_000 })
})
