/**
 * PRO-1507 smoke: the sign-up keeps showing the cards left during
 * «Preparando tu menú…». An answer sent while the first menu is being made,
 * and one sent once it is made, are both saved in the household's tastes
 * (the ficha, D-064) like the cards before the menu.
 *
 *   API_URL=http://localhost:8716 pnpm --filter @ona/api exec vitest run src/tests/repertoireDuringWait.smoke.ts
 *
 * Needs REGISTRATION_MODE=open on that API (CI's smoke job sets it).
 */
import { describe, expect, it } from 'vitest'
import { API_URL, reachable } from './smokeEnv.js'

async function call(method: string, path: string, payload?: unknown, headers: Record<string, string> = {}) {
  const r = await fetch(`${API_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  })
  const text = await r.text()
  let body: any = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = text
  }
  return { status: r.status, body }
}

describe.skipIf(!reachable)('Cards answered during «Preparando tu menú…» (PRO-1507)', () => {
  it('an answer while the first menu is made, and one after, are both saved', async () => {
    const tag = `wait_${Date.now()}${Math.random().toString(36).slice(2, 6)}`
    const reg = await call('POST', '/register', { username: tag, email: `${tag}@test.local`, password: 'e2epass123', ageConfirmed: true })
    expect(reg.status, JSON.stringify(reg.body)).toBe(201)
    const auth = { Authorization: `Bearer ${reg.body.token}` }
    const userId = reg.body.user.id as string

    // The sign-up's deck, then one card answered before «Terminar ya».
    const deck = await call('POST', '/taste/repertoire/deck', { text: '', source: 'alta' }, auth)
    expect(deck.status, JSON.stringify(deck.body)).toBe(200)
    const cards = deck.body.cards as Array<{ recipeId: string }>
    expect(cards.length).toBeGreaterThanOrEqual(3)
    const [before, during, after] = cards
    expect((await call('POST', '/taste/repertoire/answer', { recipeId: before.recipeId, answer: 'often', source: 'alta' }, auth)).status).toBe(200)

    // «Terminar ya»: the sign-up is saved and the first menu made; a card answered meanwhile.
    const onboarding = await call('POST', `/user/${userId}/onboarding`, { adults: 2, kidsCount: 0, cookingFreq: 'daily', restrictions: [], priority: 'varied' }, auth)
    expect(onboarding.status, JSON.stringify(onboarding.body)).toBe(200)
    const monday = new Date()
    monday.setDate(monday.getDate() + 7 - ((monday.getDay() + 6) % 7))
    const weekStart = monday.toISOString().slice(0, 10)
    const [menu, answeredDuring] = await Promise.all([
      call('POST', '/menu/generate', { userId, weekStart }, auth),
      call('POST', '/taste/repertoire/answer', { recipeId: during.recipeId, answer: 'sometimes', source: 'alta' }, auth),
    ])
    expect(menu.status, JSON.stringify(menu.body)).toBe(201)
    expect(answeredDuring.status).toBe(200)

    // The menu is made: one more card, still saved.
    const answeredAfter = await call('POST', '/taste/repertoire/answer', { recipeId: after.recipeId, answer: 'notForUs', source: 'alta' }, auth)
    expect(answeredAfter.status).toBe(200)

    const verdicts = (await call('GET', '/taste/verdicts', undefined, auth)).body.verdicts as Array<{ recipeId: string; reason: any }>
    const reasonOf = (id: string) => verdicts.find((v) => v.recipeId === id)?.reason
    expect(reasonOf(before.recipeId)).toMatchObject({ kind: 'repertoire', answer: 'often' })
    expect(reasonOf(during.recipeId)).toMatchObject({ kind: 'repertoire', answer: 'sometimes' })
    expect(reasonOf(after.recipeId)).toMatchObject({ kind: 'repertoire', answer: 'notForUs' })
    // «A veces» counts as the household's «Lo cocináis», with the menu already made.
    expect((await call('GET', `/recipes/${during.recipeId}`, undefined, auth)).body.repertoire).toBe('sometimes')
  }, 120_000)
})
