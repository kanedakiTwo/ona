/**
 * PRO-1450 · La línea de preguntar antes de dar comida a alguien nuevo
 * (`ASK_FIRST_RULE`, PRO-1403) va en el prompt de Mimo, web y WhatsApp: al
 * principio del bloque del hogar, detrás del bloque fijo en caché, que no
 * cambia (ni una letra de la línea en él).
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { buildChatRequest, buildFixedBlock } from '../services/assistant/engine.js'
import { ASK_FIRST_RULE, buildSystemParts, buildSystemPrompt, knowledgeBaseReady } from '../services/assistant/systemPrompt.js'

beforeAll(async () => {
  await knowledgeBaseReady
})

const LINE = ASK_FIRST_RULE.slice(2)
const CTX = 'Hoy es jueves 2026-12-10 (dayIndex 3), son las 20:10 en Madrid.\nHogar: 2 adultos + 2 niños (2–10 años)'

describe('la línea de preguntar antes, en el bloque del hogar', () => {
  for (const mode of ['text', 'voice', 'whatsapp'] as const) {
    it(`${mode}: abre el bloque del hogar y no está en las instrucciones`, () => {
      const { instructions, context } = buildSystemParts(CTX, mode)
      expect(context).toBe(`${LINE}\n\nDatos del usuario:\n${CTX}`)
      expect(instructions).not.toContain(LINE)
      expect(instructions).not.toContain('Antes de proponer comida para alguien concreto')
      expect(buildSystemPrompt(CTX, mode)).toBe(`${instructions}\n\n${LINE}\n\nDatos del usuario:\n${CTX}`)
    })
  }

  for (const mode of ['text', 'whatsapp'] as const) {
    it(`${mode}: la petición de Mimo la lleva en el segundo bloque y el bloque fijo es el de siempre`, () => {
      const req = buildChatRequest({ mode, userContext: CTX, history: [], message: 'Viene mi hermana a cenar, ¿hago tiramisú?', images: [] })
      expect(req.system).toHaveLength(2)
      expect(req.system[1]).toEqual({ type: 'text', text: `${LINE}\n\nDatos del usuario:\n${CTX}` })
      const fixed = buildFixedBlock({ mode })
      expect(JSON.stringify({ tools: req.tools, instructions: req.system[0] })).toBe(JSON.stringify({ tools: fixed.tools, instructions: fixed.instructions }))
      expect(JSON.stringify(req.system[0])).not.toContain('alguien concreto que no esta en la ficha')
    })
  }

  it('el onboarding por voz no la lleva', () => {
    expect(buildSystemParts(CTX, 'onboarding').context).toBe(`Datos del usuario:\n${CTX}`)
  })
})
