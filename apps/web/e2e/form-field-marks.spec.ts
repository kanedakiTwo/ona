/**
 * PRO-1103: every field of /register and /recipes/new carries its mark —
 * « *» when required, « (opcional)» when not — and both forms end with
 * «* Obligatorio». Fails as soon as a field of either screen loses its mark.
 */
import { test, expect } from '@playwright/test'
import { completeOnboarding, registerFreshUser } from './_helpers'
import { unmarkedFields } from './_fieldMarks'

test('/register: every field is marked', async ({ page }) => {
  await page.goto('/register')
  const form = page.locator('form')
  await expect(form.getByRole('checkbox', { name: 'Tengo 14 años o más' })).toBeVisible()

  expect(await unmarkedFields(form)).toEqual([])
  // The asterisk is CSS with empty alt text: labels and names stay as they were.
  await expect(form.getByLabel('Email', { exact: true })).toHaveAttribute('required', '')
  const star = await form.locator('label [data-field-mark="required"]').first().evaluate((el) => getComputedStyle(el, '::after').content)
  expect(star).toContain('*')
  await expect(form.locator('[data-field-mark="required"]')).toHaveCount(4)
  await expect(form.locator('[data-field-mark="optional"]')).toHaveCount(1)
  await expect(form.locator('[data-required-note]')).toHaveText('* Obligatorio')
})

test('/recipes/new: every field is marked', async ({ page }) => {
  test.setTimeout(90_000)
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)

  await page.goto('/recipes/new')
  const form = page.locator('form', { has: page.locator('#recipe-name') })
  await expect(form.locator('#recipe-name')).toBeVisible({ timeout: 15_000 })

  // PRO-1114: name, ingredients and steps in sight with « *»; the rest in
  // «Más opciones (opcional)», checked open.
  const more = form.getByRole('button', { name: /más opciones/i })
  await expect(more).toContainText('(opcional)')
  await expect(form.locator('label[for="recipe-name"] [data-field-mark="required"]')).toHaveCount(1)
  for (const title of ['Ingredientes', 'Pasos']) {
    await expect(form.getByRole('heading', { name: title, exact: true }).locator('[data-field-mark="required"]')).toHaveCount(1)
  }
  expect(await unmarkedFields(form)).toEqual([])
  await more.click()
  expect(await unmarkedFields(form)).toEqual([])
  await expect(form.locator('label[for="recipe-tags"]')).toContainText('(opcionales)')
  // No «(opcional)» left in a placeholder: it lives in the label.
  for (const placeholder of await form.locator('[placeholder]').evaluateAll((els) => els.map((e) => e.getAttribute('placeholder')))) {
    expect(placeholder).not.toMatch(/opcional/i)
  }
  await expect(form.locator('[data-required-note]')).toHaveText('* Obligatorio')
})
