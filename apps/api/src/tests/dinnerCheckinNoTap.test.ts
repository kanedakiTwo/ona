/**
 * PRO-1565 (reviewer, `aviso.dinner_checkin.toque_sin_botones`, regression of
 * PRO-1484): the dinner check-in never invites to tap or press below. Outside
 * the 24 h window its answers may arrive as template text, with nothing to
 * tap, so neither the guide, the fixed text nor a written text talks of
 * tapping, pressing or buttons.
 */
import { describe, it, expect } from 'vitest'
import { composeGuided, guidedSystemPrompt, guidedUserPrompt, talksTapping, validateGuided, type GuidedWriter } from '../services/whatsapp/guided.js'
import { dinnerCheckinGuide, formatDinnerCheckin } from '../services/whatsapp/proactive.js'

const DISH = 'Lentejas estofadas'
const spec = dinnerCheckinGuide(DISH)
const fixed = formatDinnerCheckin(DISH).text
const TAP = /toque|toca(?:r)? (?:abajo|aqu[ií])|puls|bot[oó]n|abajo|\btap\b|press|button|below/i

const writerSaying = (text: string): GuidedWriter => async () => ({ text, usage: null })
const deps = (writer: GuidedWriter) => ({ writer, userId: 'u1', overBudget: async () => false, context: async () => ({ memory: [], recent: [], previous: [] }) })

describe('the dinner check-in writer never talks of tapping', () => {
  it('the fixed text and the English one say nothing of a tap or buttons', () => {
    expect(fixed).toBe(`¿Qué tal ha salido hoy la cena (*${DISH}*)?`)
    expect(fixed).not.toMatch(TAP)
    expect(formatDinnerCheckin(DISH, 'en').text).not.toMatch(TAP)
  })

  it('the guide forbids it and no longer suggests «basta un toque»', () => {
    const system = guidedSystemPrompt('dinner_checkin')
    expect(system).toMatch(/Nunca hables de tocar, pulsar ni de botones/)
    expect(system).not.toMatch(/los botones de debajo la responden/)
    const user = guidedUserPrompt(spec, { memory: [], recent: [], previous: [] }, fixed)
    expect(user).not.toMatch(/di que basta un toque|Botones debajo/)
    expect(user).toMatch(/nada de «basta un toque» ni «pulsa abajo»/)
    // Other kinds keep their line about the buttons.
    expect(guidedSystemPrompt('weekly_nudge')).toMatch(/los botones de debajo la responden/)
  })

  it.each([
    `¿Qué tal salió la cena (${DISH})? Basta un toque abajo.`,
    `¿Qué tal la cena de hoy, ${DISH}? Pulsa abajo.`,
    `¿Qué tal ${DISH}? Contesta con los botones.`,
    `${DISH}: ¿qué tal salió? Toca aquí debajo.`,
    `How did ${DISH} go tonight? Just tap below.`,
  ])('rejects «%s» and the fixed text goes out instead', async (written) => {
    expect(talksTapping(written)).toBe(true)
    expect(validateGuided(written, spec, fixed)).toEqual({ ok: false, reason: 'tap_talk' })
    const r = await composeGuided(spec, fixed, deps(writerSaying(written)))
    expect(r).toEqual({ text: fixed, source: 'fallback', reason: 'invalid:tap_talk' })
    expect(r.text).not.toMatch(TAP)
  })

  it('a check-in with no talk of tapping goes out as written', async () => {
    const written = `¿Qué tal os salieron hoy las ${DISH}?`
    expect(talksTapping(written)).toBe(false)
    const r = await composeGuided(spec, fixed, deps(writerSaying(written)))
    expect(r).toEqual({ text: written, source: 'guide' })
  })

  it('other kinds may still mention their buttons', () => {
    expect(talksTapping('La lista, en un toque')).toBe(true)
    expect(validateGuided('¿Te preparo el menú? Pulsa abajo.', { kind: 'cooking_reminder', facts: [], required: [] }, 'x')).not.toEqual({ ok: false, reason: 'tap_talk' })
  })
})
