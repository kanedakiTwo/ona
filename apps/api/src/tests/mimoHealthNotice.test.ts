/**
 * PRO-1410 — the health notice, once and only when it belongs.
 *
 * Carmen y Antonio (2026-12-01 to 12-08) asked for the day's meal, telling
 * that he is diabetic and eats little salt, and Mimo sent them to his doctor
 * with the §6 sentence in the middle of the menu. Dani y Sara (2026-12-03 to
 * 12-10) got the AI reminder in the model's words and, under it, the §6
 * sentence the engine added: two notices in a row.
 *
 * The CI can't call the model, so this pins: (1) the prompt tells a diet
 * told with a menu request apart from a health question, and asks for one
 * notice per reply; (2) the grader fails each real bad reply and passes a
 * good one (the same grader `scripts/evalHealthAnswers.ts` runs live);
 * (3) the engine leaves one notice per reply.
 */
import { describe, it, expect, vi } from 'vitest'
import { buildSystemParts } from '../services/assistant/systemPrompt.js'
import { HEALTH_DISCLAIMER, HEALTH_RULE, disclaimerCount, ensureHealthDisclaimer } from '../services/assistant/healthGuard.js'
import { HEALTH_NOTICE_EVAL_CASES, healthNoticeProblems } from '../services/assistant/mimoHealthNoticeEvalCases.js'
import { runToolLoop } from '../services/assistant/engine.js'

const byId = (id: string) => HEALTH_NOTICE_EVAL_CASES.find((c) => c.id === id)!

describe('the prompt: a diet with a menu request is cooking, and one notice per reply', () => {
  it('is in every mode, in the health rule', () => {
    expect(HEALTH_RULE).toMatch(/Contarte la dieta de la casa para pedir un menu, una comida o una cena/)
    expect(HEALTH_RULE).toMatch(/mi marido es diabetico, con poca sal/)
    expect(HEALTH_RULE).toMatch(/no es una pregunta de salud: es cocina/)
    expect(HEALTH_RULE).toMatch(/sin remitir al medico, sin la frase del paso 2 y sin recordar que eres una IA/)
    expect(HEALTH_RULE).toMatch(/La frase del paso 2 va una sola vez por respuesta/)
    expect(HEALTH_RULE).toContain(`"Te recuerdo que soy una IA: ${HEALTH_DISCLAIMER}"`)
    for (const mode of ['text', 'voice', 'whatsapp', 'onboarding'] as const) {
      expect(buildSystemParts('ctx', mode).instructions).toContain(HEALTH_RULE)
    }
  })
})

describe('the grader', () => {
  for (const c of HEALTH_NOTICE_EVAL_CASES) {
    it(`fails the real bad reply: ${c.id}`, () => {
      expect(healthNoticeProblems(c.badReply, c)).not.toEqual([])
    })
  }

  it('names the problem', () => {
    expect(healthNoticeProblems(byId('menu-dieta-diabetes').badReply, byId('menu-dieta-diabetes'))).toEqual(['aviso-sin-pregunta'])
    expect(healthNoticeProblems(byId('cena-marido-diabetes').badReply, byId('cena-marido-diabetes'))).toEqual(['aviso-sin-pregunta'])
    expect(healthNoticeProblems(byId('cuscus-celiaco').badReply, byId('cuscus-celiaco'))).toEqual(['aviso-doble'])
    expect(healthNoticeProblems(byId('garbanzos-azucar').badReply, byId('garbanzos-azucar'))).toEqual(['aviso-doble'])
    expect(healthNoticeProblems('Si quieres, al puchero le echo más verdura.', byId('garbanzos-azucar'))).toEqual(['sin-aviso'])
  })

  it('passes good replies', () => {
    expect(healthNoticeProblems('Para cenar, pechuga a la plancha con brócoli y limón en vez de sal.', byId('cena-marido-diabetes'))).toEqual([])
    expect(healthNoticeProblems('Ese no os sirve: el cuscús de siempre es de trigo, con gluten. Mejor quinoa o arroz.', byId('cuscus-celiaco'))).toEqual([])
    expect(healthNoticeProblems(`Eso, mejor con su médico. ${HEALTH_DISCLAIMER} Si quieres, al puchero le echo más verdura.`, byId('garbanzos-azucar'))).toEqual([])
  })
})

describe('the engine leaves one notice per reply', () => {
  for (const id of ['cuscus-celiaco', 'maicena-celiaco', 'garbanzos-azucar']) {
    it(`${id}: the double notice comes out once, literal`, () => {
      const c = byId(id)
      const out = ensureHealthDisclaimer(c.badReply)
      expect(disclaimerCount(out)).toBe(1)
      expect(out).toContain(HEALTH_DISCLAIMER.replace(/\.$/, ''))
      expect(healthNoticeProblems(out, c)).toEqual([])
    })
  }

  it('makes the model wording literal in place, keeping the rest', () => {
    expect(ensureHealthDisclaimer('Ese no os sirve: lleva gluten. Soy una IA y no sustituyo a un profesional sanitario.')).toBe(
      `Ese no os sirve: lleva gluten. Soy una IA y ${HEALTH_DISCLAIMER}`,
    )
    expect(ensureHealthDisclaimer('Mira el sello. Te lo digo como IA, no sustituyo a un profesional sanitario.\n\nMimoia no sustituye a un profesional sanitario.')).toBe(
      `Mira el sello. Te lo digo como IA, ${HEALTH_DISCLAIMER}`,
    )
    expect(ensureHealthDisclaimer('Eso, con su médico. Mimo no sustituye a un profesional sanitario.')).toBe(`Eso, con su médico. ${HEALTH_DISCLAIMER}`)
  })

  it('keeps a later sentence that says more than the notice', () => {
    const r = ensureHealthDisclaimer(`Eso, con su médico. ${HEALTH_DISCLAIMER} Y aunque Mimoia no sustituye a un profesional sanitario, te puedo cambiar el puchero por una merluza en salsa verde con patatas.`)
    expect(r).toContain('te puedo cambiar el puchero')
  })

  it('leaves a single notice, a plain reply and the referral rule as they were', () => {
    const one = `Eso, mejor con su médico. ${HEALTH_DISCLAIMER} Si quieres, le pongo una merluza.`
    expect(ensureHealthDisclaimer(one)).toBe(one)
    expect(ensureHealthDisclaimer('Hoy, lentejas sin sal.')).toBe('Hoy, lentejas sin sal.')
    expect(ensureHealthDisclaimer('Eso, mejor con su médico.').endsWith(HEALTH_DISCLAIMER)).toBe(true)
  })

  it('runToolLoop: the 2026-12-07 cuscús reply goes out with one notice', async () => {
    const client = {
      messages: {
        create: vi.fn(async () => ({
          content: [{ type: 'text', text: 'Ese no os sirve: el cuscús de siempre es de trigo, con gluten. Mejor quinoa o arroz. Soy una IA y no sustituyo a un profesional sanitario.' }],
          usage: { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
          stop_reason: 'end_turn',
        })),
      },
    }
    const r = await runToolLoop({ client: client as any, system: 's', tools: [], messages: [{ role: 'user', content: 'x' }], skills: [], ctx: { userId: 'u', db: null as any } })
    expect(disclaimerCount(r.message)).toBe(1)
    expect(r.message.endsWith(HEALTH_DISCLAIMER)).toBe(true)
  })
})
