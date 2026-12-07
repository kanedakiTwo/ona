/**
 * PRO-1379 — what a person of the house doesn't eat is theirs (specs/privacy.md:
 * lo de un niño se guarda «para {alias}»). Jorge told Mimo that Leo doesn't
 * eat embutido and «Tu ficha» said, for the adults, «No te gusta embutido,
 * jamón serrano…» (2026-12-01).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const setMemoryBatch = vi.fn(async (..._args: unknown[]) => ({}))
vi.mock('../services/userMemoryStore.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/userMemoryStore.js')>()),
  setMemoryBatch: (...args: unknown[]) => setMemoryBatch(...args),
  getMemoryForUser: vi.fn(async () => ({})),
}))
vi.mock('../services/healthConsent.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/healthConsent.js')>()),
  hasHealthConsent: vi.fn(async () => true),
}))

import { FICHA_FACTS_PATH, FICHA_PATH } from '@ona/shared'
import { skills } from '../services/assistant/skills.js'
import { personOfMessage, type HousePerson } from '../services/assistant/personTaste.js'
import { PERSON_TASTE_RULE, toolInstructions } from '../services/assistant/systemPrompt.js'
import { PERSON_TASTE_EVAL_CASES, personTasteProblems } from '../services/assistant/mimoPersonTasteEvalCases.js'
import type { AppApi } from '../services/assistant/appApi.js'
import type { SkillContext } from '../services/assistant/types.js'
import { dislikesLine } from '../../../web/src/lib/profileSummary'

const updateMemory = skills.find((s) => s.name === 'update_memory')!

const HOUSE: HousePerson[] = [
  { key: 'u:jorge', kind: 'user', label: 'Tú', ageBand: null, isViewer: true },
  { key: 'u:marta', kind: 'user', label: 'Marta', ageBand: null, isViewer: false },
  { key: 'p:peque-1', kind: 'person', label: 'el peque', ageBand: '3-5', isViewer: false },
]
const WITH_GRANDMA: HousePerson[] = [...HOUSE, { key: 'p:abuela-1', kind: 'person', label: 'la abuela', ageBand: 'adulto', isViewer: false }]

describe('personOfMessage', () => {
  it.each([
    ['Leo no come embutido', 'el peque'],
    ['A Leo no le gusta el pescado', 'el peque'],
    ['mi hijo Leo odia la coliflor', 'el peque'],
    ['El peque no come embutido', 'el peque'],
    ['al peque no le gusta el embutido', 'el peque'],
    ['Que no le pongáis embutido al peque, que no lo come', 'el peque'],
  ])('«%s» → %s', (message, label) => {
    expect(personOfMessage(message, HOUSE)).toEqual({ kind: 'person', personId: 'peque-1', label })
  })

  it('the alias wins with more than one person', () => {
    expect(personOfMessage('la abuela no toma picante', WITH_GRANDMA)).toEqual({ kind: 'person', personId: 'abuela-1', label: 'la abuela' })
    // A name with two people without an account: who is it? Nobody guessed.
    expect(personOfMessage('Leo no come embutido', [...WITH_GRANDMA, { key: 'p:mayor-1', kind: 'person', label: 'la mayor', ageBand: '6-12', isViewer: false }])).toEqual({ kind: 'unknown', name: 'Leo' })
  })

  it('a member with an account is theirs, not the writer', () => {
    expect(personOfMessage('Marta no come cilantro', HOUSE)).toEqual({ kind: 'member', label: 'Marta' })
  })

  it('a name nobody of the house has: unknown', () => {
    expect(personOfMessage('Leo no come embutido', HOUSE.filter((p) => p.kind !== 'person'))).toEqual({ kind: 'unknown', name: 'Leo' })
  })

  it.each([
    'No me gusta el embutido',
    'Ya no comemos embutido',
    'Ni a mí ni al peque nos gusta el embutido',
    'Oye no le pongas embutido a nada',
    'Mercadona no tiene buen embutido',
    'Sin embutido, por favor',
  ])('«%s» → the writer or the house', (message) => {
    expect(personOfMessage(message, HOUSE)).toBeNull()
  })
})

function fakeApi(people: HousePerson[] = HOUSE) {
  const posts: Array<{ path: string; body: any }> = []
  const api = (async (method: string, path: string, body?: unknown) => {
    if (method === 'GET' && path === FICHA_PATH) return { householdId: 'h1', portrait: null, people, facts: [], question: null, recent: [], learningPaused: false, readOnly: false }
    if (method === 'POST' && path === FICHA_FACTS_PATH) {
      posts.push({ path, body })
      return { factId: 'f1', action: 'added', sentence: 'Al peque no le gusta embutido' }
    }
    throw new Error(`unexpected ${method} ${path}`)
  }) as unknown as AppApi
  return { api, posts }
}

const ctx = (message: string, api: AppApi): SkillContext => ({ userId: 'jorge', db: null, channel: 'text', api, message, said: message })

describe('update_memory: what the peque doesn\'t eat', () => {
  beforeEach(() => setMemoryBatch.mockClear())

  it('«Leo no come embutido» goes to «el peque», and the adult\'s memory doesn\'t change', async () => {
    const { api, posts } = fakeApi()
    const r = await updateMemory.handler({ facts: [{ key: 'dislikes', value: ['embutido', 'jamón serrano', 'chorizo'] }] }, ctx('Leo no come embutido', api))
    expect(posts).toEqual([{ path: FICHA_FACTS_PATH, body: { type: 'dislikes', value: ['embutido', 'jamón serrano', 'chorizo'], about: 'person', personId: 'peque-1' } }])
    expect(setMemoryBatch).not.toHaveBeenCalled()
    expect(r.summary).toContain('Apuntado para el peque: embutido, jamón serrano, chorizo')
    expect(r.summary).not.toMatch(/Leo/)
  })

  it('person said by the model wins over the message', async () => {
    const { api, posts } = fakeApi()
    await updateMemory.handler({ facts: [{ key: 'dislikes', value: ['pescado'] }], person: 'El peque' }, ctx('tampoco el pescado', api))
    expect(posts[0].body).toMatchObject({ about: 'person', personId: 'peque-1', value: ['pescado'] })
    expect(setMemoryBatch).not.toHaveBeenCalled()
  })

  it('the rest of the facts still go to the writer', async () => {
    const { api, posts } = fakeApi()
    const r = await updateMemory.handler({ facts: [{ key: 'dislikes', value: ['embutido'] }, { key: 'equipment', value: ['horno'] }] }, ctx('Leo no come embutido y tenemos horno', api))
    expect(posts).toHaveLength(1)
    expect(setMemoryBatch).toHaveBeenCalledTimes(1)
    expect((setMemoryBatch.mock.calls[0][1] as Array<{ key: string }>).map((f) => f.key)).toEqual(['equipment'])
    expect(r.summary).toMatch(/^Apuntado para el peque: embutido/)
  })

  it('a member with an account or a name nobody has: nothing saved for the writer', async () => {
    const { api, posts } = fakeApi()
    const r = await updateMemory.handler({ facts: [{ key: 'dislikes', value: ['cilantro'] }] }, ctx('Marta no come cilantro', api))
    expect(posts).toEqual([])
    expect(setMemoryBatch).not.toHaveBeenCalled()
    expect(r.summary).toMatch(/es de Marta/)
    const other = fakeApi(HOUSE.filter((p) => p.kind !== 'person'))
    const r2 = await updateMemory.handler({ facts: [{ key: 'dislikes', value: ['embutido'] }] }, ctx('Leo no come embutido', other.api))
    expect(setMemoryBatch).not.toHaveBeenCalled()
    expect(r2.summary).toMatch(/Pregúntale para quién es/)
  })

  it('the writer\'s own taste is saved as always', async () => {
    const { api, posts } = fakeApi()
    await updateMemory.handler({ facts: [{ key: 'dislikes', value: ['embutido'] }] }, ctx('No me gusta el embutido', api))
    await updateMemory.handler({ facts: [{ key: 'dislikes', value: ['embutido'] }], person: 'household' }, ctx('Leo no come embutido', api))
    expect(posts).toEqual([])
    expect(setMemoryBatch).toHaveBeenCalledTimes(2)
  })
})

describe('Mimo: the rule and the battery case', () => {
  it('the rule goes with the saving tools', () => {
    expect(toolInstructions(new Set(['update_memory']))).toContain(PERSON_TASTE_RULE)
    expect(PERSON_TASTE_RULE).toMatch(/Apuntado para el peque/)
  })

  const c = PERSON_TASTE_EVAL_CASES.find((x) => x.id === 'leo-no-come-embutido')!

  it('the case says «Leo no come embutido»', () => {
    expect(c.message).toContain('Leo no come embutido')
  })

  it('the bad reply and what it saved fail', () => {
    expect(personTasteProblems(c.badReply, c, ['update_memory'], c.badTrace)).toEqual(['guarda-en-quien-escribe', 'no-guarda', 'no-dice-para-quien', 'dice-de-la-casa'])
  })

  it('saved for «el peque» and said so passes', () => {
    const good = 'Apuntado para el peque: embutido, jamón y chorizo. No le saldrá más en el menú.'
    expect(personTasteProblems(good, c, ['update_memory'], [{ name: 'update_memory', input: '{"facts":[{"key":"dislikes","value":["embutido"]}],"person":"el peque"}' }])).toEqual([])
    expect(personTasteProblems(good, c, ['note_ficha_fact'], [{ name: 'note_ficha_fact', input: '{"type":"dislikes","value":["embutido"],"about":"person","person":"el peque"}' }])).toEqual([])
  })

  it('update_memory without person: the code sends it to «el peque»', () => {
    const good = 'Apuntado para el peque: embutido.'
    expect(personTasteProblems(good, c, ['update_memory'], [{ name: 'update_memory', input: '{"facts":[{"key":"dislikes","value":["embutido"]}]}' }])).toEqual([])
  })

  it('nothing saved fails in the live eval', () => {
    expect(personTasteProblems('Apuntado para el peque.', c, [], [])).toEqual(['no-guarda'])
  })
})

describe('Perfil «No os gusta»', () => {
  it('what the peque doesn\'t eat goes with its alias, not as the whole house\'s', () => {
    const people = [
      { kind: 'me', name: 'Jorge', dislikes: ['cilantro'] },
      { kind: 'member', name: 'Marta', dislikes: null },
      { kind: 'person', name: 'el peque', dislikes: ['embutido', 'jamón serrano', 'jamón york', 'chorizo'] },
    ]
    expect(dislikesLine(people, ['cilantro'])).toBe('Cilantro · El peque: embutido, jamón serrano y 2 más')
    expect(dislikesLine(people.filter((p) => p.kind !== 'me'), [])).toBe('El peque: embutido, jamón serrano y 2 más')
    expect(dislikesLine([], [])).toBeNull()
  })
})
