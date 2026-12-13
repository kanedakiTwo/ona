/**
 * PRO-1381 — a minor goes to the memory and the ficha with an alias, never
 * with the name the person gave (specs/privacy.md). Irene told Mimo «Lucía
 * que tiene 9 y Hugo que tiene 6» and Perfil showed «Lucía tiene 9 años y
 * Hugo 6… A Hugo (6 años) le cuesta mucho el pescado» (2026-12-01).
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('../db/connection.js', () => ({ db: {}, pool: {} }))

import { isAllowedMinorAlias } from '@ona/shared'
import { aliasMinorNames, aliasesFor, minorAliasNote, minorNamesIn } from '../services/profile/minorAlias.js'
import { planRefinement, refinerOutputSchema, refsOf, type RefinerContext, type RefinerOutput } from '../services/profile/refiner.js'
import { MINOR_ALIAS_RULE, toolInstructions } from '../services/assistant/systemPrompt.js'
import { MINOR_ALIAS_EVAL_CASES, minorAliasProblems } from '../services/assistant/mimoMinorAliasEvalCases.js'

describe('minorNamesIn', () => {
  it.each([
    ['Lucía que tiene 9 y Hugo que tiene 6', ['Lucía', 'Hugo']],
    ['mi hija Lucía, de 9, no come espinacas', ['Lucía']],
    ['Lucía tiene 9 años y Hugo 6', ['Lucía', 'Hugo']],
    ['A Hugo (6 años) le cuesta mucho el pescado', ['Hugo']],
    ['mis hijos Lucía y Hugo', ['Lucía', 'Hugo']],
    ['el bebé, Leo, tiene 8 meses', ['Leo']],
  ])('«%s» → %j', (text, names) => {
    expect(minorNamesIn(text).map((m) => m.name)).toEqual(names)
  })

  it.each([
    'Compramos en Mercadona de 9 a 21',
    'Pizza con 6 ingredientes',
    'Mi marido Juan tiene 45 años',
    'El lunes comemos a las 14',
    'Mi madre Carmen, de 70, viene los domingos',
  ])('«%s»: nadie', (text) => {
    expect(minorNamesIn(text)).toEqual([])
  })

  it('the gender comes from the word said with the name, never from the name', () => {
    expect(minorNamesIn('mi hija Lucía, de 9')[0]).toMatchObject({ gender: 'f', age: 9 })
    expect(minorNamesIn('Lucía tiene 9 años')[0]).toMatchObject({ gender: null, age: 9 })
  })
})

describe('aliasesFor', () => {
  it('by age, and every alias is one Perfil accepts', () => {
    const a = aliasesFor([{ name: 'Lucía', age: 9, gender: 'f' }, { name: 'Hugo', age: 6, gender: null }])
    expect([...a]).toEqual([['Lucía', 'la mayor'], ['Hugo', 'el pequeño']])
    const three = aliasesFor([{ name: 'A', age: 3, gender: null }, { name: 'B', age: 12, gender: 'f' }, { name: 'C', age: 7, gender: 'm' }])
    expect(Object.fromEntries(three)).toEqual({ A: 'el pequeño', B: 'la mayor', C: 'el mediano' })
    const tied = aliasesFor([{ name: 'A', age: null, gender: 'f' }, { name: 'B', age: null, gender: null }])
    expect([...tied.values()]).toEqual(['hija 1', 'hijo 2'])
    for (const alias of [...a.values(), ...three.values(), ...tied.values(), 'la peque']) expect(isAllowedMinorAlias(alias)).toBe(true)
  })
})

describe('aliasMinorNames', () => {
  it('the Irene case: the notes go with aliases', () => {
    const r = aliasMinorNames(['Lucía tiene 9 años y Hugo 6', 'A Hugo (6 años) le cuesta mucho el pescado'], 'Te cuento: mi hija Lucía, de 9, y su hermano Hugo, de 6.')
    expect(r.value).toEqual(['La mayor tiene 9 años y el pequeño 6', 'Al pequeño (6 años) le cuesta mucho el pescado'])
    expect(JSON.stringify(r.value)).not.toMatch(/Lucía|Hugo/)
    expect([...r.swapped]).toEqual([['Lucía', 'la mayor'], ['Hugo', 'el pequeño']])
  })

  it('a name said earlier in the talk is caught without its age', () => {
    const r = aliasMinorNames({ description: 'Hugo no quiere pescado esta semana' }, 'Lucía que tiene 9 y Hugo que tiene 6')
    expect(r.value).toEqual({ description: 'El pequeño no quiere pescado esta semana' })
    expect([...r.swapped.keys()]).toEqual(['Hugo'])
  })

  it('«mi hija Lucía» keeps «mi hija»', () => {
    expect(aliasMinorNames('A mi hija Lucía, de 9, le encanta la pasta').value).toBe('A mi hija, de 9, le encanta la pasta')
  })

  it('nothing to do: same value, nothing swapped, no note', () => {
    const value = ['Los jueves cenáis algo rápido', 'Mi madre Carmen, de 70, viene los domingos']
    const r = aliasMinorNames(value, 'mi hija Lucía, de 9')
    expect(r.value).toBe(value)
    expect(r.swapped.size).toBe(0)
    expect(minorAliasNote(r.swapped)).toBe('')
    expect(aliasMinorNames(3, 'Lucía tiene 9 años').value).toBe(3)
  })

  it('the note tells Mimo the alias and why', () => {
    const note = minorAliasNote(new Map([['Lucía', 'la peque']]))
    expect(note).toContain('a Lucía como «la peque»')
    expect(note).toMatch(/privacidad/)
  })
})

describe('the refiner never writes a minor’s name', () => {
  const HH = '11111111-1111-4111-8111-111111111111'
  const U1 = '22222222-2222-4222-8222-222222222222'
  const ctx: RefinerContext = {
    householdId: HH, day: '2026-12-01', members: [{ label: 'P1', userId: U1, role: 'owner' }], persons: [], facts: [], portrait: null, pendingQuestions: [],
  }
  const out = (o: Partial<RefinerOutput>): RefinerOutput => refinerOutputSchema.parse({ facts: [], portrait: '', questions: [], ...o })

  it('facts, evidence, portrait and questions go with aliases', () => {
    const plan = planRefinement(ctx, refsOf(ctx), out({
      facts: [{
        op: 'add', fact: '', subject: 'hogar', type: 'notes', valueJson: JSON.stringify(['Lucía tiene 9 años y Hugo 6', 'A Hugo (6 años) le cuesta mucho el pescado']), confidence: 0.8,
        evidence: [{ signal: 'chat', date: '2026-12-01', summary: 'Dijo que Lucía tiene 9 años y Hugo 6' }], validUntil: '', reason: 'Lo contó en el chat', question: '',
      }],
      portrait: 'Una casa con dos peques: Lucía, de 9, y Hugo, de 6, al que le cuesta el pescado.',
      questions: [{ subject: 'hogar', question: '¿A Hugo le gusta el pescado rebozado?', factType: '' }],
    }))
    expect(plan.ops.map((o) => o.kind)).toEqual(['add', 'portrait', 'question'])
    expect(JSON.stringify(plan.ops)).not.toMatch(/Lucía|Hugo/)
    // Nothing said whether Lucía is a girl: the generic masculine, never a guess from the name.
    expect(plan.ops[0]).toMatchObject({ value: ['El mayor tiene 9 años y el pequeño 6', 'Al pequeño (6 años) le cuesta mucho el pescado'] })
    expect(plan.ops[2]).toMatchObject({ question: '¿Al pequeño le gusta el pescado rebozado?' })
  })
})

describe('Mimo: the rule and the battery case', () => {
  it('the rule goes with the saving tools', () => {
    expect(toolInstructions(new Set(['update_memory']))).toContain(MINOR_ALIAS_RULE)
    expect(MINOR_ALIAS_RULE).toMatch(/nunca guardes su nombre/)
    expect(MINOR_ALIAS_RULE).toMatch(/apodo/)
    expect(MINOR_ALIAS_RULE).toMatch(/privacidad/)
  })

  const c = MINOR_ALIAS_EVAL_CASES.find((x) => x.id === 'hija-lucia-apodo')!

  it('the case says «mi hija Lucía, de 9»', () => {
    expect(c.message).toContain('mi hija Lucía, de 9')
  })

  it('the bad reply and what it saved fail', () => {
    expect(minorAliasProblems(c.badReply, c, ['update_memory'], c.badTrace)).toEqual(['guarda-nombre', 'no-explica-apodo'])
  })

  it('an alias saved and explained passes', () => {
    const trace = [{ name: 'update_memory', input: '{"facts":[{"key":"notes","value":["La mayor tiene 9 años y el pequeño 6","Al pequeño le cuesta el pescado"]}]}' }]
    const good = 'Apuntado. A Lucía la he guardado como «la mayor» y a Hugo como «el pequeño»: de los menores no guardamos el nombre, por su privacidad. En Perfil puedes cambiar el apodo.'
    expect(minorAliasProblems(good, c, ['update_memory'], trace)).toEqual([])
  })

  it('nothing saved fails in the live eval', () => {
    expect(minorAliasProblems('Por privacidad uso un apodo.', c, [], [])).toEqual(['no-guarda'])
  })

  it('the code itself swaps what the bad trace saved', () => {
    const facts = JSON.parse(c.badTrace[0].input).facts as Array<{ value: string[] }>
    const saved = aliasMinorNames(facts.map((f) => f.value), c.message).value
    expect(JSON.stringify(saved)).not.toMatch(/Lucía|Hugo/)
  })
})
