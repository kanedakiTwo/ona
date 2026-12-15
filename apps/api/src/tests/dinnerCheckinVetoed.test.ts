/**
 * PRO-1479 (reviewer, `aviso.dinner_checkin.formula_repetida`, back on
 * 14-dic after PRO-1327): the check-ins all said «basta un toque». It is now
 * vetoed in the guide, and the fixed text no longer says it.
 */
import { describe, expect, it } from 'vitest'
import { dinnerCheckinGuide, formatDinnerCheckin } from '../services/whatsapp/proactive.js'
import { composeGuided, guidedSystemPrompt, MESSAGE_GUIDES, saysVetoed, validateGuided } from '../services/whatsapp/guided.js'

const NAME = 'Pollo asado con patatas'
const TOQUE = /\bun (?:solo )?toque\b|\bone tap\b/i

async function sendInARow(drafts: string[]): Promise<string[]> {
  const spec = dinnerCheckinGuide(NAME)
  const fallback = formatDinnerCheckin(NAME).text
  const sent: string[] = []
  for (const draft of drafts) {
    const r = await composeGuided(spec, fallback, {
      writer: async () => ({ text: draft }),
      overBudget: async () => false,
      context: async () => ({ memory: [], recent: [], previous: [...sent].reverse(), lastAvisos: [...sent].reverse() }),
      userId: null,
    })
    sent.push(r.text)
  }
  return sent
}

describe('the check-in without «basta un toque» (PRO-1479)', () => {
  it('the guide lists it as vetoed and the planner no longer asks for it', () => {
    expect(MESSAGE_GUIDES.dinner_checkin.vetoed?.length).toBeGreaterThan(0)
    const prompt = guidedSystemPrompt('dinner_checkin')
    expect(prompt).toContain('Fórmulas vetadas')
    expect(prompt).toMatch(/basta un toque/)
    expect(dinnerCheckinGuide(NAME).facts.join('\n')).not.toMatch(/toque/i)
  })

  it('the fixed text does not say it, in Spanish nor in English', () => {
    expect(formatDinnerCheckin(NAME).text).not.toMatch(TOQUE)
    expect(formatDinnerCheckin(NAME, 'en').text).not.toMatch(TOQUE)
    expect(saysVetoed(formatDinnerCheckin(NAME).text, MESSAGE_GUIDES.dinner_checkin)).toBe(false)
    expect(saysVetoed(formatDinnerCheckin(NAME, 'en').text, MESSAGE_GUIDES.dinner_checkin)).toBe(false)
  })

  it('a draft that says it is rejected even the first time; others pass', () => {
    const spec = dinnerCheckinGuide(NAME)
    const fallback = formatDinnerCheckin(NAME).text
    for (const t of [
      `Basta un toque: ¿qué tal salió el ${NAME}?`,
      `Con un solo toque me cuentas: ¿qué tal el ${NAME}?`,
      `Bastaría con un toque: ¿cómo salió el ${NAME}?`,
      `Just one tap: how was the ${NAME}?`,
    ])
      expect(validateGuided(t, spec, fallback, []), t).toEqual({ ok: false, reason: 'vetoed_formula' })
    expect(validateGuided(`Y el ${NAME} de esta noche, ¿qué tal salió?`, spec, fallback, [])).toEqual({ ok: true })
  })

  it('several check-ins in a row: at most one says «basta un toque»', async () => {
    // A writer that always reaches for the formula, as the reviewer saw it.
    const sent = await sendInARow([
      `Basta un toque: ¿qué tal salió hoy la cena con el ${NAME}?`,
      `Con un toque me dices: ¿qué tal el ${NAME} de esta noche?`,
      `¿Cómo salió el ${NAME}? Basta un toque abajo.`,
      `Un toque y listo: ¿qué tal el ${NAME}?`,
      `En un toque: ¿cómo os fue con el ${NAME}?`,
      `Bastará con un toque: ¿qué tal la cena de hoy, el ${NAME}?`,
    ])
    expect(sent).toHaveLength(6)
    expect(sent.filter((t) => TOQUE.test(t)).length).toBeLessThanOrEqual(1)
  })
})
