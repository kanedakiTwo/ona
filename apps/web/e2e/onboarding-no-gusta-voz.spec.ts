/**
 * PRO-1506 · The microphone of «¿Y algo que no os guste nada?» (sign-up,
 * step 3), the one of «¿Qué soléis cocinar en casa?»: an iPad whose keyboard
 * has no microphone (2026-12-17). At 810×1080 it shows without scrolling;
 * «nada de coliflor» becomes the tag «coliflor»; without voice, no button.
 *
 * The mic is simulated: an oscillator, silent until `__mic.speak(ms)` turns
 * it up (the recorder hears "speech"). `/stt` is mocked.
 */
import { test, expect } from '@playwright/test'
import { registerFreshUser, walkAltaToRestrictions } from './_helpers'

type MicWindow = { __mic: { gains: GainNode[]; speak: (ms: number) => void } }

test.use({ viewport: { width: 810, height: 1080 } })

const MIC = 'Decir en voz alta lo que no os gusta'

test('the microphone at step 3: «nada de coliflor» → the tag «coliflor», visible without scrolling', async ({ page }) => {
  test.setTimeout(90_000)
  await page.addInitScript(() => {
    const mic: MicWindow['__mic'] = {
      gains: [],
      speak(ms: number) {
        const g = mic.gains[mic.gains.length - 1]
        g.gain.value = 0.5
        setTimeout(() => (g.gain.value = 0), ms)
      },
    }
    ;(window as unknown as MicWindow).__mic = mic
    if (navigator.mediaDevices) {
      navigator.mediaDevices.getUserMedia = async () => {
        const ctx = new AudioContext()
        const dest = ctx.createMediaStreamDestination()
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        gain.gain.value = 0
        osc.connect(gain).connect(dest)
        osc.start()
        mic.gains.push(gain)
        return dest.stream
      }
    }
  })
  let sttCalls = 0
  await page.route('**/stt', (route) => {
    sttCalls++
    return route.fulfill({ json: { text: 'Nada de coliflor.' } })
  })
  await registerFreshUser(page)
  await page.goto('/onboarding')
  await walkAltaToRestrictions(page)

  const button = page.getByRole('button', { name: MIC })
  await expect(button).toBeVisible()
  await expect(button).toBeInViewport({ ratio: 1 })
  expect(await page.evaluate(() => window.scrollY)).toBe(0)

  await button.click()
  const stop = page.getByRole('button', { name: 'Parar de grabar' })
  await expect(stop).toBeVisible()
  // «Empezar» waits while it listens.
  await expect(page.getByRole('button', { name: /^empezar$/i })).toBeDisabled()
  // They speak, then the silence ends the recording by itself.
  await page.evaluate(() => (window as unknown as MicWindow).__mic.speak(600))

  await expect(page.getByRole('button', { name: 'Quitar coliflor' })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByTestId('dislike-tag')).toHaveText(['coliflor'])
  expect(sttCalls).toBe(1)
  await expect(page.getByRole('button', { name: /^empezar$/i })).toBeEnabled()
})

test('without voice in the browser the microphone does not show', async ({ page }) => {
  test.setTimeout(60_000)
  await page.addInitScript(() => {
    delete (window as unknown as { MediaRecorder?: unknown }).MediaRecorder
  })
  await registerFreshUser(page)
  await page.goto('/onboarding')
  await walkAltaToRestrictions(page)
  await expect(page.getByLabel('¿Y algo que no os guste nada?')).toBeVisible()
  await expect(page.getByRole('button', { name: MIC })).toHaveCount(0)
})
