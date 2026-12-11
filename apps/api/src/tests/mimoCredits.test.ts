/**
 * Mimo's credits (Miguel, 2026-12-11; specs/billing.md → «Créditos de Mimo»):
 * the monthly cap is in euros inside (6 € Esencial, 15 € Plus) and the user
 * only ever sees credits, 1.000 per euro of real cost.
 */
import { describe, expect, it } from 'vitest'
import {
  FREE_PLAN,
  MIMO_CREDITS_PER_EUR,
  MIMO_PLAN_CAP_EUR,
  MIMO_PLAN_CREDITS,
  PAID_PLANS,
  PLAN_CAPS_NOTE,
  PLAN_FEATURE_GROUPS,
  formatMimoCredits,
  mimoCreditsFromEur,
  mimoCreditsFromMicros,
} from '@ona/shared'

describe('the scale', () => {
  it('1.000 credits per euro: Esencial 6.000, Plus 15.000', () => {
    expect(MIMO_CREDITS_PER_EUR).toBe(1000)
    expect(MIMO_PLAN_CAP_EUR).toEqual({ esencial: 6, plus: 15 })
    expect(MIMO_PLAN_CREDITS).toEqual({ esencial: 6000, plus: 15000 })
  })

  it('euros → whole credits (rounded); spent micro-euros → whole credits (rounded down: never full before it is)', () => {
    expect(mimoCreditsFromEur(6)).toBe(6000)
    expect(mimoCreditsFromEur(4.9996)).toBe(5000)
    expect(mimoCreditsFromEur(0)).toBe(0)
    expect(mimoCreditsFromMicros(2_350_000)).toBe(2350)
    expect(mimoCreditsFromMicros(5_999_999)).toBe(5999)
    expect(mimoCreditsFromMicros(999)).toBe(0)
    expect(mimoCreditsFromMicros(-5)).toBe(0)
  })

  it('the formatter always groups with a dot, also four figures', () => {
    expect(formatMimoCredits(6000)).toBe('6.000')
    expect(formatMimoCredits(15000)).toBe('15.000')
    expect(formatMimoCredits(2350)).toBe('2.350')
    expect(formatMimoCredits(1234567)).toBe('1.234.567')
    expect(formatMimoCredits(999)).toBe('999')
    expect(formatMimoCredits(0)).toBe('0')
    expect(formatMimoCredits(1999.6)).toBe('2.000')
  })
})

describe('the plans table tells the credits, never euros of the cap', () => {
  const rows = PLAN_FEATURE_GROUPS.flatMap((g) => g.features)
  const row = (label: string) => rows.find((f) => f.label === label)!

  it('a row «Créditos de Mimo al mes»: Gratis no, Esencial 6.000, Plus 15.000', () => {
    expect(row('Créditos de Mimo al mes')).toMatchObject({ gratis: false, esencial: '6.000', plus: '15.000' })
    expect(row('Créditos de Mimo al mes').detail).toMatch(/cada respuesta gasta según lo que cuesta pensarla/i)
  })

  it('chat in the app and on WhatsApp, voice, imports and Mimo writing to you are in both paid plans', () => {
    for (const label of ['Chat con Mimo en la app', 'Chat con Mimo por WhatsApp', 'Hablar con Mimo por voz', 'Importar recetas', 'Mimo te escribe por WhatsApp']) {
      expect(row(label), label).toMatchObject({ gratis: false, esencial: true, plus: true })
    }
    expect(JSON.stringify(PLAN_FEATURE_GROUPS)).not.toMatch(/tope/i)
  })

  it('the only difference between Esencial and Plus is the credits (Miguel, 2026-12-11: voice in both)', () => {
    const differ = rows.filter((f) => f.esencial !== f.plus).map((f) => f.label)
    expect(differ).toEqual(['Créditos de Mimo al mes'])
  })

  it('the highlights: Esencial says its 6.000 credits, voice and that Mimo writes to you; Plus only its 15.000', () => {
    const [esencial, plus] = PAID_PLANS
    expect(esencial.highlights.join(' ')).toContain('6.000 créditos')
    expect(esencial.highlights.join(' ')).toContain('voz')
    expect(esencial.highlights.some((h) => h.startsWith('Mimo te escribe por WhatsApp'))).toBe(true)
    expect(plus.highlights).toEqual(['Todo lo de Esencial', '15.000 créditos de Mimo al mes: dos veces y media más'])
    expect(MIMO_PLAN_CAP_EUR.plus / MIMO_PLAN_CAP_EUR.esencial).toBe(2.5)
    expect(plus.tagline).not.toMatch(/se adelante|cocinar hablando/)
  })

  it('Esencial leads with what whoever stays on Gratis loses: the week made by itself every Thursday; importing comes lower', () => {
    const [esencial] = PAID_PLANS
    expect(esencial.highlights[0]).toBe('La semana, hecha sola cada jueves')
    expect(FREE_PLAN.leavesOut).toContain('sin piloto automático')
    const importing = esencial.highlights.findIndex((h) => h.startsWith('Importar recetas'))
    expect(importing).toBeGreaterThan(0)
  })

  it('the caps note: what spends credits and what doesn’t, the 1st, and no euros', () => {
    expect(PLAN_CAPS_NOTE).toContain('créditos')
    expect(PLAN_CAPS_NOTE).toContain('día 1')
    expect(PLAN_CAPS_NOTE).toContain('«¿qué hay hoy?»')
    expect(PLAN_CAPS_NOTE).toMatch(/importar recetas y la voz/i)
    expect(PLAN_CAPS_NOTE).not.toContain('€')
  })
})
