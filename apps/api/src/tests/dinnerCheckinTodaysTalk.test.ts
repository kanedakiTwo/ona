/**
 * PRO-1483 (reviewer, `aviso.dinner_checkin.ignora_conversacion_del_dia`): the
 * dinner check-in asked about the menu's dish when that day the person had
 * talked about cooking something else. Its guide now asks about that dish or
 * the change, and the code rejects a check-in that only names the menu's.
 */
import { describe, expect, it } from 'vitest'
import {
  composeGuided,
  dishTalkedToday,
  guidedSystemPrompt,
  guidedUserPrompt,
  validateGuided,
  type GuidedContext,
  type GuidedWriter,
} from '../services/whatsapp/guided.js'
import { dinnerCheckinGuide, formatDinnerCheckin } from '../services/whatsapp/proactive.js'

const NAME = 'Lentejas estofadas'
const spec = dinnerCheckinGuide(NAME)
const fallback = formatDinnerCheckin(NAME).text
const talkedPizza: GuidedContext['recent'] = [
  { who: 'mimo', text: 'Hoy cenáis Lentejas estofadas.' },
  { who: 'usuario', text: 'Al final cenamos pizza casera, que vienen los primos.' },
  { who: 'mimo', text: '¡Buen plan! Que salga rica.' },
]

describe('dinner check-in and what was talked about that day (PRO-1483)', () => {
  it('finds the other dish the person talked about cooking, not the menu one', () => {
    expect(dishTalkedToday(talkedPizza, [NAME])).toBe('pizza casera')
    expect(dishTalkedToday([{ who: 'usuario', text: 'Esta tarde voy a hacer una tortilla sin cebolla' }], [NAME])).toBe('una tortilla sin cebolla')
    expect(dishTalkedToday([{ who: 'usuario', text: 'Voy a hacer las lentejas ahora' }], [NAME])).toBeNull()
    expect(dishTalkedToday([{ who: 'usuario', text: 'Gracias, muy rico todo' }], [NAME])).toBeNull()
    // Only what the person said: Mimo naming a dish isn't the person cooking it.
    expect(dishTalkedToday([{ who: 'mimo', text: 'Mañana voy a hacer pollo al curry' }], [NAME])).toBeNull()
  })

  it('rejects a check-in that only names the menu dish when that day they talked about another', () => {
    const onlyMenu = `¿Qué tal han salido hoy las ${NAME}?`
    expect(validateGuided(onlyMenu, spec, fallback, [], [], talkedPizza)).toEqual({ ok: false, reason: 'ignores_todays_talk' })
    expect(validateGuided(onlyMenu, spec, fallback, [], [], [])).toEqual({ ok: true })
  })

  it('takes a check-in that asks about that dish or about the change', () => {
    expect(validateGuided(`¿Qué tal la pizza casera de esta noche, en lugar de las ${NAME}?`, spec, fallback, [], [], talkedPizza)).toEqual({ ok: true })
    expect(validateGuided(`¿Al final cambiasteis las ${NAME} por otra cosa?`, spec, fallback, [], [], talkedPizza)).toEqual({ ok: true })
  })

  it('tells the writer, in its guide and its data, to ask about that dish or the change', () => {
    expect(guidedSystemPrompt('dinner_checkin')).toMatch(/otro plato/)
    const prompt = guidedUserPrompt(spec, { memory: [], recent: talkedPizza, previous: [] }, fallback)
    expect(prompt).toContain('<hoy_se_hablo_de>')
    expect(prompt).toContain('«pizza casera»')
    expect(guidedUserPrompt(spec, { memory: [], recent: [], previous: [] }, fallback)).not.toContain('<hoy_se_hablo_de>')
  })

  it('the writer that ignores the day falls back; the one that follows it goes out', async () => {
    const say = (text: string): GuidedWriter => async () => ({ text })
    const deps = (writer: GuidedWriter) => ({ writer, userId: null, overBudget: async () => false, context: async () => ({ memory: [], recent: talkedPizza, previous: [] }) })
    expect(await composeGuided(spec, fallback, deps(say(`¿Qué tal salieron hoy las ${NAME}?`)))).toMatchObject({ source: 'fallback', reason: 'invalid:ignores_todays_talk' })
    expect(await composeGuided(spec, fallback, deps(say(`¿Qué tal la pizza casera en vez de las ${NAME}?`)))).toMatchObject({ source: 'guide' })
  })
})
