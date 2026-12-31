/**
 * Smoke (PRO-1571): «Hacer mi versión» de una receta que está en el menú.
 *   - GET /recipes/:id/original-on-menu: para tu copia, las comidas de esta
 *     semana que aún tienen la original; 404 para una receta que no es una
 *     copia tuya (la original, la de otro).
 *   - POST /recipes/:id/use-in-menu: el menú pasa a la copia, como con Mimo;
 *     después ya no queda ninguna comida con la original.
 * Registers its own users; only needs a reachable API.
 */
import { describe, it, expect } from 'vitest'
import { API_URL, reachable } from './smokeEnv.js'

async function call(method: string, path: string, token?: string, body?: unknown) {
  const r = await fetch(`${API_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await r.text()
  let json: any = null
  try {
    json = JSON.parse(text)
  } catch {
    json = text
  }
  return { status: r.status, json }
}

async function register(tag: string) {
  const name = `${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
  const r = await call('POST', '/register', undefined, { username: name, email: `${name}@test.local`, password: 'e2epass123', ageConfirmed: true })
  expect(r.status).toBeLessThan(300)
  return { token: r.json.token as string, id: r.json.user.id as string }
}

/** This week's Monday in Madrid, the API's «desde esta semana». */
function madridMonday(): string {
  const iso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date())
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return d.toISOString().slice(0, 10)
}

describe('tu versión en el menú (smoke)', () => {
  it.skipIf(!reachable)(
    'the copy of a recipe on Wednesday dinner asks and then takes its place',
    async () => {
      const a = await register('copymenu_a')
      const b = await register('copymenu_b')
      const weekStart = madridMonday()

      const gen = await call('POST', '/menu/generate', a.token, { userId: a.id, weekStart })
      expect(gen.status, JSON.stringify(gen.json)).toBeLessThan(300)
      const menuId: string = gen.json.id ?? gen.json.menu?.id

      const catalogue = await call('GET', '/recipes?perPage=5')
      const original = (catalogue.json as Array<{ id: string }>)[0]
      const put = await call('PUT', `/menu/${menuId}/day/2/meal/dinner`, a.token, { recipeId: original.id })
      const placed = put.status < 300 ? put : await call('POST', `/menu/${menuId}/day/2/meal/dinner`, a.token, { recipeId: original.id })
      expect(placed.status, JSON.stringify(placed.json)).toBeLessThan(300)

      const copy = await call('POST', `/recipes/${original.id}/copy`, a.token)
      expect(copy.status).toBe(201)
      const copyId: string = copy.json.id

      // Not a copy of yours → 404 (the original; someone else's copy).
      expect((await call('GET', `/recipes/${original.id}/original-on-menu`, a.token)).status).toBe(404)
      expect((await call('GET', `/recipes/${copyId}/original-on-menu`, b.token)).status).toBe(404)
      expect((await call('POST', `/recipes/${copyId}/use-in-menu`, b.token)).status).toBe(404)

      const before = await call('GET', `/recipes/${copyId}/original-on-menu`, a.token)
      expect(before.status).toBe(200)
      expect(before.json.originalId).toBe(original.id)
      expect(before.json.slots).toContainEqual({ weekStart, day: 2, meal: 'dinner' })

      const moved = await call('POST', `/recipes/${copyId}/use-in-menu`, a.token)
      expect(moved.status).toBe(200)
      expect(moved.json.slots).toContainEqual({ weekStart, day: 2, meal: 'dinner' })

      const week = await call('GET', `/menu/${a.id}/${weekStart}`, a.token)
      expect(week.status).toBe(200)
      const wed = week.json.days[2].dinner.dishes.find((d: any) => d.kind === 'recipe')
      expect(wed.recipeId).toBe(copyId)
      expect(JSON.stringify(week.json)).not.toContain(original.id)

      const after = await call('GET', `/recipes/${copyId}/original-on-menu`, a.token)
      expect(after.json.slots).toEqual([])
    },
    120_000,
  )
})
