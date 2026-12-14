/**
 * Sign-up only on the web (Miguel, 2026-12-11, prueba de cero point 15):
 * /onboarding no longer offers «Por WhatsApp» (Mimo asking in the chat) nor
 * waits for the chat. With WhatsApp available, and even with the number
 * already linked (whoever wrote to Mimo first gets the web sign-up link with
 * it linked), the page opens on the web questions. /whatsapp/* is mocked.
 */
import { test, expect, type Route } from '@playwright/test'
import { registerFreshUser } from './_helpers'

test.use({ viewport: { width: 390, height: 844 } })

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})

for (const linked of [false, true]) {
  test(`WhatsApp available${linked ? ' and linked' : ''}: the sign-up is the web questions, with no WhatsApp option`, async ({ page }) => {
    test.setTimeout(60_000)
    await page.route('**/whatsapp/status', (route) =>
      json(route, {
        available: true,
        linked,
        phone: linked ? '+34600000000' : null,
        notify: false,
        prefs: {},
        chatLink: linked ? 'https://wa.me/15550001111' : null,
        nudge: false,
      }),
    )
    const codes: string[] = []
    page.on('request', (r) => {
      if (/\/whatsapp\/link-code$/.test(r.url())) codes.push(r.method())
    })
    await registerFreshUser(page)
    await page.goto('/onboarding')

    await expect(page.getByRole('heading', { name: /cuántos coméis en casa/i })).toBeVisible({ timeout: 15_000 })
    await expect(page.getByTestId('onboarding-channel')).toHaveCount(0)
    await expect(page.getByTestId('onboarding-whatsapp-linked')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /por whatsapp/i })).toHaveCount(0)
    await expect(page.locator('body')).not.toContainText('Mimo te pregunta en el chat')
    // The first question has nowhere to go back to: «Atrás» is disabled (and invisible).
    const back = page.getByRole('button', { name: 'Atrás', includeHidden: true })
    await expect(back).toBeDisabled()
    await expect(back).toBeHidden()
    expect(codes).toEqual([])
  })
}
