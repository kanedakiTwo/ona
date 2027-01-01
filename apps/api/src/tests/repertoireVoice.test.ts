/**
 * The microphone of «¿Qué soléis cocinar en casa?» (specs/taste.md): it must
 * not cut off someone who stops to think between two dishes. With 1.8 s of
 * silence (until 2026-12-11) it stopped mid-answer.
 */
import { describe, expect, it } from 'vitest'
import { REPERTOIRE_RECORDER } from '../../../web/src/lib/repertoireVoice'

describe('the microphone of «¿Qué soléis cocinar en casa?»', () => {
  it('waits for whoever stops to think', () => {
    expect(REPERTOIRE_RECORDER.silenceMs).toBeGreaterThanOrEqual(6000)
    expect(REPERTOIRE_RECORDER.noSpeechMs).toBeGreaterThanOrEqual(15_000)
  })

  it('leaves room for a long answer', () => {
    expect(REPERTOIRE_RECORDER.maxMs).toBeGreaterThanOrEqual(90_000)
    expect(REPERTOIRE_RECORDER.maxMs).toBeGreaterThan(REPERTOIRE_RECORDER.noSpeechMs)
  })
})
