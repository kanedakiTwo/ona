/**
 * PRO-1464: quitar un ingrediente o la sal de una receta reescribe los pasos
 * que los nombran (hogares de prueba, la lubina «sin sal» del 2026-12-25 y la
 * crema de calabacín del 12-dic). El camino entero, contra Postgres, en
 * `recipeStepRewrite.smoke.ts`.
 */
import { describe, expect, it } from 'vitest'
import { stepWithout, stepsWithout, stepNames } from '../services/assistant/recipeStepRewrite.js'

const lubina = [
  'Precalentar el horno a 200 ºC.',
  'Pelar la patata y laminarla.',
  'Colocar la patata en la bandeja con un chorro de aceite. Sazonar con sal y pimienta negra.',
  'Salpimentar la lubina y ponerla sobre la patata.',
  'Hornear 15 minutos.',
]

describe('stepsWithout (PRO-1464)', () => {
  it('la lubina sin sal ni patata: ningún paso las nombra', () => {
    const r = stepsWithout(lubina.map((text) => ({ text })), ['Sal', 'Patata'], ['Lubina', 'Aceite de oliva virgen extra', 'Pimienta negra'])
    const texts = r.steps.map((s) => s.text)
    for (const t of texts) {
      expect(t).not.toMatch(/patata/i)
      expect(t).not.toMatch(/\bsal\b|salpiment|\bsalar\b/i)
    }
    expect(texts[0]).toBe('Precalentar el horno a 200 ºC.')
    expect(texts).toContain('Sazonar con pimienta negra.')
    expect(texts).toContain('Sazonar con pimienta la lubina y ponerla.')
    expect(texts.at(-1)).toBe('Hornear 15 minutos.')
    // «Pelar la patata y laminarla» se va entero.
    expect(r.steps).toHaveLength(4)
    expect(r.changes.some((c) => c.startsWith('quitado el paso 2'))).toBe(true)
  })

  it('la crema de calabacín: «Añadir la patata y 600 ml de agua, salar y cocer»', () => {
    const step = 'Añadir la patata y 600 ml de agua, salar y cocer 20 minutos.'
    expect(stepWithout(stepWithout(step, 'Patata')!, 'Sal')).toBe('Añadir 600 ml de agua y cocer 20 minutos.')
  })

  it('sale de una enumeración sin romper la frase', () => {
    expect(stepWithout('Sofreír la cebolla, el ajo y la patata.', 'Patata')).toBe('Sofreír la cebolla y el ajo.')
    expect(stepWithout('Sofreír la cebolla, la patata y el ajo.', 'Patatas')).toBe('Sofreír la cebolla y el ajo.')
    expect(stepWithout('Añadir el agua y una pizca de sal.', 'Sal gruesa')).toBe('Añadir el agua.')
    expect(stepWithout('Salpimentarla por los dos lados.', 'Sal')).toBe('Sazonarla con pimienta por los dos lados.')
    expect(stepWithout('Rallar el limón. Remover.', 'Limón')).toBe('Remover.')
  })

  it('no toca lo que no nombra el ingrediente: salsa, salmón, saltear', () => {
    const step = 'Saltear el salmón y servir con la salsa.'
    expect(stepWithout(step, 'Sal')).toBe(step)
    expect(stepNames(step, 'Sal')).toBe(false)
  })

  it('un nombre que otro ingrediente de la receta también lleva se deja', () => {
    const r = stepsWithout([{ text: 'Picar la cebolla.' }], ['Cebolla morada'], ['Cebolla'])
    expect(r.steps[0].text).toBe('Picar la cebolla.')
    expect(r.changes).toEqual([])
  })

  it('guarda lo demás de cada paso (tiempos, referencias)', () => {
    const r = stepsWithout([{ text: 'Cocer con sal 10 minutos. Escurrir.', durationMin: 10 }, { text: 'Echar la sal.', durationMin: null }], ['Sal'])
    expect(r.steps).toEqual([{ text: 'Cocer 10 minutos. Escurrir.', durationMin: 10 }])
  })
})
