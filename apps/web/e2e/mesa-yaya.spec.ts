/**
 * La mesa de la Yaya (/mesa, D-1045, specs/mesa-yaya.md) on an iPad in
 * landscape: the oldest draft that waits for her yes shows as households will
 * see it (its real page, in a frame) with the kitchen's labels beside it; a
 * label changed by touch stays; «No» with a reason takes it out of the queue
 * (still hidden from everyone); «Sí, vale» publishes the next one. An admin
 * account plays the revisora (same access). 1180×820, and her iPad 9 in Safari
 * (810×1010 upright, 1080×740 lying down) for the answer bar (17-dic).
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

test('D-1065: a published recipe she goes over says so, shows how far she is in the catalogue, and «Quitarla del todo» sends retirar', async ({ page }) => {
  test.setTimeout(90_000)
  // A real published recipe for the frame; the queue and her answer are mocked,
  // so the shared test database never loses a seed recipe.
  const list: Array<{ id: string; name: string }> = await (await page.request.get(`${API_URL}/recipes`)).json()
  const recipe = list[0]
  test.skip(!recipe, 'no published recipes on this API')
  await loginAsAdmin(page)
  const card = {
    id: recipe.id, kind: 'publicada', name: recipe.name, imageUrl: null, mealFit: { lunch: 'perfect' }, seasonFit: {},
    frequency: null, difficulty: 'easy', course: 'Principal', activeTime: 20, totalTime: 40, freezable: null, fridgeDays: null,
    tags: [], allergens: [], kcal: null, credit: null, batch: 'catalogo', catador: null,
  }
  await page.route('**/mesa/recetas', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: { total: 1, repaso: { hechas: 120, total: 516 }, recetas: [card] } })
      : route.fallback(),
  )
  let sent: unknown = null
  await page.route(`**/mesa/recetas/${recipe.id}/no`, async (route) => {
    sent = route.request().postDataJSON()
    await route.fulfill({ json: { id: recipe.id, name: recipe.name } })
  })

  await page.goto('/mesa')
  const panel = page.getByRole('region', { name: 'Lo que usa la cocina' })
  await expect(panel.getByRole('heading', { name: recipe.name })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('mesa-tipo')).toHaveText('Ya publicada · la ven las casas')
  await expect(page.getByTestId('mesa-posicion')).toContainText('llevas 120 de 516 del catálogo')
  await expect(page.getByRole('button', { name: 'Está bien' })).toBeVisible()

  // Its page in the frame, without Mimo's button over it (17-dic).
  const ficha = page.frameLocator(`iframe[title="Así la verá la gente: ${recipe.name}"]`)
  await expect(ficha.getByRole('heading', { level: 1, name: recipe.name })).toBeVisible({ timeout: 30_000 })
  await expect(ficha.getByTestId('mimo-button')).toHaveCount(0)

  // Several reasons at once (17-dic): each one stays marked until touched again.
  await page.getByRole('button', { name: 'Hay que mirarla' }).click()
  const sheet = page.getByRole('dialog', { name: '¿Qué le pasa?' })
  await expect(sheet.getByRole('button', { name: 'Quitarla del todo' })).toBeDisabled()
  await sheet.getByRole('button', { name: 'Es muy complicada' }).click()
  await sheet.getByRole('button', { name: 'Ya hay otra igual' }).click()
  await sheet.getByRole('button', { name: 'Le falta algo' }).click()
  await sheet.getByRole('button', { name: 'Le falta algo' }).click()
  await expect(sheet.getByRole('button', { name: 'Dictarlo' })).toBeVisible()
  await expect(sheet.getByText('Quien ya la tenga en su menú, la conserva.')).toBeVisible()
  await sheet.getByRole('button', { name: 'Quitarla del todo' }).click()
  await expect(sheet.getByRole('heading', { name: 'Quitada' })).toBeVisible()
  await expect(sheet.getByText('Tus motivos: es muy complicada y ya hay otra igual.')).toBeVisible()
  expect(sent).toEqual({ motivos: ['complicada', 'repetida'], retirar: true })
})

