/**
 * PRO-1327 (reviewer, `aviso.dinner_checkin.antes_de_terminar` and
 * `.formula_repetida`): «¿qué tal la cena?» waits for the dish when they
 * said they were starting to cook, and doesn't say «dejarlo apuntado» in
 * every message.
 */
import { describe, expect, it } from 'vitest'
import {
  CHECKIN_AFTER_READY_MIN,
  anyProactiveWindow,
  checkinReadyAt,
  cookingStartOf,
  dinnerCheckinGuide,
  dinnerCheckinWindow,
  formatDinnerCheckin,
  planProactive,
  saysCookingStart,
  type MadridParts,
  type ProactiveInput,
} from '../services/whatsapp/proactive.js'
import { composeGuided, guidedSystemPrompt, MESSAGE_GUIDES, validateGuided } from '../services/whatsapp/guided.js'

const at = (hour: number, minute = 0): MadridParts => ({ isoDate: '2026-12-08', weekday: 1, hour, minute })
const min = (hour: number, minute = 0) => hour * 60 + minute
const NAME = 'Pollo asado con patatas'

function input(over: Partial<ProactiveInput> = {}): ProactiveInput {
  return {
    parts: at(22, 0),
    breakfastTime: null,
    dinnerTime: '20:00',
    prefs: {},
    sentRecently: {},
    todayDay: async () => null,
    todayDinner: async () => ({ names: [NAME], recipeIds: ['r1'], totalMinutes: 68 }),
    cookedToday: async () => false,
    pendingShopping: async () => [],
    hasNextWeekMenu: async () => true,
    webUrl: 'https://mimoia.test',
    ...over,
  }
}
const kinds = async (i: ProactiveInput) => (await planProactive(i)).map((m) => m.kind)

describe('the check-in waits for the dish (PRO-1327)', () => {
  it('started 7 min before the usual time with a 68-min recipe: not at the usual time', async () => {
    // Dinner at 20:00 → the check-in usually goes from 22:00.
    expect(await kinds(input({ parts: at(22, 0) }))).toEqual(['dinner_checkin'])
    const started = input({ cookingStartedAt: async () => min(21, 53) })
    expect(await kinds({ ...started, parts: at(22, 0) })).toEqual([])
    expect(await kinds({ ...started, parts: at(22, 15) })).toEqual([])
    expect(await kinds({ ...started, parts: at(22, 25) })).toEqual([])
  })

  it('goes once the dish is ready plus the margin, even past its usual window', async () => {
    // Dinner at 19:00 → usual window 21:00–22:00; started 20:00, 68 min → ready 21:08, check-in from 21:38.
    const i = input({ dinnerTime: '19:00', cookingStartedAt: async () => min(20, 0) })
    expect(CHECKIN_AFTER_READY_MIN).toBe(30)
    expect(await kinds({ ...i, parts: at(21, 0) })).toEqual([])
    expect(await kinds({ ...i, parts: at(21, 35) })).toEqual([])
    expect(await kinds({ ...i, parts: at(21, 40) })).toEqual(['dinner_checkin'])
    // Started 20:30 → from 22:08, after the usual 22:00 end; the tick's pre-check lets it through.
    const late = input({ dinnerTime: '19:00', cookingStartedAt: async () => min(20, 30) })
    expect(anyProactiveWindow(at(22, 10), null, '19:00')).toBe(true)
    expect(await kinds({ ...late, parts: at(21, 30) })).toEqual([])
    expect(await kinds({ ...late, parts: at(22, 10) })).toEqual(['dinner_checkin'])
  })

  it('a start long before the usual time, or no recipe minutes, changes nothing', async () => {
    expect(await kinds(input({ parts: at(22, 0), cookingStartedAt: async () => min(18, 0) }))).toEqual(['dinner_checkin'])
    const noMinutes = input({ cookingStartedAt: async () => min(21, 53), todayDinner: async () => ({ names: [NAME], totalMinutes: null }) })
    expect(await kinds({ ...noMinutes, parts: at(22, 0) })).toEqual(['dinner_checkin'])
  })

  it('the window: never after 22:30, and none when the dish is ready later', () => {
    expect(dinnerCheckinWindow('19:00', null, min(21, 38))).toEqual({ start: min(21, 38), end: min(22, 30) })
    expect(dinnerCheckinWindow('20:00', null, checkinReadyAt(min(21, 53), 68))).toBeNull()
    expect(dinnerCheckinWindow('20:00', null, null)).toEqual({ start: min(22, 0), end: min(22, 30) })
    expect(checkinReadyAt(min(20, 0), 68)).toBe(min(21, 38))
    expect(checkinReadyAt(min(20, 0), null)).toBeNull()
  })

  it('reads «empiezo a cocinar»: the «Lo hago» button or written', () => {
    for (const t of ['Lo hago', "I'm on it", 'Empiezo ya con la cena', 'me pongo a cocinar', 'Vale, voy a empezar', 'ya estoy cocinando'])
      expect(saysCookingStart(t), t).toBe(true)
    for (const t of ['¿Qué cenamos hoy?', 'Hazme la lista de la compra', '👍', '', null]) expect(saysCookingStart(t), String(t)).toBe(false)
    expect(cookingStartOf([{ text: 'Lo hago', at: min(19, 0) }, { text: 'me pongo ya', at: min(20, 10) }, { text: 'gracias', at: min(20, 30) }])).toBe(min(20, 10))
    expect(cookingStartOf([{ text: 'gracias', at: min(20, 30) }])).toBeNull()
  })
})

