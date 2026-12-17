/**
 * Smoke (real API + Postgres): recipe addresses with the dish's name (Miguel,
 * 2026-12-16, from Search Console). `GET /recipes/<name>-<first 8 of the id>`
 * opens the same recipe as its id, also with an old name; a private recipe
 * stays private by name exactly as by id. Registers its own user.
 */
import { describe, expect, it } from 'vitest'
import { recipePath } from '@ona/shared'
import { API_URL, reachable } from './smokeEnv.js'

async function call(method: string, path: string, token?: string, body?: unknown) {
  const r = await fetch(`${API_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await r.text()
  return { status: r.status, json: text ? JSON.parse(text) : null }
}

describe.skipIf(!reachable)('recipe address with the dish name', () => {
  it('opens the same recipe as its id, also with an old name; a private one stays private', async () => {
    const [recipe] = (await call('GET', '/recipes?perPage=1')).json as Array<{ id: string; name: string }>
    const path = recipePath(recipe)
    expect(path).toMatch(/^\/recipes\/[a-z0-9-]+-[0-9a-f]{8}$/)

    const byName = await call('GET', path)
    expect(byName.status).toBe(200)
    expect(byName.json.id).toBe(recipe.id)
    expect(byName.json.name).toBe(recipe.name)
    expect((await call('GET', `${path}?servings=4`)).status).toBe(200)

    // A renamed dish: the old name in a shared link still opens it.
    expect((await call('GET', `/recipes/nombre-viejo-${recipe.id.slice(0, 8)}`)).json.id).toBe(recipe.id)
    // No recipe starts with these 8 characters (the catalogue's are random).
    const none = recipe.id.startsWith('0') ? 'ffffffff' : '00000000'
    expect((await call('GET', `/recipes/nada-${none}`)).status).toBe(404)

    // Private: by name, only for its household.
    const name = `addr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    const reg = await call('POST', '/register', undefined, { username: name, email: `${name}@test.local`, password: 'e2epass123', ageConfirmed: true })
    expect(reg.status).toBeLessThan(300)
    const token = reg.json.token as string
    const copy = await call('POST', `/recipes/${recipe.id}/copy`, token)
    expect(copy.status).toBeLessThan(300)
    const own = { id: (copy.json.id ?? copy.json.recipe?.id) as string, name: (copy.json.name ?? copy.json.recipe?.name ?? recipe.name) as string }
    expect((await call('GET', recipePath(own))).status).toBe(404)
    expect((await call('GET', recipePath(own), token)).json.id).toBe(own.id)
  }, 30_000)
})
