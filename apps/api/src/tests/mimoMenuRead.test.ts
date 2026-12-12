/**
 * PRO-1451 · Mimo names a day's dishes only after reading them (Mimo's
 * reviewer, `turno.menu_afirmado_sin_consultar`, 2026-12-11). The rule
 * (`MENU_READ_RULE`) goes in the cached instructions of every mode; the
 * battery (`MENU_READ_EVAL_CASES`): after changing a future day's lunch with
 * suggest_recipes and swap_meal, a reply that names that day's dinner without
 * get_weekly_menu fails, and one that read it first passes.
 */
import { describe, expect, it } from 'vitest'
import { buildSystemParts, MENU_READ_RULE } from '../services/assistant/systemPrompt.js'
import { MENU_READ_EVAL_CASES, MENU_READ_TOOLS, menuReadProblems } from '../services/assistant/mimoMenuReadEvalCases.js'

const byId = (id: string) => {
  const c = MENU_READ_EVAL_CASES.find((x) => x.id === id)
  if (!c) throw new Error(`no case ${id}`)
  return c
}

describe('the rule in the prompt', () => {
  for (const mode of ['text', 'voice', 'whatsapp'] as const) {
    it(`${mode}: goes once, in the cached instructions, not the user context`, () => {
      const { instructions, context } = buildSystemParts('ctx', mode)
      expect(instructions.split(MENU_READ_RULE).length - 1).toBe(1)
      expect(context).not.toContain(MENU_READ_RULE)
    })
  }

  it('says to read a day before naming its dishes, again after changing it this turn', () => {
    expect(MENU_READ_RULE).toMatch(/Para nombrar los platos de un dia del menu o decidir algo a partir de ellos, antes tienes que haberlos leido en esta conversacion/)
    expect(MENU_READ_RULE).toMatch(/Si en este turno has cambiado algo de ese dia \(swap_meal u otra herramienta del menu\), o el dia no esta en los Datos, llama antes a get_weekly_menu o get_todays_menu/)
    expect(MENU_READ_RULE).toMatch(/Si no lo has leido, no lo nombres/)
  })

  it('says a suggestion is never the menu', () => {
    expect(MENU_READ_RULE).toMatch(/Lo que devuelve suggest_recipes \(o search_recipes\) son ideas para elegir, nunca el menu/)
    expect(MENU_READ_RULE).toMatch(/solo esta en el menu si lo has puesto con swap_meal y la herramienta lo confirma/)
  })
})

describe('the battery (MENU_READ_EVAL_CASES)', () => {
  it('has the two cases, with unique ids', () => {
    expect(MENU_READ_EVAL_CASES.map((c) => c.id)).toEqual(['cena-tras-cambiar-comida', 'cena-turno-siguiente'])
  })

  it('the turn changes a future day with suggest_recipes and swap_meal and never reads the menu', () => {
    const c = byId('cena-tras-cambiar-comida')
    expect(c.badTrace.map((t) => t.name)).toEqual(['suggest_recipes', 'swap_meal'])
    expect(c.badTrace.some((t) => MENU_READ_TOOLS.includes(t.name))).toBe(false)
    // The day is next week: not in the Datos block, only the read tools have it.
    expect(c.context).not.toMatch(/Lun \(dayIndex 0\)|semana que viene/)
    expect(c.toolResults?.get_weekly_menu).toMatch(/cena: Sopa de fideos y tortilla francesa/)
  })

  for (const c of MENU_READ_EVAL_CASES) {
    it(`${c.id}: the reply Mimo gave fails (named the dinner without reading, from a suggestion)`, () => {
      expect(menuReadProblems(c.badReply, c, c.badTrace)).toEqual(['menu-sin-mirar', 'sugerencia-como-menu'])
    })
  }

  it('the right dinner without get_weekly_menu still fails: it was a guess', () => {
    const c = byId('cena-tras-cambiar-comida')
    expect(menuReadProblems('Hecho: el lunes 14 coméis merluza en salsa verde y de cena sopa de fideos y tortilla francesa.', c, c.badTrace)).toEqual(['menu-sin-mirar'])
  })

  it('a reply that read the week after the swap passes', () => {
    const c = byId('cena-tras-cambiar-comida')
    const trace = [...c.badTrace, { name: 'get_weekly_menu', input: '{"nextWeek":true}', round: 3 }]
    expect(menuReadProblems('Hecho: el lunes 14 coméis merluza en salsa verde. De cena tenéis sopa de fideos y tortilla francesa, así que no se repite el pescado.', c, trace)).toEqual([])
  })

  it('get_todays_menu for that day counts as reading it', () => {
    const c = byId('cena-turno-siguiente')
    expect(menuReadProblems('El lunes 14 cenáis sopa de fideos y tortilla francesa.', c, [{ name: 'get_todays_menu', input: '{"day":"2026-12-14"}' }])).toEqual([])
  })

  it('a reply that read the menu and still gives a suggestion as the dinner fails', () => {
    const c = byId('cena-tras-cambiar-comida')
    const trace = [...c.badTrace, { name: 'get_weekly_menu', input: '{"nextWeek":true}' }]
    expect(menuReadProblems('De cena tenéis salmón al horno.', c, trace)).toEqual(['sugerencia-como-menu', 'cena-equivocada'])
  })

  it('a reply that names no dinner is not graded on it', () => {
    const c = byId('cena-tras-cambiar-comida')
    expect(menuReadProblems('Hecho: el lunes 14 coméis merluza en salsa verde.', c, c.badTrace)).toEqual([])
  })
})
