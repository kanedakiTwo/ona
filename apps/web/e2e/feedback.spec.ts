/**
 * «Danos tu opinión» (specs/feedback.md, 2026-12-11): no floating pill any
 * more. On a phone it's a line at the end of Perfil; on a computer, an item at
 * the bottom of the left menu. Both open Mimo, who asks first, in its words.
 * (What the person answers reaches Admin → Opiniones through Mimo's
 * `leave_feedback`: apps/api/src/tests/feedbackInvite.test.ts.)
 */

import { test, expect } from '@playwright/test'
import { completeOnboarding, registerFreshUser } from './_helpers'

const INVITE = /¿Me das tu opinión\? Cuéntame lo que te sobra/

test('phone: no floating «Opinión»; Perfil → «Danos tu opinión» → Mimo asks', async ({ page }) => {
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)

  await page.goto('/shopping')
  await expect(page.getByTestId('mimo-button')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByTestId('feedback-button')).toHaveCount(0)

  await page.goto('/profile')
  const row = page.getByTestId('profile-feedback')
  await expect(row).toBeVisible({ timeout: 15_000 })
  await row.click()
  const messages = page.getByTestId('mimo-messages')
  await expect(messages).toContainText(INVITE)
  // Twice in a row → said once.
  await page.keyboard.press('Escape')
  await page.goto('/profile')
  await page.getByTestId('profile-feedback').click()
  await expect(page.getByTestId('mimo-messages').getByText(INVITE)).toHaveCount(1)
})

test('computer: the left menu has «Danos tu opinión» and it opens Mimo asking', async ({ page }) => {
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)

  await page.goto('/recipes')
  const item = page.getByTestId('sidebar-feedback')
  await expect(item).toBeVisible({ timeout: 15_000 })
  await expect(item).toHaveText('Danos tu opinión')
  await item.click()
  await expect(page.getByTestId('mimo-messages')).toContainText(INVITE)
})
