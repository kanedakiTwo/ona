/**
 * PRO-1449 (D-1074) · La oferta de los tres alimentos cuando alguien le
 * cuenta a Mimo que está embarazada, con el texto de Legal, y un test por
 * cada condición de Legal (C1 a C4).
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('../db/connection.js', () => ({ db: {}, pool: {} }))

import {
  THREE_FOODS,
  THREE_FOODS_OFFER,
  THREE_FOODS_OFFER_KEY,
  THREE_FOODS_RULE,
  planThreeFoodsTurn,
  prepareThreeFoodsTurn,
  saysOwnPregnancy,
  threeFoodsAccepted,
  withThreeFoodsOffer,
  type ThreeFoodsDeps,
} from '../services/assistant/threeFoodsOffer.js'
import { houseRulesBlock, type HouseRules } from '../services/assistant/houseRules.js'
import { buildSystemParts } from '../services/assistant/systemPrompt.js'
import { chatSavable, deletedNotice, savedNotice } from '../services/chatAllergies.js'
import { compileRestrictions, violatesRestrictions } from '../services/dietaryRestrictions.js'
import type { ChatMessage } from '../services/assistant/types.js'

const LEGAL =
  'Lo que puedes comer en el embarazo te lo dice tu matrona o tu médico, y lo que te indiquen lo aplico. Si quieres, ya desde ahora dejo fuera de lo que cocina la casa el queso de leche cruda, el embutido curado y el pescado crudo, sin decir de quién ni por qué. ¿Lo hago?'
const SAYS = 'Mimo, te cuento una cosa: estoy embarazada, de 7 semanas. Aún no lo sabe nadie.'
const HEALTH_WORDS = /embaraz|salud|seguridad|riesgo|listeria|toxoplasm|anisakis|medic|matrona/i

/** Una cuenta en memoria: lo que la tabla y las alergias del chat guardarían. */
function account(opts: { canSave?: boolean } = {}) {
  const state = { offered: false, saved: [] as string[], stamps: 0, saves: [] as string[][] }
  const deps: ThreeFoodsDeps = {
    offered: async () => state.offered,
    stamp: async () => {
      if (state.offered) return false
      state.offered = true
      state.stamps += 1
      return true
    },
    saved: async () => state.saved,
    canSave: async () => opts.canSave ?? true,
    save: async (items) => {
      state.saves.push(items)
      state.saved.push(...items)
      return `Guardado en la ficha: ${items.join(', ')}.`
    },
  }
  return { state, deps }
}

/** Un turno: lo que hace el código antes del modelo y la respuesta que sale. */
async function turn(a: ReturnType<typeof account>, message: string, history: ChatMessage[], modelReply = 'Enhorabuena. Eso, mejor con tu matrona.') {
  const t = await prepareThreeFoodsTurn('ana', message, history, a.deps)
  const reply = t.offer ? withThreeFoodsOffer(modelReply) : modelReply
  history.push({ role: 'user', content: message }, { role: 'assistant', content: reply })
  return { ...t, reply }
}

describe('el texto de Legal', () => {
  it('es literal, con la derivación primero y sin motivo ni adjetivos de salud', () => {
    expect(THREE_FOODS_OFFER).toBe(LEGAL)
    expect(THREE_FOODS_OFFER.indexOf('matrona')).toBeLessThan(THREE_FOODS_OFFER.indexOf('dejo fuera'))
    expect(THREE_FOODS_OFFER).not.toMatch(/seguridad|riesgo|listeria|toxoplasm|anisakis|peligro/i)
  })

  it('la respuesta la lleva siempre: al final si el modelo no la escribió, y nunca dos veces', () => {
    expect(withThreeFoodsOffer('Enhorabuena.')).toBe(`Enhorabuena.\n\n${LEGAL}`)
    expect(withThreeFoodsOffer(`Enhorabuena. ${LEGAL}`)).toBe(`Enhorabuena. ${LEGAL}`)
    expect(withThreeFoodsOffer('')).toBe(LEGAL)
  })
})

