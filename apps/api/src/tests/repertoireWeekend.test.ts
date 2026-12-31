/**
 * 2026-12-03 · the card's six answers: «Mejor en fin de semana» is the
 * repertoire on Saturday and Sunday only; «No, pero podría comerlo a menudo»
 * (`want`, the old «Nunca, pero me apetece») and «No, pero me apetece de vez
 * en cuando» (`wantSometimes`) are new ideas, the latter not two weeks running.
 */
import { describe, expect, it } from 'vitest'
import { isRepertoireFrequency, REPERTOIRE_ANSWERS, REPERTOIRE_ANSWER_LABELS, REPERTOIRE_ANSWER_VERDICT, REPERTOIRE_CARD_ANSWERS, REPERTOIRE_CARD_LABELS, REPERTOIRE_REASON_KIND } from '@ona/shared'
import { repertoireMarkOf, repertoireSets } from '../services/tasteStore.js'
import { repertoireRestsToday } from '../services/menuFavoriteShare.js'

const row = (recipeId: string, verdict: string, answer: string) => ({ recipeId, verdict, reason: { kind: REPERTOIRE_REASON_KIND, answer } })

describe('the four answers of the cards (2026-12-11)', () => {
  it('A menudo · A veces · Me apetece probarlo · No es para nosotros, each with a use', () => {
    expect(REPERTOIRE_CARD_ANSWERS).toEqual(['often', 'sometimes', 'wantSometimes', 'notForUs'])
    expect(REPERTOIRE_CARD_ANSWERS.map((a) => REPERTOIRE_CARD_LABELS[a])).toEqual(['A menudo', 'A veces', 'Me apetece probarlo', 'No es para nosotros'])
    // «Me apetece probarlo»: a new idea now and then (never two weeks running), not the repertoire.
    expect(isRepertoireFrequency('wantSometimes')).toBe(false)
    const sets = repertoireSets([row('a', REPERTOIRE_ANSWER_VERDICT.often, 'often'), row('b', REPERTOIRE_ANSWER_VERDICT.wantSometimes, 'wantSometimes')])
    expect([...sets.wantSometimes]).toEqual(['b'])
    expect(sets.all.has('b')).toBe(false)
    // «En finde» is no longer asked: a long dish of theirs goes to the weekend by the day's time (menuNeverEmpty.test.ts).
    expect(REPERTOIRE_CARD_ANSWERS).not.toContain('weekend')
  })
})

describe('the six answers (older cards, still read)', () => {
  it('in button order, with Miguel\'s wording', () => {
    expect(REPERTOIRE_ANSWERS).toEqual(['often', 'sometimes', 'weekend', 'want', 'wantSometimes', 'notForUs'])
    expect(REPERTOIRE_ANSWER_LABELS.weekend).toBe('Mejor en fin de semana')
    expect(REPERTOIRE_ANSWER_LABELS.want).toBe('No, pero podría comerlo a menudo')
    expect(REPERTOIRE_ANSWER_LABELS.wantSometimes).toBe('No, pero me apetece de vez en cuando')
    expect(isRepertoireFrequency('weekend')).toBe(true)
    expect(isRepertoireFrequency('wantSometimes')).toBe(false)
  })

  it('«En finde» is the repertoire («Lo cocináis»); the two «No, pero…» are apart', () => {
    const sets = repertoireSets([row('a', 'love', 'weekend'), row('b', 'like', 'want'), row('c', 'like', 'wantSometimes')])
    expect([...sets.all]).toEqual(['a'])
    expect(repertoireMarkOf(sets, 'a')).toBe('weekend')
    expect([...sets.want]).toEqual(['b'])
    expect([...sets.wantSometimes]).toEqual(['c'])
  })

  it('two members: the most often wins, and anyone\'s «No es para nosotros» takes it out', () => {
    const sets = repertoireSets([row('a', 'love', 'weekend'), row('a', 'love', 'often'), row('b', 'like', 'wantSometimes'), row('b', 'like', 'want'), row('c', 'love', 'weekend'), { recipeId: 'c', verdict: 'nope', reason: null }])
    expect(repertoireMarkOf(sets, 'a')).toBe('often')
    expect(sets.weekend.has('a')).toBe(false)
    expect(sets.want.has('b') && !sets.wantSometimes.has('b')).toBe(true)
    expect(sets.all.has('c')).toBe(false)
  })
})

describe('«Mejor en fin de semana» in the menu', () => {
  const weekend = new Set(['finde'])
  it('rests Monday to Friday, never on Saturday or Sunday', () => {
    for (let d = 0; d < 5; d++) expect(repertoireRestsToday('finde', d, [], new Set(), weekend)).toBe(true)
    expect(repertoireRestsToday('finde', 5, [], new Set(), weekend)).toBe(false)
    expect(repertoireRestsToday('finde', 6, [], new Set(), weekend)).toBe(false)
  })
  it('the rest of the repertoire is as before', () => {
    expect(repertoireRestsToday('otro', 1, [], new Set(), weekend)).toBe(false)
  })
})
