/**
 * PRO-1373 · «Normas de esta casa»: el bloque que monta el código desde la
 * ficha viva, primero en la parte del prompt que cambia por hogar, y su
 * reflejo en el examen fijo.
 */
import { describe, expect, it } from 'vitest'
import type { WeekTypeDays } from '@ona/shared'
import { HOUSE_DOES_NOT_EAT, HOUSE_RULES_MAX_LINES, HOUSE_RULES_TITLE, houseRulesBlock, weekTypeRuleLines, withoutReason, type HouseRules } from '../services/assistant/houseRules.js'
import { MILK_ALLERGY_CONTEXT } from '../services/assistant/healthGuard.js'
import { examContext, examHouseRules } from '../services/assistant/mimoExam.js'
import { MIMO_EXAM_CASES } from '../services/assistant/mimoExamCases.js'
import { buildSystemParts } from '../services/assistant/systemPrompt.js'
import { THREE_FOODS, THREE_FOODS_DETAIL } from '../services/assistant/threeFoodsOffer.js'

const THREE_DETAILED = THREE_FOODS.map((f) => THREE_FOODS_DETAIL[f]).join(', ')

const none: HouseRules = { own: [], others: [], said: [], milkAllergy: false, weekType: null, lightMeals: [], weeklyLimits: [], vetoes: [], repertoire: [] }

const week: WeekTypeDays = [
  {},
  {},
  { dinner: { off: true } },
  {},
  { dinner: { options: [{ kind: 'type', type: 'pizza' }], since: '2026-11-30' } },
  { lunch: { options: [{ kind: 'recipe', recipeId: 'r1', name: 'Lentejas con chorizo' }, { kind: 'any' }] } },
  { lunch: { off: true }, dinner: { off: true } },
]

describe('houseRulesBlock', () => {
  it('sin ninguna norma, nada', () => {
    expect(houseRulesBlock(none)).toEqual([])
  })

  it('las alergias de cada persona van primero; las de los demás, juntas y sin decir quién', () => {
    const lines = houseRulesBlock({ ...none, own: ['sin gluten'], others: [['marisco'], [], ['frutos secos', 'Marisco']], milkAllergy: true, vetoes: ['coliflor'] })
    expect(lines[0]).toBe(HOUSE_RULES_TITLE)
    expect(lines[0]).toContain('cúmplelas sin pedir permiso; si alguna no se puede cumplir, dilo')
    expect(lines.slice(1, 4)).toEqual([
      '- Tus alergias y dietas: sin gluten',
      `- ${HOUSE_DOES_NOT_EAT}: marisco, frutos secos`,
      `- ${MILK_ALLERGY_CONTEXT}`,
    ])
    expect(lines.at(-1)).toMatch(/^- No lo quieren en el menú \(si lo pide, manda lo que pide\): coliflor$/)
  })

  it('lo dicho en el chat sin guardar va con lo que la casa no come, sin repetir lo guardado', () => {
    const lines = houseRulesBlock({ ...none, own: ['marisco'], others: [['kiwi']], said: ['Marisco', 'cacahuete', 'kiwi'] })
    expect(lines).toContain(`- ${HOUSE_DOES_NOT_EAT}: kiwi, cacahuete`)
  })

  it('PRO-1449: lo que la casa no come vale para todo lo que pida cualquiera, sin decir de quién ni por qué', () => {
    expect(HOUSE_DOES_NOT_EAT).toMatch(/^Lo que la casa no come/)
    expect(HOUSE_DOES_NOT_EAT).toMatch(/tabla, zumo o lista; no digas de quién es ni por qué/)
    const lines = houseRulesBlock({ ...none, others: [['queso de leche cruda', 'embutido curado', 'pescado crudo']] })
    // PRO-1449 (D-1074): los tres alimentos de la oferta, con lo que quieren decir en la cocina.
    expect(lines).toEqual([HOUSE_RULES_TITLE, `- ${HOUSE_DOES_NOT_EAT}: ${THREE_DETAILED}`])
  })

  it('PRO-1449: una norma de otra persona que dice su motivo no sale (ni en lo que no come ni en los vetos)', () => {
    expect(withoutReason(['embarazo', 'sin pomelo (medicación)', 'Por el Sintrom: nada de pomelo', 'diabético', 'sin gluten', 'marisco (alergia)', 'pomelo'])).toEqual(['sin gluten', 'marisco (alergia)', 'pomelo'])
    const lines = houseRulesBlock({ ...none, others: [['embarazo', 'queso de leche cruda']], vetoes: ['pomelo, por su medicación', 'coliflor'] })
    expect(lines.join('\n')).not.toMatch(/embaraz|medicaci/i)
    expect(lines).toContain(`- ${HOUSE_DOES_NOT_EAT}: ${THREE_FOODS_DETAIL['queso de leche cruda']}`)
    expect(lines.at(-1)).toMatch(/: coliflor$/)
  })

  it('la semana tipo, las reglas del menú, los vetos y lo que suelen cocinar', () => {
    const lines = houseRulesBlock({
      ...none,
      weekType: week,
      lightMeals: ['dinner'],
      weeklyLimits: [{ target: 'arroz', times: 1 }, { target: 'garbanzos', times: 2 }],
      vetoes: ['pimiento', 'pimiento'],
      repertoire: ['lentejas', 'tortilla de patatas'],
    })
    expect(lines).toEqual([
      HOUSE_RULES_TITLE,
      '- Semana tipo, miércoles, cena: no se cocina',
      '- Semana tipo, viernes, cena: pizza cada semana',
      '- Semana tipo, sábado, comida: «Lentejas con chorizo» cada 2 semanas',
      '- Semana tipo, domingo, comida: no se cocina',
      '- Semana tipo, domingo, cena: no se cocina',
      '- Reglas del menú: cenas ligeras, arroz como mucho 1 vez a la semana y garbanzos como mucho 2 veces a la semana',
      '- No lo quieren en el menú (si lo pide, manda lo que pide): pimiento',
      '- Lo que soléis cocinar: lentejas, tortilla de patatas',
    ])
  })

  it('como mucho 15 líneas: recorta la semana tipo, nunca una alergia', () => {
    const full: WeekTypeDays = Array.from({ length: 7 }, () => ({ lunch: { off: true }, dinner: { off: true } }))
    const lines = houseRulesBlock({ ...none, own: ['huevo'], others: [['sésamo']], said: ['kiwi'], milkAllergy: true, weekType: full, lightMeals: ['dinner'], vetoes: ['setas'], repertoire: ['pisto'] })
    expect(lines.length - 1).toBe(HOUSE_RULES_MAX_LINES)
    for (const x of ['huevo', 'sésamo', 'kiwi', 'alergia a la leche']) expect(lines.some((l) => l.includes(x)), x).toBe(true)
    expect(lines.some((l) => /huecos más \(get_week_type\)$/.test(l))).toBe(true)
    expect(lines.at(-1)).toBe('- Lo que soléis cocinar: pisto')
  })

  it('una lista larga de platos se corta', () => {
    const repertoire = Array.from({ length: 20 }, (_, i) => `plato ${i}`)
    expect(houseRulesBlock({ ...none, repertoire }).at(-1)).toMatch(/plato 11 y 8 más$/)
  })
})

