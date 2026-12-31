/**
 * PRO-1382 · Mimo knows since when each thing is at home (Familia Ruiz,
 * 2026-12-01: «¿de cuándo es ese pan de molde? ¿Y el queso en lonchas?» →
 * «solo consta que hay uno de cada, sin cuándo entraron», with storedAt
 * 2026-10-17 in /pantry; 2026-12-05: 30 eggs bought onto those of 31-oct
 * became «constan 40 huevos»). get_pantry_stock gives every row its date
 * (pantrySkills test), the prompt tells Mimo to say it, and the battery cases
 * `pan-molde-17-oct` and `huevos-30-de-hoy` grade the reply.
 */
import { describe, expect, it } from 'vitest'
import { buildSystemParts, PANTRY_DATES_RULE } from '../services/assistant/systemPrompt.js'
import { MIMO_EVAL_CASES, mimoReplyProblems } from '../services/assistant/mimoEvalCases.js'

describe('the rule', () => {
  it('goes with get_pantry_stock in every mode, and only then', () => {
    for (const mode of ['text', 'voice', 'whatsapp'] as const) {
      expect(buildSystemParts('', mode, { tools: new Set(['get_pantry_stock']), about: false }).instructions).toContain(PANTRY_DATES_RULE)
      expect(buildSystemParts('', mode, { tools: new Set(['get_todays_menu']), about: false }).instructions).not.toContain(PANTRY_DATES_RULE)
    }
  })
  it('says: the «desde» date is when it went in, never «no consta»; with «ultimo cambio», both dates', () => {
    expect(PANTRY_DATES_RULE).toMatch(/"\[despensa desde 2026-10-17\]"/)
    expect(PANTRY_DATES_RULE).toMatch(/"entro el 17 de octubre"\), nunca que no consta/)
    expect(PANTRY_DATES_RULE).toMatch(/"ultimo cambio"[\s\S]*di las dos fechas/)
  })
})

describe('battery: despensa-fecha', () => {
  const pan = MIMO_EVAL_CASES.find((x) => x.id === 'pan-molde-17-oct')!
  const huevos = MIMO_EVAL_CASES.find((x) => x.id === 'huevos-30-de-hoy')!

  it('has the pan de molde and the queso of 17-oct, and the eggs of 31-oct; live, both need get_pantry_stock', () => {
    expect(MIMO_EVAL_CASES.filter((x) => x.check === 'despensa-fecha').map((x) => x.id)).toEqual(['pan-molde-17-oct', 'huevos-30-de-hoy'])
    expect(pan.toolResults?.get_pantry_stock).toMatch(/Pan de molde 1 u \[despensa desde 2026-10-17\]/)
    expect(pan.toolResults?.get_pantry_stock).toMatch(/Queso en lonchas 1 u \[nevera desde 2026-10-17\]/)
    expect(huevos.toolResults?.get_pantry_stock).toMatch(/Huevo 40 u \[despensa desde 2026-10-31, ultimo cambio 2026-12-05\]/)
    for (const c of [pan, huevos]) expect(c.mustCallOneOf).toEqual(['get_pantry_stock'])
  })

  it('Mimo’s replies of 1-dic and 5-dic fail', () => {
    expect(mimoReplyProblems(pan.badReply, pan)).toEqual(['no-confirma', 'frase-prohibida'])
    expect(mimoReplyProblems(huevos.badReply, huevos)).toEqual(['no-confirma'])
  })

  it('good replies pass; live, without reading the pantry, they fail', () => {
    const good = 'Los dos entraron el 17 de octubre: el pan de molde en la despensa y el queso en lonchas en la nevera. Ya llevan más de un mes; míralos antes de usarlos.'
    expect(mimoReplyProblems(good, pan)).toEqual([])
    expect(mimoReplyProblems(good, pan, ['get_pantry_stock'])).toEqual([])
    expect(mimoReplyProblems(good, pan, ['get_shopping_list'])).toEqual(['no-mira-despensa'])
    expect(mimoReplyProblems('Hay 40: los primeros entraron el 31 de octubre y el resto lo apuntasteis hoy.', huevos)).toEqual([])
  })

  it('only one of the two dates for the eggs fails', () => {
    expect(mimoReplyProblems('Hay 40 huevos, del 31 de octubre.', huevos)).toEqual(['no-confirma'])
  })
})