for (const ipad of [
  { name: 'upright', width: 810, height: 1010 },
  { name: 'lying down', width: 1080, height: 740 },
]) {
  test(`17-dic, her iPad 9 ${ipad.name}: the three answers stay on screen, below the card, never over it`, async ({ page }) => {
    test.setTimeout(60_000)
    const list: Array<{ id: string; name: string }> = await (await page.request.get(`${API_URL}/recipes`)).json()
    const recipe = list[0]
    test.skip(!recipe, 'no published recipes on this API')
    await page.setViewportSize({ width: ipad.width, height: ipad.height })
    await loginAsAdmin(page)
    const card = {
      id: recipe.id, kind: 'publicada', name: recipe.name, imageUrl: null, mealFit: { lunch: 'perfect' }, seasonFit: {},
      frequency: null, difficulty: 'easy', course: 'Principal', activeTime: 20, totalTime: 40, freezable: null, fridgeDays: null,
      tags: [], allergens: [], kcal: 480, credit: null, batch: 'sin-tanda', catador: null,
    }
    await page.route('**/mesa/recetas', (route) =>
      route.request().method() === 'GET'
        ? route.fulfill({ json: { total: 1, repaso: { hechas: 3, total: 516 }, recetas: [card] } })
        : route.fallback(),
    )
    await page.goto('/mesa')
    await expect(page.getByRole('region', { name: 'Lo que usa la cocina' }).getByRole('heading', { name: recipe.name })).toBeVisible({ timeout: 20_000 })
    const answers = page.getByRole('navigation', { name: 'Tu respuesta' })
    for (const name of ['Hay que mirarla', 'Arreglar', 'Está bien']) await expect(answers.getByRole('button', { name })).toBeInViewport({ ratio: 1 })
    const content = await page.getByTestId('mesa').locator('main').boundingBox()
    const bar = await answers.boundingBox()
    expect(content && bar && content.y + content.height <= bar.y + 1).toBeTruthy()
    // What the kitchen uses, in her words: no internal batch name.
    await expect(page.getByText('sin-tanda')).toHaveCount(0)
  })
}

