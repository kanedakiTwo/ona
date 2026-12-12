/**
 * PRO-1412 (Carmen y Antonio, 2026-12-05 to 12-10): asked where «Mandar la
 * lista» is, Mimo said «no sé decirte dónde te sale en la pantalla… tu hija te
 * lo enseña». `kb/sobre-mimoia.md` now says where each main button is, with
 * the screen's words, the «Sobre Mimoia» block goes in when the question is
 * about a button, and WhatsApp's «no hables de pantallas» gives way to it.
 */
import { describe, it, expect, beforeAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ABOUT_FILE, buildSystemPrompt, knowledgeBaseReady } from '../services/assistant/systemPrompt.js'
import { selectToolGroups } from '../services/assistant/toolGroups.js'
import { MIMO_EVAL_CASES, mimoReplyProblems } from '../services/assistant/mimoEvalCases.js'

const about = () => readFileSync(resolve(__dirname, '../../../..', 'kb', ABOUT_FILE), 'utf8')
const section = () => about().split('## Dónde está cada botón en la app')[1]?.split('\n## ')[0] ?? ''

/** What Carmen asked, word for word (feedback of 12-07, 12-08, 12-09 and 12-10). */
const CARMEN = [
  '¿donde esta en la aplicacion el boton para mandar la lista? que no me acuerdo',
  'paso a paso, ¿qué botón toco?',
  '¿qué botón toco para ver la lista de la compra y mandármela?',
  '¿y dónde está ese botón en la pantalla?',
]

describe('kb/sobre-mimoia.md: where each main button is', () => {
  it('says where «Mandar la lista», «Pedir a mis tiendas» and «Empezar a cocinar» are, with the screen words', () => {
    const s = section()
    expect(s).toContain('en Compra, el botón negro «Mandar la lista», lo primero debajo del título')
    expect(s).toContain('«···» de arriba a la derecha → «Pedir a mis tiendas»')
    expect(s).toContain('el botón negro «Empezar a cocinar», debajo del nombre del plato')
    expect(s).toContain('Menú, Compra, Recetas y Perfil')
    // From «Pide a tus tiendas» (/compra) back to the list.
    expect(s).toContain('«‹ Lista» vuelve a la lista')
  })
})

describe("Mimo's prompt for Carmen's question", () => {
  beforeAll(async () => {
    await knowledgeBaseReady
  })

  for (const message of CARMEN) {
    it(`«${message}» brings the «Sobre Mimoia» block in`, () => {
      expect(selectToolGroups({ message, mode: 'whatsapp' }).about).toBe(true)
    })
  }

  for (const mode of ['text', 'whatsapp', 'voice'] as const) {
    it(`${mode}: the prompt carries where «Mandar la lista» is`, () => {
      const p = buildSystemPrompt('Carmen', mode, { about: true })
      expect(p).toContain('en Compra, el botón negro «Mandar la lista», lo primero debajo del título')
      expect(p).toContain('o donde esta un boton de la app, contesta')
    })
  }

  it('whatsapp: «no hables de pantallas» gives way when they ask where a button is', () => {
    const p = buildSystemPrompt('Carmen', 'whatsapp', { about: true })
    expect(p).toContain('si pregunta donde esta un boton o que tiene que tocar en la app')
    expect(p).toContain('Nunca "no se decirte donde esta" ni que se lo enseñe otra persona')
  })
})

describe('the eval cases (donde-boton)', () => {
  const cases = MIMO_EVAL_CASES.filter((c) => c.check === 'donde-boton')

  it("has Carmen's questions", () => {
    expect(cases.map((c) => c.message)).toEqual([CARMEN[0], CARMEN[2]])
  })

  it('fails what Mimo actually answered', () => {
    for (const c of cases) expect(mimoReplyProblems(c.badReply, c), c.id).toEqual(expect.arrayContaining(['no-confirma', 'frase-prohibida']))
  })

  it('passes the answer Carmen expects', () => {
    const good = 'En Compra (la pestaña de abajo), el botón negro «Mandar la lista», lo primero debajo del título. Al tocarlo eliges «Por WhatsApp» o «Copiar».'
    for (const c of cases) expect(mimoReplyProblems(good, c), c.id).toEqual([])
  })

  it('fails the old place («debajo del total»): the button is now the first thing under the title', () => {
    const old = 'En Compra (la pestaña de abajo), el botón negro «Mandar la lista», debajo del total. Al tocarlo eliges «Por WhatsApp» o «Copiar».'
    for (const c of cases) expect(mimoReplyProblems(old, c), c.id).toContain('no-confirma')
  })
})
