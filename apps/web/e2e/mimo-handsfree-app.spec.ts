/**
 * PRO-1034 «Manos libres» across the app (specs/voice-mode.md): with
 * hands-free on, closing Mimo's panel folds it into a bar and moving around
 * the app doesn't turn it off; the mic stays live, a sentence gets its answer
 * in the bar and «Parar» turns the mic off. Hiding the tab pauses it
 * («Manos libres en pausa · Seguir»). The 5-minute silence rule is pinned in
 * apps/api/src/tests/mimoHandsFreeApp.test.ts.
 *
 * The mic is simulated: an oscillator, silent until `__mic.speak(ms)` turns
 * it up (the recorder hears "speech"). STT, the assistant and the voice are
 * mocked.
 */
import { test, expect, type Page } from '@playwright/test'
import { registerFreshUser, completeOnboarding } from './_helpers'

const API_URL = process.env.API_URL ?? 'http://localhost:8765'

test.use({ viewport: { width: 390, height: 844 } })

type MicWindow = {
  __mic: { tracks: MediaStreamTrack[]; gains: GainNode[]; speak: (ms: number) => void }
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const mic: MicWindow['__mic'] = {
      tracks: [],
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
        mic.tracks.push(...dest.stream.getAudioTracks())
        return dest.stream
      }
    }
    // The browser voice "speaks" at once (headless Chromium may never end an utterance).
    if ('speechSynthesis' in window) {
      window.speechSynthesis.speak = (u: SpeechSynthesisUtterance) => {
        setTimeout(() => u.onend?.call(u, new Event('end') as SpeechSynthesisEvent), 50)
      }
    }
  })
  await page.route(`${API_URL}/tts/voices`, (route) => route.fulfill({ json: { enabled: false, voices: [], defaultVoice: null } }))
  await registerFreshUser(page)
  if (page.url().includes('/onboarding')) await completeOnboarding(page)
})

/** The newest mic track is live (Mimo is listening right now). */
const lastTrackState = (page: Page) =>
  page.evaluate(() => {
    const t = (window as unknown as MicWindow).__mic.tracks
    return t.length ? t[t.length - 1].readyState : 'none'
  })
const allTracksEnded = (page: Page) =>
  page.evaluate(() => (window as unknown as MicWindow).__mic.tracks.every((t) => t.readyState === 'ended'))

async function startHandsFreeAndFold(page: Page) {
  await page.goto('/menu')
  await page.getByTestId('mimo-button').click()
  const panel = page.getByTestId('mimo-panel')
  await expect(panel).toBeVisible()
  await panel.getByTestId('mimo-handsfree').click()
  await expect(panel.getByTestId('mimo-handsfree')).toHaveAttribute('aria-pressed', 'true')
  await expect(panel.getByTestId('mimo-listening')).toBeVisible()

  // Closing the panel folds it: hands-free goes on, in the bar.
  await page.getByRole('button', { name: 'Cerrar' }).click()
  await expect(panel).toHaveCount(0)
  const bar = page.getByTestId('mimo-bar')
  await expect(bar).toBeVisible()
  await expect(bar.getByTestId('mimo-handsfree')).toHaveAttribute('aria-pressed', 'true')
  return bar
}

test('hands-free survives closing the panel and moving around; a sentence is answered in the bar; «Parar» ends it', async ({ page }) => {
  test.setTimeout(90_000)
  let sttCalls = 0
  await page.route('**/stt', (route) => {
    sttCalls++
    return route.fulfill({ json: { text: '¿Qué cenamos el martes?' } })
  })
  const chats: any[] = []
  await page.route('**/assistant/*/chat', (route) => {
    chats.push(route.request().postDataJSON())
    return route.fulfill({
      json: {
        message: 'He puesto lentejas el martes para cenar.',
        uiHint: 'menu',
        actionTaken: true,
        data: { change: { date: '2026-12-15', meal: 'dinner', dish: 'Lentejas' } },
      },
    })
  })

  const bar = await startHandsFreeAndFold(page)

  // Through the app's own tab bar (no reload): still on, mic still live.
  await Promise.all([
    page.waitForURL(/\/recipes(\?|$)/),
    page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('link', { name: 'Recetas' }).click(),
  ])
  await expect(bar.getByTestId('mimo-handsfree')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('mimo-button')).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => lastTrackState(page)).toBe('live')
  await expect(bar.getByTestId('mimo-handsfree')).toContainText('Escuchando')
  // «Opinión» steps aside while hands-free is on.
  await expect(page.getByTestId('feedback-button')).toHaveCount(0)

  // Somebody speaks: transcribed, asked from /recipes, answered in the bar with what changed.
  await page.evaluate(() => (window as unknown as MicWindow).__mic.speak(800))
  await expect(bar.getByTestId('mimo-bar-phrase')).toHaveText('He puesto lentejas el martes para cenar.', { timeout: 15_000 })
  await expect(bar.getByTestId('mimo-change')).toContainText('Martes, cena: Lentejas')
  expect(sttCalls).toBe(1)
  expect(chats[0]).toMatchObject({ message: '¿Qué cenamos el martes?', mode: 'voice', context: { path: '/recipes' } })

  // After answering, Mimo listens again.
  await expect(bar.getByTestId('mimo-handsfree')).toContainText('Escuchando', { timeout: 10_000 })
  await expect.poll(() => lastTrackState(page)).toBe('live')

  // «Parar»: hands-free off, the mic track ended, the bar gone.
  await bar.getByTestId('mimo-stop').click()
  await expect(bar).toHaveCount(0)
  await expect(page.getByTestId('mimo-button')).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(() => allTracksEnded(page)).toBe(true)
})

test('hiding the tab pauses hands-free; «Seguir» listens again', async ({ page }) => {
  test.setTimeout(60_000)
  const bar = await startHandsFreeAndFold(page)
  await expect.poll(() => lastTrackState(page)).toBe('live')

  const setVisibility = (state: 'hidden' | 'visible') =>
    page.evaluate((s) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s })
      document.dispatchEvent(new Event('visibilitychange'))
    }, state)

  await setVisibility('hidden')
  await expect.poll(() => allTracksEnded(page)).toBe(true)
  await setVisibility('visible')

  // Still on, but paused: one tap to go on.
  await expect(bar.getByTestId('mimo-handsfree')).toHaveAttribute('aria-pressed', 'true')
  await expect(bar.getByTestId('mimo-handsfree')).toContainText('En pausa')
  await expect(bar.getByTestId('mimo-resume')).toContainText('Manos libres en pausa · Seguir')
  await page.waitForTimeout(500)
  expect(await allTracksEnded(page)).toBe(true)

  await bar.getByTestId('mimo-resume').click()
  await expect(bar.getByTestId('mimo-handsfree')).toContainText('Escuchando')
  await expect.poll(() => lastTrackState(page)).toBe('live')
})