describe('the check-in without the «apuntado» muletilla (PRO-1327)', () => {
  it('the guide no longer justifies the question «para apuntarlo», and lists the formulas', () => {
    const g = MESSAGE_GUIDES.dinner_checkin
    expect(`${g.purpose} ${g.mustCarry} ${g.tone}`).not.toMatch(/apunt|anot/i)
    expect(formatDinnerCheckin(NAME).text).not.toMatch(/apunt|anot/i)
    expect(formatDinnerCheckin(NAME, 'en').text).not.toMatch(/note/i)
    const prompt = guidedSystemPrompt('dinner_checkin')
    expect(prompt).toContain('Fórmulas que no se repiten')
    expect(prompt).toMatch(/dejarlo apuntado/)
    expect(dinnerCheckinGuide(NAME).facts.join('\n')).toMatch(/No expliques para qué preguntas/)
  })

  it('a formula a previous check-in said is rejected; a new one passes', () => {
    const spec = dinnerCheckinGuide(NAME)
    const fallback = formatDinnerCheckin(NAME).text
    const prev = [`Te lo dejo apuntado: ¿qué tal el ${NAME}?`]
    expect(validateGuided(`Para anotarlo, ¿qué tal salió hoy la cena con el ${NAME}?`, spec, fallback, prev)).toEqual({ ok: false, reason: 'repeated_formula' })
    expect(validateGuided(`Para anotarlo, ¿qué tal salió hoy la cena con el ${NAME}?`, spec, fallback, [])).toEqual({ ok: true })
    expect(validateGuided(`Y el ${NAME} de esta noche, ¿qué tal salió?`, spec, fallback, prev)).toEqual({ ok: true })
  })

  it('several check-ins in a row: at most one says «apuntado» or «anotado»', async () => {
    // A writer that always justifies the question, as the reviewer saw it.
    const drafts = [
      `Para dejarlo apuntado: ¿qué tal salió hoy la cena con el ${NAME}?`,
      `Lo dejo anotado en un momento: ¿qué tal el ${NAME} de esta noche?`,
      `Así queda apuntado, ¿cómo salió el ${NAME}?`,
      `Lo tengo anotado enseguida si me dices: ¿qué tal el ${NAME}?`,
      `Que quede apuntado en casa: ¿cómo os fue con el ${NAME}?`,
    ]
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
    expect(sent).toHaveLength(5)
    expect(sent.filter((t) => /apuntad|anotad/i.test(t)).length).toBeLessThanOrEqual(1)
  })
})
