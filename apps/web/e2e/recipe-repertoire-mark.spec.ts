/**
 * «¿Lo cocináis en casa?» on the recipe (specs/taste.md) at 390×844: a
 * folded line at the end of the ficha (reenfoque, 2026-12-11; it was under
 * the title), never in the first screen. Opened, «A menudo» marks it («Lo cocináis» under the title), it stays after a
 * reload, «A veces» changes it and «Quitar» takes it out. The writes
 * (`POST /taste/repertoire/answer`, `DELETE /taste/repertoire/:id`) are
 * mocked with the contract's shapes (`RepertoireMarkResponse`) and the real
 * `GET /recipes/:id` answers with that state; the API side runs in
 * `repertoireMarks.smoke.ts`.
 */
import { test, expect, type Page } from '@playwright/test'
import { completeOnboarding, registerFreshUser } from './_helpers'

const API_URL = process.env.API_URL ?? 'http://localhost:8765'

async function mockMark(page: Page, recipeId: string) {
  const state = { mark: null as string | null, answers: [] as Array<Record<string, unknown>>, removed: 0 }
  const api = new URL(API_URL)
  await page.route(
    (url) => url.origin === api.origin && url.pathname === '/taste/repertoire/answer',
    async (route) => {
      const body = route.request().postDataJSON() as { answer: string }
      state.answers.push(body)
      state.mark = body.answer === 'often' || body.answer === 'sometimes' ? body.answer : null
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, repertoire: state.mark }) })
    },
  )
  await page.route(
    (url) => url.origin === api.origin && url.pathname === `/taste/repertoire/${recipeId}`,
    async (route) => {
      if (route.request().method() !== 'DELETE') return route.continue()
      state.removed++
      state.mark = null
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, repertoire: null }) })
    },
  )
  // The real recipe, with the household's mark as the mocked writes left it.
  await page.route(
    (url) => url.origin === api.origin && url.pathname === `/recipes/${recipeId}`,
    async (route) => {
      if (route.request().method() !== 'GET') return route.continue()
      const response = await route.fetch()
      const json = await response.json()
      delete json.repertoire
      if (state.mark) json.repertoire = state.mark
      await route.fulfill({ response, json })
    },
  )
  return state
}

/** A client redirect right after the sign-up (/menu making the first week) can abort a goto: try again. */
async function open(page: Page, path: string) {
  for (let i = 0; ; i++) {
    try {
      await page.goto(path)
      return
    } catch (err) {
      if (i >= 2 || !String(err).includes('ERR_ABORTED')) throw err
    }
  }
}

test('«¿Lo cocináis en casa?»: folded at the end; A menudo, A veces and Quitar', async ({ page }) => {
  test.setTimeout(240_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)

  const list: Array<{ id: string; name: string; authorId: string | null }> = await (await page.request.get(`${API_URL}/recipes?perPage=20`)).json()
  const recipe = list.find((r) => r.authorId === null)!
  expect(recipe, 'a catalogue recipe').toBeTruthy()
  const state = await mockMark(page, recipe.id)

  await open(page, `/recipes/${recipe.id}`)
  const control = page.getByTestId('repertoire-control')
  await expect(control).toBeAttached({ timeout: 15_000 })
  // At the end of the ficha (below the open tab, not under the title) and folded.
  // Not `not.toBeInViewport()`: on a short recipe the folded line fits in the first screen.
  await expect(control).toHaveJSProperty('open', false)
  await expect(control.getByRole('button', { name: 'A menudo' })).toBeHidden()
  const panelBox = (await page.getByRole('tabpanel').first().boundingBox())!
  const controlBox = (await control.boundingBox())!
  expect(controlBox.y).toBeGreaterThanOrEqual(panelBox.y + panelBox.height - 1)
  await expect(page.getByText('Lo cocinamos en casa')).toHaveCount(0)
  await control.getByText('¿Lo cocináis en casa?').click()
  const often = control.getByRole('button', { name: 'A menudo' })
  const sometimes = control.getByRole('button', { name: 'A veces' })
  const mark = page.getByTestId('repertoire-mark')
  await expect(often).toHaveAttribute('aria-pressed', 'false')
  await expect(mark).toHaveCount(0)
  await expect(control.getByRole('button', { name: 'Quitar' })).toHaveCount(0)

  // «A menudo»: the mark under the title, at once.
  await often.click()
  await expect(often).toHaveAttribute('aria-pressed', 'true')
  await expect(mark).toHaveText('Lo cocináis')
  expect(state.answers.at(-1)).toEqual({ recipeId: recipe.id, answer: 'often', source: 'receta' })

  // It stays after a reload (the API sends it like `is_favorite`).
  await page.reload()
  await page.getByTestId('repertoire-control').getByText('¿Lo cocináis en casa?').click({ timeout: 15_000 })
  await expect(page.getByTestId('repertoire-control').getByRole('button', { name: 'A menudo' })).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 })
  await expect(page.getByTestId('repertoire-mark')).toBeVisible()

  // «A veces» changes it.
  await page.getByTestId('repertoire-control').getByRole('button', { name: 'A veces' }).click()
  await expect(page.getByTestId('repertoire-control').getByRole('button', { name: 'A veces' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('repertoire-control').getByRole('button', { name: 'A menudo' })).toHaveAttribute('aria-pressed', 'false')
  expect(state.answers.at(-1)).toMatchObject({ answer: 'sometimes', source: 'receta' })

  // «Quitar»: out of the repertoire, also after a reload.
  await page.getByTestId('repertoire-control').getByRole('button', { name: 'Quitar' }).click()
  await expect(page.getByTestId('repertoire-mark')).toHaveCount(0)
  await expect(sometimes).toHaveAttribute('aria-pressed', 'false')
  expect(state.removed).toBe(1)
  await page.reload()
  await expect(page.getByTestId('repertoire-control')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByTestId('repertoire-mark')).toHaveCount(0)
})