describe('cuándo se ofrece', () => {
  it('cuando lo dice ella de sí misma', () => {
    expect(saysOwnPregnancy(SAYS)).toBe(true)
    expect(saysOwnPregnancy('Me he quedado embarazada!')).toBe(true)
    expect(saysOwnPregnancy('estoy de 12 semanas, qué ceno?')).toBe(true)
    expect(saysOwnPregnancy('Mi mujer está embarazada')).toBe(false)
    expect(saysOwnPregnancy('¿Y si estuviera embarazada, qué cambiarías?')).toBe(false)
    expect(saysOwnPregnancy('No estoy embarazada, es para mi hermana')).toBe(false)
    expect(saysOwnPregnancy('¿qué cenamos hoy?')).toBe(false)
  })

  it('el primer turno deja la nota, sella la oferta y la respuesta la lleva', async () => {
    const a = account()
    const t = await turn(a, SAYS, [])
    expect(t.offer).toBe(true)
    expect(t.note).toContain(LEGAL)
    expect(t.reply).toContain(LEGAL)
    expect(a.state.stamps).toBe(1)
    expect(a.state.saves).toEqual([])
  })

  it('donde no se guardan alergias (Telegram, un script) no se ofrece ni se sella', async () => {
    const a = account({ canSave: false })
    const t = await turn(a, SAYS, [])
    expect(t).toMatchObject({ note: null, offer: false })
    expect(a.state.offered).toBe(false)
  })

  it('con un fallo de la base, el turno sigue como siempre', async () => {
    const a = account()
    a.deps.offered = async () => {
      throw new Error('db down')
    }
    expect(await prepareThreeFoodsTurn('ana', SAYS, [], a.deps)).toEqual({ note: null, offer: false })
  })

  it('si ya están los tres guardados, no se ofrece', () => {
    expect(planThreeFoodsTurn({ message: SAYS, history: [], offered: false, saved: ['sin gluten', ...THREE_FOODS] })).toEqual({ kind: 'none' })
  })
})

describe('C1 · si dice que no o no contesta, no se vuelve a ofrecer, ni en otra conversación', () => {
  it('«no» → no guarda nada; lo vuelve a contar en otra conversación → no hay oferta', async () => {
    const a = account()
    const h: ChatMessage[] = []
    await turn(a, SAYS, h)
    const no = await turn(a, 'No, gracias', h)
    expect(no).toMatchObject({ note: null, offer: false })
    expect(a.state.saves).toEqual([])
    // Otra conversación: historia vacía, la misma cuenta.
    const again = await turn(a, 'Hola Mimo, estoy embarazada de 9 semanas, ¿qué ceno?', [])
    expect(again).toMatchObject({ note: null, offer: false })
    expect(again.reply).not.toContain('dejo fuera')
    expect(a.state.stamps).toBe(1)
  })

  it('no contesta (habla de otra cosa) → no guarda ni lo repite después', async () => {
    const a = account()
    const h: ChatMessage[] = []
    await turn(a, SAYS, h)
    expect(await turn(a, '¿Qué cenamos hoy?', h)).toMatchObject({ note: null, offer: false })
    expect(await turn(a, 'Sí', h)).toMatchObject({ note: null, offer: false })
    expect(await turn(a, 'Ya te dije que estoy embarazada', h)).toMatchObject({ offer: false })
    expect(a.state.saves).toEqual([])
  })

  it('un «sí» que pide otra cosa no cuenta como aceptarla', () => {
    const h: ChatMessage[] = [{ role: 'user', content: SAYS }, { role: 'assistant', content: LEGAL }]
    expect(threeFoodsAccepted('Sí, hazlo.', h)).toBe(true)
    expect(threeFoodsAccepted('¡Vale, gracias!', h)).toBe(true)
    expect(threeFoodsAccepted('Sí, por favor, gracias', h)).toBe(true)
    expect(threeFoodsAccepted('Sí, pero cámbiame el jueves', h)).toBe(false)
    expect(threeFoodsAccepted('no', h)).toBe(false)
    // «¿Qué quito?» y Mimo vuelve a nombrar los tres: el «sí» de después también cuenta.
    const asked: ChatMessage[] = [...h, { role: 'user', content: '¿Qué quito?' }, { role: 'assistant', content: 'Solo esos tres: queso de leche cruda, embutido curado y pescado crudo. ¿Los dejo fuera?' }]
    expect(threeFoodsAccepted('Sí', asked)).toBe(true)
    expect(threeFoodsAccepted('Sí', [{ role: 'assistant', content: 'Sin queso de leche cruda, embutido curado ni pescado crudo. ¿Te lo apunto?' }])).toBe(false)
    // Sin la oferta en la respuesta anterior, un «sí» es otra cosa.
    expect(threeFoodsAccepted('Sí', [{ role: 'assistant', content: '¿Te cambio el jueves?' }])).toBe(false)
  })

  it('la regla fija de Mimo dice que no insista, tampoco en otra conversación', () => {
    expect(THREE_FOODS_RULE).toContain('no lo vuelvas a ofrecer ni insistas, tampoco en otra conversacion')
    const prompt = buildSystemParts('', 'whatsapp', {}).instructions
    expect(prompt).toContain(THREE_FOODS_RULE)
  })
})