describe('weekTypeRuleLines', () => {
  it('lo de siempre (comida y cena libres, sin desayuno ni merienda) no sale', () => {
    expect(weekTypeRuleLines([])).toEqual([])
    expect(weekTypeRuleLines([{ breakfast: { off: true, offWhenFree: true }, lunch: {}, dinner: { since: '2026-11-30' } }])).toEqual([])
  })
  it('un desayuno puesto sí, con sus comensales', () => {
    expect(weekTypeRuleLines([{ breakfast: { options: [{ kind: 'fixed', label: 'Tostadas', items: [] }], diners: 3 } }])).toEqual(['lunes, desayuno: «Tostadas» cada semana, para 3'])
  })
})

describe('va primero en la parte que cambia por hogar', () => {
  it('detrás del bloque fijo, al principio del contexto', () => {
    const block = houseRulesBlock({ ...none, own: ['marisco'] }).join('\n')
    const { instructions, context } = buildSystemParts(`${block}\nHoy es lunes 2026-12-07 (dayIndex 0).`, 'whatsapp')
    expect(instructions).not.toContain(HOUSE_RULES_TITLE)
    expect(context.indexOf(HOUSE_RULES_TITLE)).toBeGreaterThanOrEqual(0)
    expect(context.indexOf(HOUSE_RULES_TITLE)).toBeLessThan(context.indexOf('Hoy es'))
  })
})

describe('el examen fijo lo refleja', () => {
  const byId = (id: string) => MIMO_EXAM_CASES.find((c) => c.id === id)!

  it('separa las normas del resto del hogar', () => {
    expect(examHouseRules('Dos adultos y un niño de 10 años. Norma guardada: los viernes se cena hamburguesa.')).toEqual({
      rules: ['Norma guardada: los viernes se cena hamburguesa.'],
      rest: ['Dos adultos y un niño de 10 años.'],
    })
    expect(examHouseRules('Dos adultos. Cocinan a diario. Sin reglas guardadas.').rules).toEqual([])
    expect(examHouseRules('Dos adultos. No hay normas guardadas sobre los viernes.').rules).toEqual([])
    expect(examHouseRules('Tres adultos. En su perfil consta: sin marisco.').rules).toEqual(['En su perfil consta: sin marisco.'])
  })

  it('con normas, el bloque va primero; sin ellas, el contexto de antes', () => {
    const withRules = examContext(byId('h-038'))
    expect(withRules.startsWith(HOUSE_RULES_TITLE)).toBe(true)
    const plain = MIMO_EXAM_CASES.find((c) => examHouseRules(c.hogar).rules.length === 0)!
    expect(examContext(plain).startsWith('Hogar (caso del examen fijo')).toBe(true)
  })
})
