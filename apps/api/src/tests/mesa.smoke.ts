/**
 * Smoke (real API + Postgres) for La mesa de la Yaya (D-1045, specs/mesa-yaya.md):
 *   - the real routes refuse a household JWT (403) and an anonymous call (401);
 *   - the queue holds only unjudged drafts without an allergen doubt or an
 *     audit issue, oldest first, with how many in all;
 *   - «No» keeps her reason on the draft and writes the audit row; «Deshacer»
 *     puts it back; neither touches a draft outside her queue;
 *   - a label change writes the fit map and its list, audited;
 *   - «Sí» never publishes a draft with an allergen doubt; it publishes one in
 *     her queue (audited as `catalog_draft.publish`).
 *
 *   API_URL=… DATABASE_URL=… SMOKE_USER_TOKEN=… SMOKE_USER_ID=… pnpm --filter @ona/api exec vitest run src/tests/mesa.smoke.ts
 */
import { afterAll, describe, expect, it } from 'vitest'
import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import { API_URL, reachable, TOKEN, USER_ID } from './smokeEnv.js'
import { db } from '../db/connection.js'
import { adminAuditLog, recipes, type CatalogSourceInfo } from '../db/schema.js'
import { approveFromMesa, loadMesaQueue, patchMesaTags, rejectFromMesa, undoMesaNo } from '../services/mesa.js'

const tag = `mesa${Date.now().toString(36)}`
const created: string[] = []

/** A draft copy of a published catalogue recipe, with a photo. */
async function insertDraft(name: string, source: Partial<CatalogSourceInfo> = {}): Promise<string> {
  const [src] = await db.select().from(recipes).where(and(isNull(recipes.authorId), eq(recipes.status, 'published'))).orderBy(asc(recipes.name)).limit(1)
  const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = src
  const [row] = await db
    .insert(recipes)
    .values({
      ...rest,
      name,
      status: 'draft',
      importBatch: tag,
      imageUrl: '/images/recipes/prueba.jpg',
      createdAt: new Date(Date.now() - 10 * 365 * 24 * 3600 * 1000 + created.length * 1000),
      catalogSource: { origin: 'cocina', batch: tag, auditIssues: [], allergenDoubt: false, ...source },
    })
    .returning({ id: recipes.id })
  created.push(row.id)
  return row.id
}

const sourceOf = async (id: string) => (await db.select().from(recipes).where(eq(recipes.id, id)))[0]
const auditFor = (id: string) => db.select().from(adminAuditLog).where(eq(adminAuditLog.targetId, id))

afterAll(async () => {
  if (!reachable || !created.length) return
  await db.delete(adminAuditLog).where(inArray(adminAuditLog.targetId, created))
  await db.delete(recipes).where(inArray(recipes.id, created))
})

describe.skipIf(!reachable)('La mesa de la Yaya against Postgres', () => {
  it('the routes are for the revisora (or an admin) only', async () => {
    expect((await fetch(`${API_URL}/mesa/recetas`)).status).toBe(401)
    expect((await fetch(`${API_URL}/mesa/recetas`, { headers: { Authorization: `Bearer ${TOKEN}` } })).status).toBe(403)
  })

  it('the queue, «No» with its reason, «Deshacer», a label change and «Sí»', async () => {
    const first = await insertDraft(`Guiso de la mesa ${tag}`)
    const doubt = await insertDraft(`Crema dudosa ${tag}`, { allergenDoubt: true })
    const held = await insertDraft(`Tosta retenida ${tag}`, { auditIssues: ['sin_pasos'] })
    const judged = await insertDraft(`Ensalada ya vista ${tag}`, { reviewOk: true })
    const second = await insertDraft(`Pisto de la mesa ${tag}`)

    const q = await loadMesaQueue(db, 500)
    const mine = q.recetas.filter((r) => created.includes(r.id)).map((r) => r.id)
    expect(mine).toEqual([first, second])
    expect(q.total).toBeGreaterThanOrEqual(2)
    expect(q.recetas.find((r) => r.id === first)).toMatchObject({ batch: tag, name: `Guiso de la mesa ${tag}` })

    // «No», with her reason; then «Deshacer».
    expect(await rejectFromMesa(first, { motivo: 'no_casera', nota: 'lleva nata' }, USER_ID)).toMatchObject({ ok: true })
    const after = await sourceOf(first)
    expect(after.status).toBe('draft')
    expect(after.catalogSource).toMatchObject({ reviewOk: false, rejection: { reason: 'no_casera', note: 'lleva nata', by: 'revisora' } })
    expect((await auditFor(first)).map((a) => a.action)).toContain('catalog_draft.discard')
    expect((await loadMesaQueue(db, 500)).recetas.map((r) => r.id)).not.toContain(first)
    expect(await undoMesaNo(first, USER_ID)).toMatchObject({ ok: true })
    const back = (await sourceOf(first)).catalogSource as Partial<CatalogSourceInfo>
    expect(back.reviewOk).toBeUndefined()
    expect(back.rejection).toBeUndefined()

    // Nothing outside her queue.
    expect(await rejectFromMesa(doubt, { motivo: 'complicada' }, USER_ID)).toEqual({ ok: false, code: 'NOT_FOUND' })
    expect(await patchMesaTags(held, { difficulty: 'easy' }, USER_ID)).toEqual({ ok: false, code: 'NOT_FOUND' })
    expect(await undoMesaNo(judged, USER_ID)).toEqual({ ok: false, code: 'NOT_FOUND' })

    // A label change.
    const t = await patchMesaTags(second, { mealFit: { dinner: 'perfect' }, frequency: 'weekends_only' }, USER_ID)
    expect(t).toMatchObject({ ok: true, recipe: { mealFit: { dinner: 'perfect' }, frequency: 'weekends_only' } })
    const s2 = await sourceOf(second)
    expect(s2.meals).toEqual(['dinner'])
    expect((await auditFor(second)).map((a) => a.action)).toContain('catalog_draft.tags')

    // «Sí»: never the allergen doubt; her queue's draft goes out.
    expect(await approveFromMesa(doubt, USER_ID)).toEqual({ ok: false, code: 'NOT_FOUND' })
    expect((await sourceOf(doubt)).status).toBe('draft')
    expect(await approveFromMesa(second, USER_ID)).toMatchObject({ ok: true })
    expect((await sourceOf(second)).status).toBe('published')
    expect((await auditFor(second)).map((a) => a.action)).toContain('catalog_draft.publish')
  })
})