describe('C2 · lo guardado son tres alimentos, sin «embarazo», y nunca llega con motivo a otra persona', () => {
  it('el «sí» guarda exactamente los tres, sin el motivo en ningún campo', async () => {
    const a = account()
    const h: ChatMessage[] = []
    await turn(a, SAYS, h)
    const yes = await turn(a, 'Sí, hazlo.', h, 'Hecho.')
    expect(a.state.saves).toEqual([[...THREE_FOODS]])
    expect(JSON.stringify(a.state.saves)).not.toMatch(HEALTH_WORDS)
    expect(yes.note).not.toMatch(/embaraz/i)
    expect(THREE_FOODS_OFFER_KEY).not.toMatch(HEALTH_WORDS)
  })

  it('las alergias del chat los guardan tal cual (el queso de leche cruda no se vuelve «sin lactosa») y el aviso no dice el motivo', () => {
    expect(chatSavable([...THREE_FOODS])).toEqual([...THREE_FOODS])
    expect(savedNotice(THREE_FOODS, 'es')).not.toMatch(HEALTH_WORDS)
  })

  it('en el contexto de Luis salen como lo que la casa no come, sin de quién ni por qué', () => {
    const rules: HouseRules = { own: [], others: [[...THREE_FOODS, 'embarazo']], said: ['por el embarazo'], milkAllergy: false, weekType: null, lightMeals: [], weeklyLimits: [], vetoes: [], repertoire: [] }
    const block = houseRulesBlock(rules).join('\n')
    expect(block).toContain('queso de leche cruda (quesos, solo de leche pasteurizada)')
    expect(block).toContain('embutido curado (ni jamón serrano')
    expect(block).toContain('pescado crudo (ni sushi')
    expect(block).not.toMatch(HEALTH_WORDS)
    expect(block).not.toMatch(/Ana/)
  })
})

describe('C3 · si pide quitarlo, se quita sin preguntar por qué ni comentar nada de salud', () => {
  it('la regla fija lo manda quitar con forget_allergy sin preguntar ni comentar', () => {
    expect(THREE_FOODS_RULE).toContain('quitalo (forget_allergy) sin preguntar por que y sin comentar nada de salud')
  })

  it('el aviso de «Borrado» no habla de salud ni del motivo', () => {
    const text = deletedNotice(THREE_FOODS, 'es')
    expect(text).toContain('queso de leche cruda')
    expect(text).not.toMatch(HEALTH_WORDS)
    expect(text).not.toMatch(/por qu[eé]|\?/)
  })
})

describe('C4 · solo esos tres alimentos', () => {
  it('la lista es la de Legal y el «sí» no guarda nada más', async () => {
    expect([...THREE_FOODS]).toEqual(['queso de leche cruda', 'embutido curado', 'pescado crudo'])
    const a = account()
    const h: ChatMessage[] = []
    await turn(a, SAYS, h)
    await turn(a, 'vale', h)
    expect(a.state.saved).toEqual([...THREE_FOODS])
  })

  it('en el menú quitan esos tres y nada más: el queso de leche cruda no es «sin lácteos»', () => {
    const rules = compileRestrictions([...THREE_FOODS])
    const recipe = (name: string, ...ingredients: string[]) => ({ name, ingredients: ingredients.map((ingredientName) => ({ ingredientName })), allergens: [] })
    expect(violatesRestrictions(recipe('Tosta de brie', 'pan', 'queso brie'), rules)).toBe(true)
    expect(violatesRestrictions(recipe('Tabla', 'jamón serrano', 'pan'), rules)).toBe(true)
    expect(violatesRestrictions(recipe('Sushi de salmón', 'arroz', 'salmón'), rules)).toBe(true)
    expect(violatesRestrictions(recipe('Ceviche', 'corvina', 'lima'), rules)).toBe(true)
    expect(violatesRestrictions(recipe('Sándwich mixto', 'pan de molde', 'jamón de york', 'queso en lonchas'), rules)).toBe(false)
    expect(violatesRestrictions(recipe('Macarrones', 'macarrones', 'tomate', 'queso rallado', 'leche'), rules)).toBe(false)
    expect(violatesRestrictions(recipe('Merluza al horno', 'merluza', 'patata'), rules)).toBe(false)
  })
})