test('D-1065 «Arreglar»: she says what she would change, accepts it change by change, and it is saved at once; one held for Miguel moves her on', async ({ page }) => {
  test.setTimeout(90_000)
  // Real published recipes for the frame; the queue, Mimo's reading and the save are mocked.
  const list: Array<{ id: string; name: string }> = await (await page.request.get(`${API_URL}/recipes`)).json()
  test.skip(list.length < 2, 'needs two published recipes on this API')
  const [first, second] = list
  await loginAsAdmin(page)
  const cardOf = (r: { id: string; name: string }, totalTime = 40) => ({
    id: r.id, kind: 'publicada', name: r.name, imageUrl: null, mealFit: { lunch: 'perfect' }, seasonFit: {},
    frequency: null, difficulty: 'easy', course: 'Principal', activeTime: 20, totalTime, freezable: null, fridgeDays: null,
    tags: [], allergens: [], kcal: null, credit: null, batch: 'catalogo', catador: null,
  })
  await page.route('**/mesa/recetas', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: { total: 2, repaso: { hechas: 3, total: 516 }, recetas: [cardOf(first), cardOf(second)] } })
      : route.fallback(),
  )
  const said: unknown[] = []
  await page.route(/\/mesa\/recetas\/[^/]+\/arreglar$/, async (route) => {
    said.push(route.request().postDataJSON())
    await route.fulfill({
      json: {
        cambios: [
          { cambio: { tipo: 'tiempo', campo: 'cookTime', minutos: 40 }, que: 'Tiempo de cocción', antes: '20 min', despues: '40 min' },
          { cambio: { tipo: 'anadir_ingrediente', ingrediente: '6f2a8c1e-0d4b-4c2a-9f1e-2b3c4d5e6f71', nombre: 'Nuez', cantidad: 50, unidad: 'g' }, que: 'Nuez', antes: null, despues: '50 g' },
        ],
        nota: 'La foto la cambia la cocina.',
      },
    })
  })
  const saved: Array<{ texto: string; cambios: Array<{ tipo: string }> }> = []
  await page.route(/\/mesa\/recetas\/[^/]+\/arreglar\/guardar$/, async (route) => {
    const body = route.request().postDataJSON()
    saved.push(body)
    const held = body.cambios.some((c: { tipo: string }) => c.tipo === 'anadir_ingrediente')
    await route.fulfill({
      json: held
        ? { guardados: [], parados: ['Añadir nuez (50 g)'], recipe: null }
        : { guardados: ['Tiempo de cocción: 40 min'], parados: [], recipe: cardOf(first, 55) },
    })
  })

  await page.goto('/mesa')
  const panel = page.getByRole('region', { name: 'Lo que usa la cocina' })
  await expect(panel.getByRole('heading', { name: first.name })).toBeVisible({ timeout: 20_000 })

  // What she says → the changes, none chosen until she says «Vale».
  await page.getByRole('button', { name: 'Arreglar' }).click()
  let sheet = page.getByRole('dialog', { name: 'Arreglar la receta' })
  await sheet.getByRole('textbox', { name: 'Lo que le cambiarías' }).fill('son 40 minutos, no 20, y con nueces')
  await sheet.getByRole('button', { name: 'Ver los cambios' }).click()
  await expect(sheet.getByRole('heading', { name: 'Esto es lo que cambiaría' })).toBeVisible()
  expect(said).toEqual([{ texto: 'son 40 minutos, no 20, y con nueces' }])
  await expect(sheet.getByText('Tiempo de cocción')).toBeVisible()
  await expect(sheet.getByTestId('mesa-arreglar-nota')).toHaveText('La foto la cambia la cocina.')
  await expect(sheet.getByRole('button', { name: 'Guardar 0 cambios' })).toBeDisabled()
  await sheet.getByRole('button', { name: 'Vale: Tiempo de cocción' }).click()
  await sheet.getByRole('button', { name: 'Guardar 1 cambio' }).click()
  await expect(sheet.getByRole('heading', { name: 'Guardado' })).toBeVisible()
  await expect(sheet.getByText('Ya está en la receta: lo ven todas las casas.')).toBeVisible()
  expect(saved[0]).toEqual({ texto: 'son 40 minutos, no 20, y con nueces', cambios: [{ tipo: 'tiempo', campo: 'cookTime', minutos: 40 }] })
  // Back on the same recipe, its card as it is now.
  await sheet.getByRole('button', { name: 'Seguir con la receta' }).click()
  await expect(sheet).toBeHidden()
  await expect(panel.getByRole('heading', { name: first.name })).toBeVisible()
  await expect(panel.getByText('20 min de trabajo · 55 min en total')).toBeVisible()

  // The nut touches the allergens: held for Miguel, and she moves on to the next recipe.
  await page.getByRole('button', { name: 'Arreglar' }).click()
  sheet = page.getByRole('dialog', { name: 'Arreglar la receta' })
  await sheet.getByRole('textbox', { name: 'Lo que le cambiarías' }).fill('con nueces')
  await sheet.getByRole('button', { name: 'Ver los cambios' }).click()
  await sheet.getByRole('button', { name: 'Vale: Nuez' }).click()
  await sheet.getByRole('button', { name: 'Guardar 1 cambio' }).click()
  await expect(sheet.getByRole('heading', { name: 'Se lo paso a Miguel' })).toBeVisible()
  await expect(sheet.getByTestId('mesa-arreglar-parados')).toContainText('Añadir nuez (50 g)')
  await sheet.getByRole('button', { name: 'Siguiente receta' }).click()
  await expect(panel.getByRole('heading', { name: second.name })).toBeVisible()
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

  // 17-dic: from her review to the recipes, and back to one with «Revisarla».
  await page.getByTestId('mesa-ver-recetas').click()
  await expect(page).toHaveURL(/\/recipes$/, { timeout: 20_000 })
  await expect(page.getByRole('link', { name: 'Revisión' }).filter({ visible: true })).toBeVisible()
  const list: Array<{ id: string; name: string; authorId?: string | null }> = await (await page.request.get(`${API_URL}/recipes`)).json()
  const recipe = list.find((r) => !r.authorId)
  test.skip(!recipe, 'no catalogue recipe on this API')
  const card = {
    id: recipe!.id, kind: 'publicada', name: recipe!.name, imageUrl: null, mealFit: { lunch: 'perfect' }, seasonFit: {},
    frequency: null, difficulty: 'easy', course: 'Principal', activeTime: 20, totalTime: 40, freezable: null, fridgeDays: null,
    tags: [], allergens: [], kcal: null, credit: null, batch: 'catalogo', catador: null,
  }
  await page.route(`**/mesa/recetas/${recipe!.id}`, (route) => route.fulfill({ json: card }))
  await page.goto(`/recipes/${recipe!.id}`)
  await page.getByTestId('mesa-revisarla').click()
  await expect(page).toHaveURL(new RegExp(`/mesa\\?receta=${recipe!.id}$`), { timeout: 20_000 })
  await expect(page.getByRole('region', { name: 'Lo que usa la cocina' }).getByRole('heading', { name: recipe!.name })).toBeVisible({ timeout: 20_000 })
})
