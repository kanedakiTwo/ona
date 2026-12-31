/**
 * Smoke test for «Lo cocináis» (specs/taste.md) against a running API +
 * Postgres with the seeded catalogue: «Lo cocinamos en casa» on a recipe
 * marks it for the household (detail, list and menu), «Quitar» takes it
 * out, Perfil changes an answer without dropping its reason, «¿Añadimos más
 * platos…?» never deals a recipe already answered, and its «Ahora no».
 *
 *   API_URL=http://localhost:8716 pnpm --filter @ona/api exec vitest run src/tests/repertoireMarks.smoke.ts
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

async function freshUser() {
  const tag = `rep_${Date.now()}${Math.random().toString(36).slice(2, 6)}`
  const reg = await call('POST', '/register', { username: tag, email: `${tag}@test.local`, password: 'e2epass123', ageConfirmed: true })
  expect(reg.status, JSON.stringify(reg.body)).toBe(201)
  const auth = { Authorization: `Bearer ${reg.body.token}` }
  const userId = reg.body.user.id as string
  const onboarding = await call('POST', `/user/${userId}/onboarding`, { adults: 2, kidsCount: 0, cookingFreq: 'daily', restrictions: [], priority: 'varied' }, auth)
  expect(onboarding.status).toBe(200)
  return { auth, userId }
}

describe.skipIf(!reachable)('«Lo cocináis» smoke', () => {
  it('mark, show, remove; Perfil keeps the reason; the deck again skips what was answered', async () => {
    const { auth, userId } = await freshUser()
    const list = (await call('GET', '/recipes?perPage=40', undefined, auth)).body as Array<{ id: string; authorId: string | null; repertoire?: string }>
    const catalogue = list.filter((r) => r.authorId === null)
    expect(catalogue.length).toBeGreaterThan(6)
    expect(catalogue.every((r) => r.repertoire === undefined)).toBe(true)
    const [a, b, c] = catalogue

    // «Lo cocinamos en casa» → «A menudo».
    const often = await call('POST', '/taste/repertoire/answer', { recipeId: a.id, answer: 'often', source: 'receta' }, auth)
    expect(often.status).toBe(200)
    expect(often.body).toEqual({ ok: true, repertoire: 'often' })
    expect((await call('GET', `/recipes/${a.id}`, undefined, auth)).body.repertoire).toBe('often')
    const again = (await call('GET', '/recipes?perPage=40', undefined, auth)).body as Array<{ id: string; repertoire?: string }>
    expect(again.find((r) => r.id === a.id)?.repertoire).toBe('often')
    // Anonymous readers never get it.
    expect((await call('GET', `/recipes/${a.id}`)).body.repertoire).toBeUndefined()

    // «A veces», then «Quitar».
    expect((await call('POST', '/taste/repertoire/answer', { recipeId: a.id, answer: 'sometimes', source: 'receta' }, auth)).body.repertoire).toBe('sometimes')
    const removed = await call('DELETE', `/taste/repertoire/${a.id}`, undefined, auth)
    expect(removed.status).toBe(200)
    expect(removed.body).toEqual({ ok: true, repertoire: null })
    expect((await call('GET', `/recipes/${a.id}`, undefined, auth)).body.repertoire).toBeUndefined()

    // Perfil: «A menudo» → «Me apetece» keeps the repertoire reason (out of «Lo cocináis», but still an answer).
    await call('POST', '/taste/repertoire/answer', { recipeId: b.id, answer: 'often', source: 'menu' }, auth)
    const changed = await call('POST', '/taste/repertoire/answer', { recipeId: b.id, answer: 'want', source: 'perfil' }, auth)
    expect(changed.body.repertoire).toBeNull()
    const verdicts = (await call('GET', '/taste/verdicts', undefined, auth)).body.verdicts as Array<{ recipeId: string; verdict: string; reason: any }>
    expect(verdicts.find((v) => v.recipeId === b.id)).toMatchObject({ verdict: 'like', reason: { kind: 'repertoire', answer: 'want' } })

    // The menu's dishes carry the mark: an empty week (fast) with that recipe on Monday's lunch.
    const monday = new Date()
    monday.setDate(monday.getDate() + 14 - ((monday.getDay() + 6) % 7))
    const weekStart = monday.toISOString().slice(0, 10)
    const empty = await call('POST', '/menu/generate', { userId, weekStart, empty: true, customTemplate: Array.from({ length: 7 }, () => ({ lunch: true })) }, auth)
    expect(empty.status, JSON.stringify(empty.body)).toBeLessThan(300)
    const menuId = empty.body.id as string
    const inMenu = catalogue[3].id
    await call('DELETE', `/menu/${menuId}/day/0/meal/lunch`, undefined, auth)
    expect((await call('POST', `/menu/${menuId}/day/0/meal/lunch`, { recipeId: inMenu }, auth)).status).toBeLessThan(300)
    await call('POST', '/taste/repertoire/answer', { recipeId: inMenu, answer: 'sometimes', source: 'receta' }, auth)
    const menu = (await call('GET', `/menu/${userId}/${weekStart}`, undefined, auth)).body
    const hydrated = (menu.days as any[]).flatMap((d) => Object.values(d ?? {}).flatMap((s: any) => s?.dishes ?? [])).filter((d: any) => d.recipeId === inMenu)
    expect(hydrated.length).toBeGreaterThan(0)
    expect(hydrated.every((d: any) => d.repertoire === 'sometimes')).toBe(true)

    // «¿Añadimos más…?»: never a recipe already answered (any answer).
    await call('POST', '/taste/repertoire/answer', { recipeId: c.id, answer: 'notForUs', source: 'menu' }, auth)
    const deck = await call('POST', '/taste/repertoire/deck', { text: '', source: 'mas' }, auth)
    expect(deck.status).toBe(200)
    const dealt = new Set((deck.body.cards as Array<{ recipeId: string }>).map((x) => x.recipeId))
    expect(dealt.size).toBeGreaterThan(0)
    for (const id of [b.id, c.id, inMenu]) expect(dealt.has(id)).toBe(false)

    // Done now, and just answered: not asked again today; «Ahora no» on it is accepted.
    const status = await call('GET', '/taste/repertoire/status', undefined, auth)
    expect(status.body).toMatchObject({ done: true, more: false })
    expect((await call('POST', '/taste/repertoire/dismiss', { more: true }, auth)).status).toBe(200)
    expect((await call('POST', '/taste/repertoire/dismiss', undefined, auth)).status).toBe(200)
  }, 120_000)
})
