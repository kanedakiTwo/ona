/**
 * «Primeros pasos» (2026-12-15): five steps in this order — the menu, Compra,
 * Recetas, Perfil and Mimo — and four for who already talks to Mimo by
 * WhatsApp (without Mimo's button). Where people leave it is counted by step
 * in /admin/usage (`breakdown` of first_steps_skipped / _completed).
 * The texts and what each step lights up: apps/web/e2e/first-steps.spec.ts.
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('../db/connection.js', () => ({ db: {}, pool: {} }))

import { FIRST_STEP_KEYS, firstStepKeysFor, isFirstStepKey } from '@ona/shared'
import { firstStepText, firstStepsFor, FIRST_STEPS, FIRST_STEPS_DONE_LABEL } from '../../../web/src/lib/firstSteps'
import { BREAKDOWN_EVENTS } from '../services/usageReport.js'

describe('first steps', () => {
  it('five steps; four by WhatsApp, without Mimo', () => {
    expect(FIRST_STEP_KEYS).toEqual(['menu', 'compra', 'recetas', 'perfil', 'mimo'])
    expect(firstStepKeysFor(false)).toEqual(FIRST_STEP_KEYS)
    expect(firstStepKeysFor(true)).toEqual(['menu', 'compra', 'recetas', 'perfil'])
    // PRO-1569: on Gratis Mimo rests, so the tour doesn't offer it either.
    expect(firstStepKeysFor(false, true)).toEqual(['menu', 'compra', 'recetas', 'perfil'])
    expect(firstStepsFor(false, true).map((s) => s.key)).toEqual(['menu', 'compra', 'recetas', 'perfil'])
    expect(isFirstStepKey('perfil')).toBe(true)
    expect(isFirstStepKey('otro')).toBe(false)
  })

  it('the web draws the same steps, with the approved titles and «Ver mi menú» at the end', () => {
    expect(FIRST_STEPS.map((s) => s.key)).toEqual([...FIRST_STEP_KEYS])
    expect(firstStepsFor(true).map((s) => s.title)).toEqual([
      'Este es tu menú de la semana',
      'La lista de la compra se hace sola',
      'Tus recetas también caben',
      'En Perfil, vuestra casa',
    ])
    expect(FIRST_STEPS_DONE_LABEL).toBe('Ver mi menú')
    // Nothing asks to tap what the guide covers.
    for (const s of FIRST_STEPS) expect(`${s.title} ${s.text}`).not.toMatch(/Tócalo|Este es el próximo/)
  })

  it('step 1 says the first dish is today, or names its day', () => {
    expect(firstStepText(true, 2)).toMatch(/^El primer plato es el de hoy: pulsa Empezar a cocinar/)
    expect(firstStepText(true, 2)).toMatch(/También puedes imprimirlo y ponerlo en la nevera\.$/)
    expect(firstStepText(false, 3)).toMatch(/^El primer plato es el del jueves: pulsa Empezar a cocinar/)
    expect(firstStepText(false, null)).toBe(firstStepText(true))
  })

  it('/admin/usage breaks them down by step', () => {
    expect(BREAKDOWN_EVENTS).toContain('first_steps_skipped')
    expect(BREAKDOWN_EVENTS).toContain('first_steps_completed')
  })
})
